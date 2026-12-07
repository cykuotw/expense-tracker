import { describe, expect, it } from "vitest";
import { reviseReceiptAdjustments, validateReceiptExpense } from "./receiptDraft";
import type { ReceiptAdjustments } from "../types/ocr";

const item = (overrides = {}) => ({
    id: "item-1",
    description: "Coffee",
    quantity: "2",
    unit: "cup",
    unitPrice: "2.50",
    lineTotal: "5.00",
    ...overrides,
});

describe("validateReceiptExpense", () => {
    it.each([
        ["subtotal", "28.00", "30.00"],
        ["total", "30.00", "30.00"],
        ["included", "28.00", "28.00"],
    ] as const)("counts the %s discount at its recorded stage only", (receiptDiscountStage, subtotal, lineTotal) => {
        const values = {
            merchant: "Market", subtotal, tax: "2.00", tip: "", total: "30.00",
            receiptDiscount: "2.00", receiptDiscountStage, loyaltyRedemption: "10.00", items: [item({ lineTotal })],
        };
        expect(validateReceiptExpense(values, 2)).toMatchObject({ valid: true, subTotal: subtotal });
        expect(validateReceiptExpense({ ...values, items: [], subtotal: "" }, 2)).toMatchObject({ valid: true, subTotal: subtotal });
        expect(validateReceiptExpense({ ...values, receiptDiscountStage: undefined }, 2).valid).toBe(false);
    });
    it.each(["10.00", "27.66"])("derives empty receipt amounts for a %s redemption", loyaltyRedemption => {
        const receipt = { merchant: "", subtotal: "", tax: "", tip: "", total: "27.66", items: [] };
        expect(validateReceiptExpense({ ...receipt, loyaltyRedemption }, 2)).toMatchObject({
            valid: true, subTotal: "27.66", taxFeeTip: "0.00",
        });
        expect(validateReceiptExpense(receipt, 2)).not.toHaveProperty("subTotal");
    });

    it("maps reviewed values to the confirmed Worker contract", () => {
        expect(validateReceiptExpense({
            merchant: "Cafe",
            subtotal: "5.00",
            tax: "0.65",
            tip: "1.00",
            total: "6.65",
            items: [item()],
        }, 2)).toEqual({
            valid: true,
            message: null,
            subTotal: "5.00",
            taxFeeTip: "1.65",
            items: [{
                description: "Coffee",
                quantity: "2",
                unit: "cup",
                unitPrice: "2.50",
                lineTotal: "5.00",
            }],
        });
    });

    it("rejects totals that do not match the reviewed breakdown", () => {
        const result = validateReceiptExpense({
            merchant: "Cafe",
            subtotal: "5.00",
            tax: "0.65",
            tip: "1.00",
            total: "7.00",
            items: [item()],
        }, 2);
        expect(result.valid).toBe(false);
        expect(result.message).toMatch(/add up to the total/i);
    });

    it.each([
        { subtotal: "", tax: "", tip: "", total: "5.00", digits: 2, lineTotal: "5.00", expectedSubtotal: "5.00", expectedCharges: "0.00" },
        { subtotal: "   ", tax: "0", tip: "0", total: "5", digits: 2, lineTotal: "5", expectedSubtotal: "5.00", expectedCharges: "0.00" },
        { subtotal: "", tax: "0.65", tip: "1.00", total: "6.65", digits: 2, lineTotal: "5.00", expectedSubtotal: "5.00", expectedCharges: "1.65" },
        { subtotal: "", tax: "", tip: "", total: "500", digits: 0, lineTotal: "500", expectedSubtotal: "500", expectedCharges: "0" },
        { subtotal: "", tax: "0.123", tip: "", total: "5.123", digits: 3, lineTotal: "5.000", expectedSubtotal: "5.000", expectedCharges: "0.123" },
    ])("infers a blank subtotal with $digits currency digits and tax=$tax, tip=$tip", ({ digits, lineTotal, expectedSubtotal, expectedCharges, ...values }) => {
        expect(validateReceiptExpense({
            merchant: "Grocer", ...values, items: [item({ lineTotal })],
        }, digits)).toMatchObject({ valid: true, subTotal: expectedSubtotal, taxFeeTip: expectedCharges });
    });

    it.each([
        { subtotal: "", tax: "6.00", tip: "", total: "5.00" },
        { subtotal: "", tax: "-1.00", tip: "", total: "4.00" },
        { subtotal: "", tax: "invalid", tip: "", total: "5.00" },
        { subtotal: "", tax: "", tip: "", total: "5.001" },
        { subtotal: "", tax: "", tip: "", total: "4.00" },
        { subtotal: "0", tax: "", tip: "", total: "5.00" },
    ])("rejects invalid or inconsistent amounts even when subtotal is optional: %o", values => {
        expect(validateReceiptExpense({ merchant: "Grocer", ...values, items: [item()] }, 2).valid).toBe(false);
    });

    it("rejects item totals that do not match subtotal", () => {
        const result = validateReceiptExpense({
            merchant: "Cafe",
            subtotal: "6.00",
            tax: "0",
            tip: "0",
            total: "6.00",
            items: [item()],
        }, 2);
        expect(result.valid).toBe(false);
        expect(result.message).toMatch(/line totals/i);
    });

    it("keeps the existing manual expense path valid without a breakdown", () => {
        expect(validateReceiptExpense({
            merchant: "",
            subtotal: "",
            tax: "",
            tip: "",
            total: "12.34",
            items: [],
        }, 2)).toEqual({ valid: true, message: null, items: [] });
    });
});

it("updates or clears a confirmed adjustment using currency minor units", () => {
    const current: ReceiptAdjustments = { receiptDiscount: "2.00", receiptDiscountStage: "subtotal", loyaltyRedemption: "10.00" };
    expect(reviseReceiptAdjustments("20.00", "28.00", current, {}, 2)).toEqual({ total: "32.00", subtotal: "30.00" });
    expect(reviseReceiptAdjustments("20.00", "28.00", current, { ...current, loyaltyRedemption: "30.00" }, 2))
        .toEqual({ total: "0.00", subtotal: "28.00" });
    expect(reviseReceiptAdjustments("20.00", "28.00", current, { ...current, loyaltyRedemption: "30.01" }, 2)).toBeNull();
    expect(reviseReceiptAdjustments("100", "", {}, { receiptDiscount: "20", receiptDiscountStage: "total" }, 0))
        .toEqual({ total: "80", subtotal: "" });
    expect(reviseReceiptAdjustments("1.234", "", {}, { loyaltyRedemption: "0.004" }, 3))
        .toEqual({ total: "1.230", subtotal: "" });
});

it.each(["subtotal", "total"] as const)("keeps the paid amount when a %s discount is reclassified", (stage) => {
    const applied: ReceiptAdjustments = { receiptDiscount: "2.00", receiptDiscountStage: stage, loyaltyRedemption: "10.00" };
    const included: ReceiptAdjustments = { ...applied, receiptDiscountStage: "included" };
    const subtotal = stage === "subtotal" ? "28.00" : "30.00";
    expect(reviseReceiptAdjustments("18.00", subtotal, applied, included, 2)).toEqual({ total: "18.00", subtotal: "28.00" });
    expect(reviseReceiptAdjustments("18.00", "28.00", included, applied, 2)).toEqual({ total: "18.00", subtotal });
    expect(reviseReceiptAdjustments("18.00", "28.00", included, { ...applied, receiptDiscount: "3.00" }, 2)?.total).toBe("17.00");
    expect(reviseReceiptAdjustments("18.00", subtotal, applied, { ...included, loyaltyRedemption: "28.00" }, 2)?.total).toBe("0.00");
    expect(reviseReceiptAdjustments("18", subtotal, { ...applied, receiptDiscount: "2.50" }, included, 0)).toBeNull();
});
