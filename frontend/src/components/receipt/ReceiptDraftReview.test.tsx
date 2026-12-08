import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { useCreateExpenseMock } = vi.hoisted(() => ({ useCreateExpenseMock: vi.fn() }));
vi.mock("@/hooks/CreateExpenseContextHooks", () => ({
    useCreateExpense: () => useCreateExpenseMock(),
}));

import ReceiptDraftReview from "./ReceiptDraftReview";

const provider = (value: string, requiresReview = false) => ({
    value,
    confidence: 92,
    provenance: "provider" as const,
    requiresReview,
});
const draft = {
    merchant: provider("Cafe", true),
    date: provider("2026-09-27", true),
    currencySuggestion: provider("USD", true),
    subtotal: provider("10.00"),
    tax: { value: "0", provenance: "inferred" as const, requiresReview: true },
    tip: provider(""),
    total: provider("10.00"),
    items: [
        { description: provider("Coffee"), quantity: { value: "1", provenance: "inferred" as const, requiresReview: true }, unitPrice: provider("4.00"), lineTotal: provider("4.00") },
        { description: provider("Cake"), quantity: provider("1"), unitPrice: provider("6.00"), lineTotal: provider("6.00") },
    ],
};
const expenseTypes = [
    { id: "general", name: "General", category: "Other" },
    { id: "groceries", name: "Groceries", category: "Food" },
    { id: "dining", name: "Dining", category: "Food" },
];

function renderReview(openBreakdown = true) {
    const result = render(
        <MemoryRouter initialEntries={["/create_expense/receipt/review?g=group-1"]}>
            <Routes>
                <Route path="/create_expense/receipt/review" element={<ReceiptDraftReview />} />
                <Route path="/create_expense" element={<div>Manual form</div>} />
            </Routes>
        </MemoryRouter>,
    );
    const breakdown = screen.queryByText("Breakdown");
    if (openBreakdown && breakdown) fireEvent.click(breakdown.closest("summary")!);
    return result;
}

describe("ReceiptDraftReview", () => {
    const applyReviewedReceipt = vi.fn();
    const clearReceiptWorkflow = vi.fn();

    it("shows per-scan USD usage behind a disclosure without changing reviewed values", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrUsage: {
            model: "gemini-3.8-flash", estimatedCostUsd: 0.0011775,
            tokens: { input: 1000, output: 100, thinking: 50, cachedInput: 200, total: 1150 },
        } });
        renderReview(false);
        const summary = screen.getByText("Scan usage").closest("summary")!;
        expect(summary.closest("details")).not.toHaveAttribute("open");
        expect(within(summary).getByText("US$0.001178")).toBeInTheDocument();
        fireEvent.click(summary);
        expect(summary.closest("details")).toHaveAttribute("open");
        expect(screen.getByText("Thinking tokens").nextElementSibling).toHaveTextContent("50");
        expect(screen.getByText("Cached input (included above)").nextElementSibling).toHaveTextContent("200");
        expect(screen.getByText(/separate from your expense amount/)).toBeInTheDocument();
        expect(screen.getByLabelText(/^Total/)).toHaveValue(10);
    });

    it("shows unavailable usage without claiming zero cost", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrUsage: {
            model: "gemini-unknown", estimatedCostUsd: null, tokens: null,
        } });
        renderReview(false);
        fireEvent.click(screen.getByText("Scan usage").closest("summary")!);
        expect(screen.getByText("Token usage was not available for this scan.")).toBeInTheDocument();
        expect(screen.queryByText("US$0.000000")).not.toBeInTheDocument();
    });

    beforeEach(() => {
        vi.clearAllMocks();
        useCreateExpenseMock.mockReturnValue({
            selectedGroupId: "group-1",
            groupMembersLoadStatus: "ready",
            currency: "CAD",
            amountDigits: 2,
            occurredOn: "2026-09-28",
            ocrStatus: "ready",
            ocrDraft: draft,
            ocrError: null,
            applyReviewedReceipt,
            clearReceiptWorkflow,
            expenseTypes,
            categoryBreakdown: [],
        });
    });

    afterEach(cleanup);

    it("waits for the selected group's currency before confirming the review", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), groupMembersLoadStatus: "loading" });
        renderReview(false);
        fireEvent.click(screen.getByRole("button", { name: "Loading group currency…" }));
        expect(applyReviewedReceipt).not.toHaveBeenCalled();
    });

    it("hides the out-of-pocket preview while a corrected discount fails reconciliation", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrDraft: {
            ...draft, subtotal: provider("8.00"), tax: provider("2.00"), total: provider("10.00"),
            loyaltyRedemption: provider("3.00"), receiptDiscount: provider("2.00"), receiptDiscountStage: "subtotal",
        } });
        renderReview(false);
        expect(screen.getByText("Out of pocket: 7.00 CAD")).toBeVisible();
        fireEvent.change(screen.getByLabelText("Receipt discount", { exact: true }), { target: { value: "1.00" } });
        expect(screen.queryByText("Out of pocket: 7.00 CAD")).not.toBeInTheDocument();
        expect(screen.getByText(/Check the item amounts in Breakdown/)).toBeVisible();
        expect(screen.getByRole("button", { name: "Use reviewed values" })).toBeDisabled();
        fireEvent.change(screen.getByLabelText("Receipt discount", { exact: true }), { target: { value: "2.00" } });
        expect(screen.getByText("Out of pocket: 7.00 CAD")).toBeVisible();
    });

    it("reviews a partial redemption against the printed Canadian Tire total", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), verifiedScanNote: "Fully redeemed", ocrDraft: {
            ...draft, items: [], subtotal: provider("24.48"), tax: provider("3.18"),
            total: provider("27.66"), loyaltyRedemption: provider("10.00"), redemptionNoteConflict: true,
        } });
        renderReview(false);
        expect(screen.getByText("Scan note: Fully redeemed")).toBeVisible();
        expect(screen.getByRole("alert")).toHaveTextContent("conflicts with the printed redemption");
        const amount = screen.getByLabelText("Loyalty redemption");
        expect(screen.getByText("Out of pocket: 17.66 CAD")).toBeInTheDocument();
        fireEvent.change(amount, { target: { value: "30.00" } });
        expect(screen.getByRole("button", { name: "Use reviewed values" })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "Remove redemption" }));
        expect(screen.getByLabelText(/^Total/)).toHaveValue(27.66);
        fireEvent.click(screen.getByText("Add redemption or discount", { exact: true }));
        fireEvent.click(screen.getByRole("button", { name: "Add loyalty redemption" }));
        fireEvent.click(screen.getByRole("button", { name: "Redeem full total" }));
        fireEvent.click(screen.getByRole("button", { name: "Use reviewed values" }));
        expect(applyReviewedReceipt).toHaveBeenCalledWith(expect.objectContaining({
            subtotal: "24.48", tax: "3.18", loyaltyRedemption: "27.66", total: "0.00",
        }));
    });

    it.each([undefined, "unknown"])("falls back to General for suggestion %s and applies it only on confirmation", (suggestedExpenseTypeId) => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrDraft: { ...draft, suggestedExpenseTypeId, categoryReason: "Untrusted reason" } });
        renderReview(false);
        expect(screen.getByRole("button", { name: "Receipt expense category" })).toHaveTextContent("General");
        expect(screen.queryByText(/Untrusted reason/)).not.toBeInTheDocument();
        expect(applyReviewedReceipt).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt).toHaveBeenCalledWith(expect.objectContaining({ expenseTypeId: "general" }));
    });

    it("preselects a valid suggestion and preserves the user's replacement across rerenders", () => {
        const ocrDraft = { ...draft, suggestedExpenseTypeId: "groceries", categoryReason: "The receipt contains milk." };
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrDraft });
        renderReview(false);
        expect(screen.getByRole("button", { name: "Receipt expense category" })).toHaveTextContent("Groceries");
        expect(screen.getByText(/The receipt contains milk/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Receipt expense category" }));
        fireEvent.click(screen.getByRole("option", { name: /Dining/ }));
        fireEvent.change(screen.getByLabelText(/Merchant/), { target: { value: "Changed merchant" } });
        expect(screen.getByRole("button", { name: "Receipt expense category" })).toHaveTextContent("Dining");
        expect(screen.queryByText(/The receipt contains milk/)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt).toHaveBeenCalledWith(expect.objectContaining({ expenseTypeId: "dining" }));
    });

    it.each([{ types: [] }, { types: expenseTypes.filter(({ name }) => name !== "General") }])("preserves the form category when no suggestion or General exists: $types", ({ types }) => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), expenseTypes: types });
        renderReview(false);
        expect(screen.getByRole("button", { name: "Receipt expense category" })).toHaveTextContent("Choose a category");
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt.mock.calls[0][0]).not.toHaveProperty("expenseTypeId");
    });

    it("keeps suggestions informational when a category breakdown exists", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), categoryBreakdown: [{ expenseTypeId: "dining", amount: "10" }], ocrDraft: { ...draft, suggestedExpenseTypeId: "groceries", categoryReason: "Milk" } });
        renderReview(false);
        expect(screen.queryByRole("button", { name: "Receipt expense category" })).not.toBeInTheDocument();
        expect(screen.getByText(/Suggested: Groceries/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt.mock.calls[0][0]).not.toHaveProperty("expenseTypeId");
    });

    it("does not apply a preview category when cancelling", () => {
        renderReview(false);
        fireEvent.click(screen.getByRole("button", { name: "Back to manual entry" }));
        expect(applyReviewedReceipt).not.toHaveBeenCalled();
        expect(clearReceiptWorkflow).toHaveBeenCalled();
    });

    it("labels extracted and inferred values, warns on currency mismatch, and applies edited item order", () => {
        renderReview();

        expect(screen.queryByText("Extracted")).not.toBeInTheDocument();
        expect(screen.getAllByText("Inferred").length).toBeGreaterThan(0);
        expect(screen.getByRole("heading", { name: "Key details" })).toBeInTheDocument();
        expect(screen.getByText(/Receipt says USD/)).toBeInTheDocument();
        expect(screen.getByLabelText(/^Total/)).toHaveValue(10);

        fireEvent.change(screen.getByLabelText(/Merchant/), { target: { value: "Edited Cafe" } });
        fireEvent.click(screen.getByRole("button", { name: "Move item 2 up" }));
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));

        expect(applyReviewedReceipt).toHaveBeenCalledWith(expect.objectContaining({
            merchant: "Edited Cafe",
            currencySuggestion: "USD",
            items: [
                expect.objectContaining({ description: "Cake", lineTotal: "6.00" }),
                expect.objectContaining({ description: "Coffee", lineTotal: "4.00" }),
            ],
        }));
        expect(screen.getByText("Manual form")).toBeInTheDocument();
    });

    it("uses the expense date as an inferred fallback when OCR has no date", () => {
        useCreateExpenseMock.mockReturnValue({
            ...useCreateExpenseMock(),
            ocrDraft: { ...draft, date: provider("") },
        });
        renderReview();
        expect(screen.getByLabelText(/^Date/)).toHaveValue("2026-09-28");
        expect(screen.getAllByText("Inferred").length).toBeGreaterThan(0);
        expect(screen.getByText(/No receipt date was found/)).toBeInTheDocument();
    });

    it.each([
        { tax: "", tip: "", total: "10.00" },
        { tax: "1.00", tip: "0.50", total: "11.50" },
    ])("accepts OCR without subtotal and applies its derived value with tax=$tax and tip=$tip", ({ tax, tip, total }) => {
        useCreateExpenseMock.mockReturnValue({
            ...useCreateExpenseMock(),
            ocrDraft: { ...draft, subtotal: provider(""), tax: provider(tax), tip: provider(tip), total: provider(total) },
        });
        renderReview();
        expect(screen.getByLabelText("Subtotal (optional)")).toHaveValue(null);
        expect(screen.getByLabelText("Subtotal (optional)")).toHaveAccessibleDescription("Leave blank to use total minus tax and tip.");
        const apply = screen.getByRole("button", { name: /Use reviewed values/i });
        expect(apply).toBeEnabled();
        fireEvent.click(apply);
        expect(applyReviewedReceipt).toHaveBeenCalledWith(expect.objectContaining({
            subtotal: "10.00", tax, tip, total,
        }));
    });

    it("starts with the breakdown collapsed and opens item controls on demand", () => {
        renderReview(false);
        expect(screen.getByText("Breakdown").closest("details")).not.toHaveAttribute("open");
        expect(screen.getByText("2 items · Subtotal 10.00 CAD")).toBeVisible();
        expect(screen.getByText("Check details")).toBeVisible();
        fireEvent.click(screen.getByText("Breakdown").closest("summary")!);
        expect(screen.getByRole("group", { name: "Item 1" })).toBeInTheDocument();
        expect(screen.getByRole("region", { name: "Items" }).querySelector(".panel-card")).toBeNull();
    });

    it("collapses secondary item fields behind a native disclosure", () => {
        renderReview();
        const summary = screen.getAllByText("Quantity, unit & price")[0].closest("summary");
        const details = summary?.closest("details");
        expect(details).not.toHaveAttribute("open");
        fireEvent.click(summary!);
        expect(details).toHaveAttribute("open");
    });

    it("keeps review cues visible for flagged fields and inferred item quantity", () => {
        renderReview();
        const receipt = screen.getByRole("region", { name: "Key details" });
        expect(within(receipt).getAllByText("Check")).toHaveLength(2);
        expect(within(screen.getByRole("region", { name: "Amounts" })).getByText("Check")).toBeInTheDocument();

        const item = screen.getByRole("group", { name: "Item 1" });
        expect(within(item).getByText("Check inferred quantity")).toBeInTheDocument();
        fireEvent.click(within(item).getByText("Quantity, unit & price"));
        fireEvent.change(within(item).getByLabelText("Quantity"), { target: { value: "2" } });
        expect(within(item).queryByText("Check inferred quantity")).not.toBeInTheDocument();
    });

    it("shows item validation with Items and amount validation with Amounts", () => {
        renderReview();
        const items = screen.getByRole("region", { name: /Items/ });
        const amounts = screen.getByRole("region", { name: "Amounts" });
        fireEvent.change(within(screen.getByRole("group", { name: "Item 1" })).getByLabelText("Line total"), { target: { value: "5.00" } });
        expect(within(items).getByRole("alert")).toHaveTextContent("Item line totals must add up to the subtotal");
        expect(within(amounts).queryByRole("alert")).not.toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Total/), { target: { value: "11.00" } });
        expect(within(amounts).getByRole("alert")).toHaveTextContent("Subtotal, tax, and tip must add up to the total");
        expect(within(items).queryByRole("alert")).not.toBeInTheDocument();
    });

    it("keeps flagged item descriptions visible as review cues until edited", () => {
        useCreateExpenseMock.mockReturnValue({ ...useCreateExpenseMock(), ocrDraft: {
            ...draft,
            items: [{ ...draft.items[0], description: provider("Coffee", true), quantity: provider("1") }, draft.items[1]],
        } });
        renderReview();
        const item = screen.getByRole("group", { name: "Item 1" });
        expect(within(item).getByText("Check description")).toBeVisible();
        fireEvent.change(within(item).getByLabelText("Description"), { target: { value: "Latte" } });
        expect(within(item).queryByText("Check description")).not.toBeInTheDocument();
    });

    it("keeps secondary edits through collapse and reorder, and blocks invalid hidden values", () => {
        renderReview();
        const item = screen.getByRole("group", { name: "Item 1" });
        const disclosure = within(item).getByText("Quantity, unit & price");
        fireEvent.click(disclosure);
        fireEvent.change(within(item).getByLabelText("Quantity"), { target: { value: "0" } });
        fireEvent.click(disclosure);
        expect(screen.getByRole("button", { name: /Use reviewed values/i })).toBeDisabled();
        expect(screen.getByRole("alert")).toHaveTextContent("Item quantity must be positive");
        fireEvent.click(disclosure);
        fireEvent.change(within(item).getByLabelText("Quantity"), { target: { value: "2" } });
        fireEvent.change(within(item).getByLabelText("Unit"), { target: { value: "cups" } });
        fireEvent.change(within(item).getByLabelText("Unit price"), { target: { value: "2.00" } });
        fireEvent.click(disclosure);
        fireEvent.click(screen.getByRole("button", { name: "Move item 1 down" }));
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt.mock.calls[0][0].items[1]).toEqual(expect.objectContaining({
            description: "Coffee", quantity: "2", unit: "cups", unitPrice: "2.00", lineTotal: "4.00",
        }));
    });

    it("validates a newly added item and applies it after correction", () => {
        renderReview();
        fireEvent.click(screen.getByRole("button", { name: "Add item" }));
        expect(screen.getByRole("button", { name: /Use reviewed values/i })).toBeDisabled();
        const item = screen.getByRole("group", { name: "Item 3" });
        fireEvent.change(within(item).getByLabelText("Description"), { target: { value: "Included extra" } });
        fireEvent.change(within(item).getByLabelText("Line total"), { target: { value: "0" } });
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt.mock.calls[0][0].items).toHaveLength(3);
    });

    it("supports item removal without persisting the discarded suggestion", () => {
        renderReview();
        fireEvent.click(screen.getByRole("button", { name: "Remove item 1" }));
        fireEvent.change(screen.getByLabelText(/^Subtotal/), { target: { value: "6.00" } });
        fireEvent.change(screen.getByLabelText(/^Total/), { target: { value: "6.00" } });
        fireEvent.click(screen.getByRole("button", { name: /Use reviewed values/i }));
        expect(applyReviewedReceipt.mock.calls[0][0].items).toEqual([
            expect.objectContaining({ description: "Cake" }),
        ]);
    });

    it("offers safe manual recovery after OCR failure", () => {
        useCreateExpenseMock.mockReturnValue({
            selectedGroupId: "group-1",
            currency: "CAD",
            amountDigits: 2,
            occurredOn: "2026-09-28",
            ocrStatus: "error",
            ocrDraft: null,
            ocrError: "Receipt scanning timed out.",
            applyReviewedReceipt,
            clearReceiptWorkflow,
        });
        renderReview();
        expect(screen.getByRole("alert")).toHaveTextContent("Receipt scanning timed out.");
        fireEvent.click(screen.getByRole("button", { name: /Continue manually/i }));
        expect(clearReceiptWorkflow).toHaveBeenCalledOnce();
        expect(screen.getByText("Manual form")).toBeInTheDocument();
    });
});
