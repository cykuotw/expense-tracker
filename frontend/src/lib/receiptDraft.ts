import { decimalToUnits, formatMoney, unitsToDecimal } from "./money";
import type { ConfirmedExpenseItem, ReceiptAdjustments } from "../types/ocr";
import type { ItemCreateData } from "../types/item";

export interface ReceiptExpenseValues extends ReceiptAdjustments {
    merchant: string;
    subtotal: string;
    tax: string;
    tip: string;
    total: string;
    items: ConfirmedExpenseItem[];
}

export interface ReceiptExpenseValidation {
    valid: boolean;
    message: string | null;
    section?: "amounts" | "items";
    subTotal?: string;
    taxFeeTip?: string;
    items?: ItemCreateData[];
}

const optionalUnits = (value: string, digits: number) =>
    value.trim() === "" ? 0n : decimalToUnits(value, digits);

const validQuantity = (value: string) =>
    /^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/.test(value) && Number(value) > 0;

const validUnitPrice = (value: string) =>
    /^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(value);

export function hasReceiptAdjustments(values: ReceiptAdjustments) {
    return values.receiptDiscount !== undefined || values.loyaltyRedemption !== undefined;
}

export function receiptMoney(value: string, currency: string, digits: number | null) {
    return digits === null ? `${value} ${currency}` : formatMoney(value, digits, currency);
}

function receiptDiscountUnits(values: ReceiptAdjustments, digits: number) {
    if (values.receiptDiscount === undefined) return values.receiptDiscountStage === undefined ? 0n : null;
    const amount = decimalToUnits(values.receiptDiscount, digits);
    return amount !== null && amount > 0n && values.receiptDiscountStage ? amount : null;
}

export function receiptDiscountReclassificationDelta(before: ReceiptAdjustments, after: ReceiptAdjustments, digits: number | null) {
    const wasIncluded = before.receiptDiscountStage === "included";
    const isIncluded = after.receiptDiscountStage === "included";
    if (wasIncluded === isIncluded || !before.receiptDiscountStage || !after.receiptDiscountStage) return 0n;
    if (digits === null) return null;
    // Reclassify the existing amount first. A separate change to the amount can then affect payment.
    const discount = receiptDiscountUnits(before, digits);
    return discount !== null && discount > 0n ? (isIncluded ? -discount : discount) : null;
}

export function reviseReceiptAdjustments(
    total: string, subtotal: string, before: ReceiptAdjustments, after: ReceiptAdjustments, digits: number | null,
) {
    if (digits === null) return null;
    const paid = decimalToUnits(total, digits);
    const netSubtotal = subtotal.trim() === "" ? null : decimalToUnits(subtotal, digits);
    const oldDiscount = receiptDiscountUnits(before, digits);
    const discount = receiptDiscountUnits(after, digits);
    const oldRedemption = decimalToUnits(before.loyaltyRedemption ?? "0", digits);
    const redemption = decimalToUnits(after.loyaltyRedemption ?? "0", digits);
    const reclassificationDelta = receiptDiscountReclassificationDelta(before, after, digits);
    if (paid === null || (netSubtotal === null && subtotal.trim() !== "") || oldDiscount === null ||
        discount === null || oldRedemption === null || redemption === null || reclassificationDelta === null) return null;

    const purchaseTotal = paid + oldRedemption + (before.receiptDiscountStage === "included" ? 0n : oldDiscount)
        - (after.receiptDiscountStage === "included" ? 0n : discount) + reclassificationDelta;
    const nextSubtotal = netSubtotal === null ? null : netSubtotal
        + (before.receiptDiscountStage === "subtotal" ? oldDiscount : 0n)
        - (after.receiptDiscountStage === "subtotal" ? discount : 0n) + reclassificationDelta;
    if (purchaseTotal <= 0n || redemption > purchaseTotal || (nextSubtotal !== null && nextSubtotal < 0n)) return null;
    return {
        total: unitsToDecimal(purchaseTotal - redemption, digits),
        subtotal: nextSubtotal === null ? subtotal : unitsToDecimal(nextSubtotal, digits),
    };
}

export function printedReceiptTotal(net: string, redemption: string | undefined, digits: number | null) {
    if (redemption === undefined) return net;
    if (digits === null) return "";
    const spent = decimalToUnits(net, digits);
    const redeemed = decimalToUnits(redemption, digits);
    return spent === null || redeemed === null ? "" : unitsToDecimal(spent + redeemed, digits);
}

export function outOfPocket(printed: string, redemption: string, digits: number | null) {
    if (digits === null) return null;
    const total = decimalToUnits(printed, digits);
    const redeemed = decimalToUnits(redemption, digits);
    if (total === null || total <= 0n || redeemed === null || redeemed < 0n || redeemed > total) return null;
    return unitsToDecimal(total - redeemed, digits);
}

export function validateReceiptExpense(
    values: ReceiptExpenseValues,
    amountDigits: number | null,
): ReceiptExpenseValidation {
    if (amountDigits === null) {
        return { valid: false, message: "Choose a group with an available currency first.", section: "amounts" };
    }

    const hasBreakdown = [values.subtotal, values.tax, values.tip].some(
        (value) => value.trim() !== "",
    ) || values.items.length > 0;
    if (!hasBreakdown && !hasReceiptAdjustments(values)) return { valid: true, message: null, items: [] };

    const totalUnits = decimalToUnits(values.total, amountDigits);
    let subtotalUnits = decimalToUnits(values.subtotal, amountDigits);
    const discount = receiptDiscountUnits(values, amountDigits);
    if (discount === null) {
        return { valid: false, message: "Enter a positive receipt discount and choose where it was applied.", section: "amounts" };
    }
    const afterTax = values.receiptDiscountStage === "total" ? discount : 0n;
    const beforeTax = values.receiptDiscountStage === "subtotal" ? discount : 0n;
    const taxUnits = optionalUnits(values.tax, amountDigits);
    const tipUnits = optionalUnits(values.tip, amountDigits);
    if (values.subtotal.trim() === "" && totalUnits !== null && taxUnits !== null && tipUnits !== null) {
        subtotalUnits = totalUnits + afterTax - taxUnits - tipUnits;
    }
    if (
        totalUnits === null || totalUnits <= 0n || subtotalUnits === null ||
        subtotalUnits < 0n || taxUnits === null || taxUnits < 0n ||
        tipUnits === null || tipUnits < 0n
    ) {
        return {
            valid: false,
            message: `Use valid amounts with at most ${amountDigits} decimal places.`,
            section: "amounts",
        };
    }
    if (subtotalUnits + taxUnits + tipUnits - afterTax !== totalUnits) {
        return { valid: false, message: afterTax > 0n ? "Subtotal, tax, and tip minus the receipt discount must add up to the total." : "Subtotal, tax, and tip must add up to the total.", section: "amounts" };
    }

    let itemUnits = 0n;
    const items: ItemCreateData[] = [];
    for (const item of values.items) {
        const description = item.description.trim();
        const lineUnits = decimalToUnits(item.lineTotal, amountDigits);
        if (!description || Array.from(description).length > 256 || lineUnits === null || lineUnits < 0n) {
            return { valid: false, message: "Each item needs a description and a valid line total.", section: "items" };
        }
        const quantity = item.quantity.trim();
        const unit = item.unit.trim();
        const unitPrice = item.unitPrice.trim();
        if (quantity && !validQuantity(quantity)) {
            return { valid: false, message: "Item quantity must be positive with at most 6 decimal places.", section: "items" };
        }
        if (unit && Array.from(unit).length > 32) {
            return { valid: false, message: "Item unit must be 32 characters or fewer.", section: "items" };
        }
        if (unitPrice && !validUnitPrice(unitPrice)) {
            return { valid: false, message: "Item unit price must be non-negative with at most 3 decimal places.", section: "items" };
        }
        itemUnits += lineUnits;
        items.push({
            description,
            quantity: quantity || null,
            unit: unit || null,
            unitPrice: unitPrice || null,
            lineTotal: unitsToDecimal(lineUnits, amountDigits),
        });
    }
    if (items.length > 0 && itemUnits !== subtotalUnits + beforeTax) {
        return { valid: false, message: beforeTax > 0n ? "Item line totals minus the receipt discount must add up to the subtotal." : "Item line totals must add up to the subtotal.", section: "items" };
    }

    return {
        valid: true,
        message: null,
        subTotal: unitsToDecimal(subtotalUnits, amountDigits),
        taxFeeTip: unitsToDecimal(taxUnits + tipUnits, amountDigits),
        items,
    };
}
