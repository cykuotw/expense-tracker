import type { ConfirmedExpenseItem, ReceiptAdjustments, ReviewedReceiptDraft } from "../types/ocr";
import { decimalToUnits, unitsToDecimal } from "./money";
import { hasReceiptAdjustments, receiptDiscountReclassificationDelta, reviseReceiptAdjustments } from "./receiptDraft";

type AmountInput =
    | { kind: "paid"; value: string }
    | { kind: "beforeDeductions"; value: string; fallbackPaid?: string };

interface CreateReceiptAmounts {
    amount: AmountInput;
    // The subtotal is entered before any separately applied receipt discount.
    subtotal: string;
    tax: string;
    tip: string;
    items: ConfirmedExpenseItem[];
    adjustments: ReceiptAdjustments;
    currency: string;
    pendingGroup?: { request: number; amount: string; currency: string };
    requiresCurrencyReentry: boolean;
    discountClassificationBlocked: boolean;
}

type Action =
    | { type: "amount"; value: string }
    | { type: "subtotal" | "tax" | "tip"; value: string }
    | { type: "items"; value: ConfirmedExpenseItem[] }
    | { type: "currency"; value: string }
    | { type: "adjustments"; value: ReceiptAdjustments; digits: number | null }
    | { type: "ocr"; receipt: ReviewedReceiptDraft; digits: number | null }
    | { type: "group"; request: number; amount: string }
    | { type: "groupReady"; request?: number; enabledCurrencies: string[]; defaultCurrency: string };

export const emptyCreateReceiptAmounts: CreateReceiptAmounts = {
    amount: { kind: "paid", value: "" },
    subtotal: "",
    tax: "",
    tip: "",
    items: [],
    adjustments: {},
    currency: "",
    requiresCurrencyReentry: false,
    discountClassificationBlocked: false,
};

function isSeparateDiscount(stage: ReceiptAdjustments["receiptDiscountStage"]) {
    return stage === "subtotal" || stage === "total";
}

function needsBeforeDeductions({ loyaltyRedemption, receiptDiscountStage }: ReceiptAdjustments) {
    return loyaltyRedemption !== undefined || isSeparateDiscount(receiptDiscountStage);
}

function shiftAmount(value: string, delta: bigint, digits: number) {
    if (value === "") return "";
    const units = decimalToUnits(value, digits);
    return units === null || units + delta < 0n ? null : unitsToDecimal(units + delta, digits);
}

function updateAdjustments(draft: CreateReceiptAmounts, adjustments: ReceiptAdjustments, digits: number | null): CreateReceiptAmounts {
    const previous = draft.adjustments;
    const becomesIncluded = isSeparateDiscount(previous.receiptDiscountStage) && adjustments.receiptDiscountStage === "included";
    const becomesSeparate = previous.receiptDiscountStage === "included" && isSeparateDiscount(adjustments.receiptDiscountStage);
    const reclassified = becomesIncluded || becomesSeparate;
    const beforeDeductions = needsBeforeDeductions(adjustments);
    const keepsBasis = draft.amount.kind === "beforeDeductions" && adjustments.receiptDiscount !== undefined &&
        adjustments.receiptDiscountStage === undefined;
    let amount = draft.amount.value;
    let subtotal = draft.subtotal;
    let result: AmountInput = draft.amount;

    // A classification change keeps the same printed total. Move the inputs between
    // the pricing conventions independently, even if the other input is still blank.
    if (reclassified) {
        if (digits === null) return { ...draft, discountClassificationBlocked: true };
        const delta = receiptDiscountReclassificationDelta(previous, adjustments, digits);
        if (delta === null) return { ...draft, discountClassificationBlocked: true };
        const shiftedAmount = shiftAmount(amount, delta, digits);
        const shiftedSubtotal = shiftAmount(subtotal, delta, digits);
        if (shiftedAmount === null || shiftedSubtotal === null) {
            return { ...draft, discountClassificationBlocked: true };
        }
        amount = shiftedAmount;
        subtotal = shiftedSubtotal;
    }

    if (draft.amount.kind === "paid" && beforeDeductions) {
        result = { kind: "beforeDeductions", value: reclassified ? amount : "", fallbackPaid: draft.amount.value };
    } else if (draft.amount.kind === "beforeDeductions") {
        result = beforeDeductions || keepsBasis ? { ...draft.amount, value: amount }
            : { kind: "paid", value: amount || draft.amount.fallbackPaid || "" };
    }
    return { ...draft, amount: result, subtotal, adjustments };
}

function fromReviewedReceipt(receipt: ReviewedReceiptDraft, digits: number | null, currency: string): CreateReceiptAmounts {
    const { receiptDiscount, receiptDiscountStage, loyaltyRedemption } = receipt;
    const adjustments = { receiptDiscount, receiptDiscountStage, loyaltyRedemption };
    const beforeDeductions = needsBeforeDeductions(adjustments);
    const basis = beforeDeductions ? reviseReceiptAdjustments(receipt.total, receipt.subtotal, adjustments, {}, digits) : null;
    return {
        ...emptyCreateReceiptAmounts,
        currency,
        amount: beforeDeductions
            ? { kind: "beforeDeductions", value: basis?.total ?? "" }
            : { kind: "paid", value: receipt.total },
        subtotal: basis?.subtotal ?? receipt.subtotal,
        tax: receipt.tax,
        tip: receipt.tip,
        items: receipt.items,
        adjustments,
    };
}

export function createReceiptAmountsReducer(state: CreateReceiptAmounts, action: Action): CreateReceiptAmounts {
    if (action.type === "groupReady") {
        const pending = state.pendingGroup;
        if (pending && pending.request !== action.request) return state;
        if (pending) {
            const carryAmount = Boolean(pending.amount) && action.enabledCurrencies.includes(pending.currency);
            return { ...state, pendingGroup: undefined,
                currency: carryAmount ? pending.currency : action.defaultCurrency,
                amount: { kind: "paid", value: carryAmount ? pending.amount : "" },
                requiresCurrencyReentry: Boolean(pending.amount && !carryAmount) };
        }
        if (action.enabledCurrencies.includes(state.currency) || state.currency === action.defaultCurrency) return state;
        return { ...state, currency: action.defaultCurrency, amount: { kind: state.amount.kind, value: "" },
            requiresCurrencyReentry: Boolean(state.amount.value) };
    }
    const draft = { ...state, pendingGroup: undefined, discountClassificationBlocked: false };
    switch (action.type) {
        case "amount":
            return { ...draft, amount: { kind: draft.amount.kind, value: action.value }, requiresCurrencyReentry: false };
        case "subtotal":
        case "tax":
        case "tip":
            return { ...draft, [action.type]: action.value };
        case "items":
            return { ...draft, items: action.value };
        case "currency":
            return action.value === state.currency ? state
                : { ...draft, currency: action.value, amount: { kind: draft.amount.kind, value: draft.amount.value } };
        case "adjustments":
            return updateAdjustments(draft, action.value, action.digits);
        case "ocr":
            return fromReviewedReceipt(action.receipt, action.digits, draft.currency);
        case "group": {
            const source = state.pendingGroup ?? { amount: action.amount, currency: state.currency };
            return { ...emptyCreateReceiptAmounts, currency: state.currency,
                pendingGroup: { ...source, request: action.request } };
        }
    }
}

export function deriveCreateReceiptAmounts(draft: CreateReceiptAmounts, digits: number | null) {
    const usesAdjustmentBase = draft.amount.kind === "beforeDeductions";
    const hasAdjustments = hasReceiptAdjustments(draft.adjustments);
    const adjusted = hasAdjustments
        ? reviseReceiptAdjustments(draft.amount.value, draft.subtotal, {}, draft.adjustments, digits)
        : null;
    return {
        amountInput: draft.amount.value,
        usesAdjustmentBase,
        adjustmentsPending: hasAdjustments && adjusted === null,
        paid: usesAdjustmentBase ? adjusted?.total ?? "" : draft.amount.value,
        subtotal: adjusted?.subtotal ?? draft.subtotal,
    };
}
