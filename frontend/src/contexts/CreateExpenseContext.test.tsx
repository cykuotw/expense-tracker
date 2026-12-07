import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateExpenseProvider } from "./CreateExpenseContext";
import { useCreateExpense } from "../hooks/CreateExpenseContextHooks";
import type { ReceiptDraftResult } from "../lib/receiptOcr";

const { apiFetchMock, navigateMock, toastErrorMock, toastSuccessMock, receiptDraftMock } =
    vi.hoisted(() => ({
        apiFetchMock: vi.fn(),
        navigateMock: vi.fn(),
        toastErrorMock: vi.fn(),
        toastSuccessMock: vi.fn(),
        receiptDraftMock: vi.fn(),
    }));

vi.mock("../lib/receiptOcr", async () => ({
    ...await vi.importActual<typeof import("../lib/receiptOcr")>("../lib/receiptOcr"),
    requestReceiptDraftWithRetention: (...args: unknown[]) => receiptDraftMock(...args),
}));

vi.mock("../hooks/AuthContextHooks", () => ({
    useAuth: () => ({ userID: "user-1" }),
}));

vi.mock("react-router-dom", () => ({
    useLocation: () => ({ key: "test", pathname: "/create_expense", search: "?g=group-1", hash: "" }),
    useNavigate: () => navigateMock,
    useSearchParams: () => [new URLSearchParams("g=group-1")],
}));

vi.mock("../lib/api", async () => {
    const actual = await vi.importActual<typeof import("../lib/api")>(
        "../lib/api"
    );
    return {
        ...actual,
        apiFetch: (...args: unknown[]) => apiFetchMock(...args),
    };
});

vi.mock("react-hot-toast", () => ({
    toast: {
        error: toastErrorMock,
        success: toastSuccessMock,
    },
}));

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function CreateExpenseHarness({ reviewCategory, fullyRedeemed }: { reviewCategory?: string; fullyRedeemed?: boolean } = {}) {
    const context = useCreateExpense();

    return (
        <form aria-label="expense form" onSubmit={context.handleCreateExpense}>
            <output data-testid="expense-type">{context.selectedExpenseTypeId}</output>
            <output data-testid="category-breakdown">{JSON.stringify(context.categoryBreakdown)}</output>
            <button type="button" onClick={() => context.setSelectedExpenseTypeId("manual")}>Select manual category</button>
            <input aria-label="Keep receipt photo" type="checkbox" checked={context.keepReceipt} onChange={(event) => context.setKeepReceipt(event.target.checked)} />
            <button type="button" onClick={context.discardReceiptToken}>Don't keep photo</button>
            <button type="button" disabled={context.receiptOCREnabled !== true} onClick={() => void context.startReceiptOCR({ blob: new Blob(["jpeg"], { type: "image/jpeg" }), width: 10, height: 20, quality: 0.8 })}>Start test scan</button>
            <button type="button" onClick={() => context.clearReceiptWorkflow()}>Discard test scan</button>
            <output data-testid="scan-usage">{context.ocrUsage ? JSON.stringify(context.ocrUsage) : "none"}</output>
            <output data-testid="scan-status">{context.ocrStatus}</output>
            <output data-testid="scan-category">{context.ocrDraft?.suggestedExpenseTypeId ?? "none"}</output>
            <input
                aria-label="amount"
                type="number"
                value={context.amountInput}
                onChange={(event) => context.setAmountInput(event.target.value)}
            />
            <output data-testid="total">{context.total}</output>
            <output data-testid="redemption">{context.loyaltyRedemption}</output>
            <output data-testid="pending">{String(context.adjustmentsPending)}</output>
            <output data-testid="discount-stage">{context.receiptDiscountStage}</output>
            <output data-testid="classification-blocked">{String(context.discountClassificationBlocked)}</output>
            <output data-testid="uses-adjustment-base">{String(context.usesAdjustmentBase)}</output>
            <output data-testid="currency">{context.currency}</output>
            <output data-testid="currency-confirmation">{String(context.amountNeedsCurrencyConfirmation)}</output>
            <output data-testid="receipt-validation">{context.receiptValidationMessage}</output>
            <input aria-label="subtotal" value={context.subtotalInput} onChange={event => context.setSubtotalInput(event.target.value)} />
            <input aria-label="tax" value={context.taxInput} onChange={event => context.setTaxInput(event.target.value)} />
            <input aria-label="redemption" value={context.loyaltyRedemption ?? ""}
                onChange={event => context.changeReceiptAdjustments({ loyaltyRedemption: event.target.value })} />
            <button type="button" onClick={() => context.changeReceiptAdjustments({})}>Remove redemption</button>
            <button type="button" onClick={() => context.changeReceiptAdjustments({ receiptDiscount: "2.00" })}>Start discount</button>
            <button type="button" onClick={() => context.changeReceiptAdjustments({
                receiptDiscount: "2.00", receiptDiscountStage: "included", loyaltyRedemption: context.loyaltyRedemption,
            })}>Use included discount</button>
            <button type="button" onClick={() => context.changeReceiptAdjustments({
                receiptDiscount: "2.00", receiptDiscountStage: "total", loyaltyRedemption: context.loyaltyRedemption,
            })}>Use separate discount</button>
            <button type="button" onClick={() => context.changeReceiptAdjustments({
                receiptDiscount: "2.50", receiptDiscountStage: "total",
            })}>Use fractional discount</button>
            <button type="button" onClick={() => context.changeReceiptAdjustments({
                receiptDiscount: "2.00", receiptDiscountStage: "subtotal", loyaltyRedemption: context.loyaltyRedemption,
            })}>Use before-tax discount</button>
            <button type="button" onClick={() => context.setCurrency("JPY")}>Select Japanese yen</button>
            <button type="button" onClick={() => context.setCurrency("CAD")}>Select Canadian dollars</button>
            <output data-testid="members">
                {context.allocation.participants.length}
            </output>
            <output data-testid="participant-ids">
                {context.allocation.participants.map(({ userId }) => userId).join(",")}
            </output>
            <output data-testid="payer">{context.payer}</output>
            <output data-testid="member-load-status">
                {context.groupMembersLoadStatus}
            </output>
            <output data-testid="selected-group">
                {context.selectedGroupId}
            </output>
            <input
                aria-label="description"
                value={context.description}
                onChange={(event) =>
                    context.setDescription(event.target.value)
                }
            />
            <button
                type="button"
                onClick={() => context.setSelectedGroupId("group-2")}
            >
                Select second group
            </button>
            <button type="button" onClick={() => context.setSelectedGroupId("group-3")}>Select third group</button>
            <button type="button" onClick={context.reloadGroupMembers}>
                Retry members
            </button>
            <input
                aria-label="expense date"
                type="date"
                value={context.occurredOn}
                onChange={(event) => context.setOccurredOn(event.target.value)}
            />
            <output data-testid="indicator">
                {context.indicatorShow ? "loading" : "idle"}
            </output>
            <output data-testid="submission-error">
                {context.submissionError}
            </output>
            <button
                type="button"
                onClick={() => context.applyReviewedReceipt({
                    expenseTypeId: reviewCategory,
                    merchant: "Cafe",
                    date: "2026-09-27",
                    currencySuggestion: "USD",
                    subtotal: "5.00",
                    tax: "0.65",
                    tip: "1.00",
                    total: fullyRedeemed ? "0.00" : "6.65",
                    ...(fullyRedeemed ? { loyaltyRedemption: "6.65" } : {}),
                    items: [{
                        id: "item-1", description: "Coffee", quantity: "2",
                        unit: "cup", unitPrice: "2.50", lineTotal: "5.00",
                    }],
                })}
            >
                Apply receipt
            </button>
            <button type="button" onClick={() => context.setCategoryBreakdown([{ expenseTypeId: "type-2", amount: "200", note: "Groceries" }, { expenseTypeId: "type-3", amount: "100", note: "Trolley" }])}>Categorize purchase</button>
            <button type="button" onClick={() => {
                context.setMerchant(""); context.setSubtotalInput(""); context.setTaxInput("");
                context.setTipInput(""); context.setItems([]);
            }}>Clear receipt details</button>
            <button type="submit">Create</button>
        </form>
    );
}

describe("CreateExpenseProvider error handling", () => {
    it.each([
        { category: "type-1", breakdown: false, expected: "type-1" },
        { category: "unknown", breakdown: false, expected: "manual" },
        { category: "type-1", breakdown: true, expected: "manual" },
    ])("applies only a valid confirmed category without replacing breakdowns: $category / $breakdown", async ({ category, breakdown, expected }) => {
        render(<CreateExpenseProvider><CreateExpenseHarness reviewCategory={category} /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("expense-type")).toHaveTextContent("type-1"));
        fireEvent.click(screen.getByRole("button", { name: "Select manual category" }));
        if (breakdown) fireEvent.click(screen.getByRole("button", { name: "Categorize purchase" }));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        expect(screen.getByTestId("expense-type")).toHaveTextContent(expected);
        if (breakdown) expect(JSON.parse(screen.getByTestId("category-breakdown").textContent!)).toHaveLength(2);
    });

    it("clears usage on rescan and discard and ignores a discarded scan completing late", async () => {
        const blank = { value: "" };
        const result: ReceiptDraftResult = {
            scan: { requestId: "scan", note: "", proof: "signed" },
            draft: { merchant: { value: "Shop" }, date: blank, currencySuggestion: blank, subtotal: blank, tax: blank, tip: blank, total: { value: "10" }, items: [], suggestedExpenseTypeId: "type-1", categoryReason: "Mixed purchase." },
            receiptToken: null, receiptExpiresAt: null,
            usage: { model: "gemini-3.8-flash", tokens: { input: 100, output: 20, thinking: 0, cachedInput: 0, total: 120 }, estimatedCostUsd: 0.00015 },
        };
        let finishLate!: (value: ReceiptDraftResult) => void;
        receiptDraftMock.mockReset().mockResolvedValueOnce(result).mockImplementationOnce(() => new Promise<ReceiptDraftResult>((resolve) => { finishLate = resolve; }));
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        const start = screen.getByRole("button", { name: "Start test scan" });
        await waitFor(() => expect(start).toBeEnabled());
        fireEvent.click(start);
        await waitFor(() => expect(screen.getByTestId("scan-usage")).toHaveTextContent("0.00015"));
        expect(screen.getByTestId("scan-category")).toHaveTextContent("type-1");
        fireEvent.click(start);
        expect(screen.getByTestId("scan-status")).toHaveTextContent("scanning");
        expect(screen.getByTestId("scan-usage")).toHaveTextContent("none");
        expect(screen.getByTestId("scan-category")).toHaveTextContent("none");
        fireEvent.click(screen.getByRole("button", { name: "Discard test scan" }));
        finishLate(result);
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("idle"));
        expect(screen.getByTestId("scan-usage")).toHaveTextContent("none");
        expect(screen.getByTestId("scan-category")).toHaveTextContent("none");
        receiptDraftMock.mockResolvedValueOnce({ ...result, usage: undefined });
        fireEvent.click(start);
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("ready"));
        expect(screen.getByTestId("scan-usage")).toHaveTextContent("none");
    });
    beforeEach(() => {
        vi.clearAllMocks();
        apiFetchMock.mockImplementation((path: string) => {
            if (path === "/account") {
                return Promise.resolve(jsonResponse({ capabilities: { receiptOcr: true } }));
            }
            if (path === "/expense_create_options?groupId=group-1") {
                return Promise.resolve(
                    jsonResponse({
                        groups: [
                            {
                                id: "group-1",
                                groupName: "Group",
                                description: "",
                                currency: "CAD",
                            },
                            {
                                id: "group-2",
                                groupName: "Other group",
                                description: "",
                                currency: "USD",
                            },
                        ],
                        expenseTypes: [
                            { id: "type-1", category: "Other", name: "General" },
                        ],
                        currencies: [
                            { code: "CAD", displayName: "Canadian Dollar", minorUnitDigits: 2, amountDigits: 2 },
                            { code: "USD", displayName: "US Dollar", minorUnitDigits: 2, amountDigits: 2 },
                            { code: "JPY", displayName: "Japanese Yen", minorUnitDigits: 0, amountDigits: 0 },
                        ],
                        group: {
                            currentUserId: "user-1",
                            currency: "CAD",
                            currencySettings: {
                                settlementPreviewCurrency: "CAD",
                                currencies: ["CAD", "JPY"].map(currency => ({ currency, enabledForNewExpenses: true })),
                            },
                            members: [
                                { userId: "user-1", username: "Current" },
                            ],
                        },
                    })
                );
            }
            if (path === "/expense_create_options?groupId=group-2") {
                return Promise.resolve(
                    jsonResponse({
                        groups: [],
                        expenseTypes: [],
                        currencies: [
                            { code: "CAD", displayName: "Canadian Dollar", minorUnitDigits: 2, amountDigits: 2 },
                            { code: "USD", displayName: "US Dollar", minorUnitDigits: 2, amountDigits: 2 },
                        ],
                        group: {
                            currentUserId: "user-1",
                            currency: "USD",
                            members: [
                                { userId: "user-2", username: "Other" },
                                { userId: "user-1", username: "Current" },
                            ],
                        },
                    })
                );
            }
            if (path === "/create_expense") {
                return Promise.reject(new Error("network unavailable"));
            }
            throw new Error(`Unexpected path: ${path}`);
        });
    });

    afterEach(() => {
        cleanup();
    });

    function enableCadForSecondGroup() {
        const original = apiFetchMock.getMockImplementation()!;
        apiFetchMock.mockImplementation(async (path: string, options?: RequestInit) => {
            const response = await original(path, options);
            if (path !== "/expense_create_options?groupId=group-2") return response;
            const payload = await response.json();
            return jsonResponse({
                ...payload,
                group: {
                    ...payload.group,
                    currencySettings: {
                        settlementPreviewCurrency: "USD",
                        currencies: ["USD", "CAD"].map(currency => ({ currency, enabledForNewExpenses: true })),
                    },
                },
            });
        });
    }

    it("requires a separate pre-adjustment amount and recalculates when it is entered", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        fireEvent.change(amount, { target: { value: "20.00" } });
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "10.00" } });
        expect(amount).toHaveValue(null);
        expect(screen.getByTestId("pending")).toHaveTextContent("true");
        expect(screen.getByTestId("total")).toBeEmptyDOMElement();
        fireEvent.change(amount, { target: { value: "30.00" } });
        expect(screen.getByTestId("pending")).toHaveTextContent("false");
        expect(screen.getByTestId("total")).toHaveTextContent("20.00");
    });

    it("restores an untouched paid amount on cancellation but never restores it after an edit", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        const redemption = () => screen.getByRole("textbox", { name: "redemption" });
        const remove = screen.getByRole("button", { name: "Remove redemption" });
        fireEvent.change(amount, { target: { value: "99.00" } });
        fireEvent.change(redemption(), { target: { value: "10.00" } });
        fireEvent.click(remove);
        expect(amount).toHaveValue(99);
        fireEvent.change(redemption(), { target: { value: "10.00" } });
        fireEvent.change(amount, { target: { value: "30.00" } });
        expect(screen.getByTestId("total")).toHaveTextContent("20.00");
        fireEvent.change(amount, { target: { value: "" } });
        fireEvent.click(remove);
        expect(amount).toHaveValue(null);
        fireEvent.change(screen.getByRole("textbox", { name: "description" }), { target: { value: "Receipt" } });
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        expect(apiFetchMock).not.toHaveBeenCalledWith("/create_expense", expect.anything());
    });

    it("keeps classification and paid amount intact when a temporary currency prevents conversion", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Use fractional discount" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "amount" }), { target: { value: "30.00" } });
        expect(screen.getByTestId("total")).toHaveTextContent("27.50");
        fireEvent.click(screen.getByRole("button", { name: "Select Japanese yen" }));
        fireEvent.click(screen.getByRole("button", { name: "Use included discount" }));
        expect(screen.getByTestId("classification-blocked")).toHaveTextContent("true");
        expect(screen.getByTestId("discount-stage")).toHaveTextContent("total");
        fireEvent.click(screen.getByRole("button", { name: "Select Canadian dollars" }));
        expect(screen.getByTestId("total")).toHaveTextContent("27.50");
        fireEvent.change(screen.getByRole("textbox", { name: "description" }), { target: { value: "Receipt" } });
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock).toHaveBeenCalledWith("/create_expense", expect.anything()));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")?.[1] as RequestInit;
        expect(JSON.parse(request.body as string)).toMatchObject({ total: "27.50", receiptDiscountStage: "total" });
    });

    it("keeps the paid amount editable for an included discount", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        fireEvent.change(amount, { target: { value: "8.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Start discount" }));
        expect(screen.getByTestId("pending")).toHaveTextContent("true");
        expect(amount).toHaveValue(8);
        fireEvent.click(screen.getByRole("button", { name: "Use included discount" }));
        expect(screen.getByTestId("uses-adjustment-base")).toHaveTextContent("false");
        expect(screen.getByTestId("pending")).toHaveTextContent("false");
        expect(screen.getByTestId("total")).toHaveTextContent("8.00");
        fireEvent.click(screen.getByRole("button", { name: "Use separate discount" }));
        expect(amount).toHaveValue(10);
        expect(screen.getByTestId("total")).toHaveTextContent("8.00");
        fireEvent.click(screen.getByRole("button", { name: "Use included discount" }));
        expect(amount).toHaveValue(8);
        expect(screen.getByTestId("uses-adjustment-base")).toHaveTextContent("false");
    });

    it.each([
        { redemption: "10.00", expected: 20 },
        { redemption: "31.00", expected: null },
    ])("keeps only a reconciled amount when switching groups with redemption $redemption", async ({ redemption, expected }) => {
        enableCadForSecondGroup();
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        fireEvent.change(amount, { target: { value: "99.00" } });
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: redemption } });
        fireEvent.change(amount, { target: { value: "30.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Select second group" }));
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        expect(screen.getByTestId("redemption")).toBeEmptyDOMElement();
        expect(amount).toHaveValue(expected);
        expect(screen.getByTestId("currency")).toHaveTextContent(expected === null ? "USD" : "CAD");
    });

    it("requires a new amount when the original currency is unavailable in the destination group", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "20.00" } });
        fireEvent.change(amount, { target: { value: "120.00" } });
        expect(screen.getByTestId("total")).toHaveTextContent("100.00");
        fireEvent.click(screen.getByRole("button", { name: "Select second group" }));
        await waitFor(() => expect(screen.getByTestId("currency")).toHaveTextContent("USD"));
        expect(amount).toHaveValue(null);
        expect(screen.getByTestId("currency-confirmation")).toHaveTextContent("true");
        fireEvent.change(amount, { target: { value: "75.00" } });
        expect(screen.getByTestId("currency-confirmation")).toHaveTextContent("false");
    });

    it.each([
        { separate: "Use before-tax discount", redemption: "", paid: "30.00" },
        { separate: "Use before-tax discount", redemption: "10.00", paid: "20.00" },
        { separate: "Use separate discount", redemption: "", paid: "30.00" },
        { separate: "Use separate discount", redemption: "10.00", paid: "20.00" },
    ])("preserves the paid amount and reconciles the subtotal on a discount round trip ($separate, $redemption)", async ({ separate, redemption, paid }) => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        if (redemption) fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: redemption } });
        fireEvent.click(screen.getByRole("button", { name: separate }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "amount" }), { target: { value: "32.00" } });
        fireEvent.change(screen.getByRole("textbox", { name: "subtotal" }), { target: { value: "30.00" } });
        fireEvent.change(screen.getByRole("textbox", { name: "tax" }), { target: { value: "2.00" } });
        expect(screen.getByTestId("total")).toHaveTextContent(paid);
        fireEvent.click(screen.getByRole("button", { name: "Use included discount" }));
        expect(screen.getByRole("textbox", { name: "subtotal" })).toHaveValue("28.00");
        expect(screen.getByTestId("total")).toHaveTextContent(paid);
        expect(screen.getByTestId("receipt-validation")).toBeEmptyDOMElement();
        fireEvent.click(screen.getByRole("button", { name: separate }));
        expect(screen.getByRole("textbox", { name: "subtotal" })).toHaveValue("30.00");
        expect(screen.getByTestId("total")).toHaveTextContent(paid);
        expect(screen.getByTestId("receipt-validation")).toBeEmptyDOMElement();
    });

    it("reclassifies an entered subtotal while the amount before adjustments is still blank", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const amount = screen.getByRole("spinbutton", { name: "amount" });
        fireEvent.change(amount, { target: { value: "28.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Use before-tax discount" }));
        expect(amount).toHaveValue(null);
        fireEvent.change(screen.getByRole("textbox", { name: "subtotal" }), { target: { value: "20.00" } });
        fireEvent.change(screen.getByRole("textbox", { name: "tax" }), { target: { value: "2.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Use included discount" }));
        expect(screen.getByRole("textbox", { name: "subtotal" })).toHaveValue("18.00");
        expect(screen.getByTestId("receipt-validation")).toHaveTextContent("Subtotal, tax, and tip must add up to the total.");
    });

    it("keeps a newer reviewed receipt when the destination group responds late", async () => {
        enableCadForSecondGroup();
        const original = apiFetchMock.getMockImplementation()!;
        let resolveGroup!: () => void;
        apiFetchMock.mockImplementation((path: string, options?: RequestInit) => {
            if (path !== "/expense_create_options?groupId=group-2") return original(path, options);
            return new Promise(resolve => { resolveGroup = () => resolve(original(path, options)); });
        });
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.change(screen.getByRole("spinbutton", { name: "amount" }), { target: { value: "20.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Select second group" }));
        expect(screen.getByTestId("member-load-status")).toHaveTextContent("loading");
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        resolveGroup();
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        expect(screen.getByTestId("total")).toHaveTextContent("6.65");
    });

    it("does not transfer a discarded amount to a third group", async () => {
        const original = apiFetchMock.getMockImplementation()!;
        apiFetchMock.mockImplementation((path: string, options?: RequestInit) => {
            if (path === "/expense_create_options?groupId=group-2") return new Promise(() => {});
            if (path === "/expense_create_options?groupId=group-3") return original("/expense_create_options?groupId=group-1", options);
            return original(path, options);
        });
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.change(screen.getByRole("spinbutton", { name: "amount" }), { target: { value: "99.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Select second group" }));
        expect(screen.getByTestId("member-load-status")).toHaveTextContent("loading");
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "10.00" } });
        fireEvent.click(screen.getByRole("button", { name: "Select third group" }));
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        expect(screen.getByRole("spinbutton", { name: "amount" })).toHaveValue(null);
        fireEvent.change(screen.getByRole("textbox", { name: "description" }), { target: { value: "Receipt" } });
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        expect(apiFetchMock).not.toHaveBeenCalledWith("/create_expense", expect.anything());
    });

    it("reconciles a pending before-tax discount when the subtotal is corrected", async () => {
        function ReceiptAmounts() {
            const expense = useCreateExpense();
            return (
                <>
                    <input aria-label="Amount" value={expense.amountInput} onChange={event => expense.setAmountInput(event.target.value)} />
                    <input aria-label="Subtotal" value={expense.subtotalInput} onChange={event => expense.setSubtotalInput(event.target.value)} />
                    <button type="button" onClick={() => expense.changeReceiptAdjustments({ receiptDiscount: "5", receiptDiscountStage: "subtotal" })}>Use discount</button>
                    <output aria-label="Total paid">{expense.total}</output>
                </>
            );
        }
        render(<CreateExpenseProvider><ReceiptAmounts /></CreateExpenseProvider>);
        await waitFor(() => expect(apiFetchMock).toHaveBeenCalledWith("/expense_create_options?groupId=group-1", expect.anything()));
        fireEvent.click(screen.getByRole("button", { name: "Use discount" }));
        fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "30.00" } });
        const subtotal = screen.getByRole("textbox", { name: "Subtotal" });
        const total = screen.getByLabelText("Total paid");
        fireEvent.change(subtotal, { target: { value: "2.00" } });
        expect(total).toBeEmptyDOMElement();
        fireEvent.change(subtotal, { target: { value: "30.00" } });
        await waitFor(() => expect(total).toHaveTextContent("25.00"));
    });

    it("retains pending adjustments when the form remounts and permits editing or removal after a currency change", async () => {
        const view = render(<CreateExpenseProvider><CreateExpenseHarness key="before" /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "31.00" } });
        fireEvent.change(screen.getByRole("spinbutton", { name: "amount" }), { target: { value: "30.00" } });
        view.rerender(<CreateExpenseProvider><CreateExpenseHarness key="after" /></CreateExpenseProvider>);
        expect(screen.getByTestId("redemption")).toHaveTextContent("31.00");
        expect(screen.getByTestId("pending")).toHaveTextContent("true");
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "2.50" } });
        expect(screen.getByTestId("total")).toHaveTextContent("27.50");
        fireEvent.click(screen.getByRole("button", { name: "Select Japanese yen" }));
        expect(screen.getByTestId("pending")).toHaveTextContent("true");
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "2" } });
        expect(screen.getByTestId("total")).toHaveTextContent("28");
        fireEvent.change(screen.getByRole("textbox", { name: "redemption" }), { target: { value: "2.50" } });
        fireEvent.click(screen.getByRole("button", { name: "Remove redemption" }));
        expect(screen.getByTestId("pending")).toHaveTextContent("false");
        expect(screen.getByTestId("total")).toHaveTextContent("30.00");
    });

    function enableReceiptRetention() {
        const original = apiFetchMock.getMockImplementation()!;
        apiFetchMock.mockImplementation((path: string, options?: RequestInit) =>
            path === "/account"
                ? Promise.resolve(jsonResponse({ capabilities: { receiptOcr: true, receiptRetention: true } }))
                : original(path, options)
        );
    }

    it.each([
        { available: true, optOut: false, expected: true },
        { available: true, optOut: true, expected: false },
        { available: false, optOut: false, expected: false },
    ])("requests photo retention=$expected with storage=$available and opt-out=$optOut", async ({ available, optOut, expected }) => {
        if (available) enableReceiptRetention();
        receiptDraftMock.mockResolvedValue({
            draft: { items: [] }, scan: { requestId: "scan", note: "", proof: "signed" }, receiptToken: null, receiptExpiresAt: null,
        });
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        const start = screen.getByRole("button", { name: "Start test scan" });
        await waitFor(() => expect(start).toBeEnabled());
        expect(screen.getByLabelText("Keep receipt photo")).toHaveProperty("checked", available);
        if (optOut) fireEvent.click(screen.getByLabelText("Keep receipt photo"));
        fireEvent.click(start);
        await waitFor(() => expect(receiptDraftMock).toHaveBeenCalledWith(
            expect.any(Object), "user-1", expected, expect.any(AbortSignal), [{ id: "type-1", category: "Other", name: "General" }], undefined,
        ));
    });

    it("allows a manual expense without a photo when retention defaults on", async () => {
        enableReceiptRetention();
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        expect(screen.getByLabelText("Keep receipt photo")).toBeChecked();
        fireEvent.change(screen.getByLabelText("amount"), { target: { value: "10" } });
        fireEvent.change(screen.getByLabelText("description"), { target: { value: "Manual expense" } });
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(request.body)).not.toHaveProperty("receipt");
    });

    it("requires a retained photo token after scanning until the user opts out", async () => {
        enableReceiptRetention();
        receiptDraftMock.mockResolvedValue({
            draft: { items: [] }, scan: { requestId: "scan", note: "", proof: "signed" }, receiptToken: null, receiptExpiresAt: null,
        });
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Start test scan" }));
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        expect(screen.getByTestId("submission-error")).toHaveTextContent("Scan the photo again");
        expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(false);
        fireEvent.click(screen.getByRole("button", { name: "Don't keep photo" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
    });

    it.each([true, false])("keeps the applied scan when leaving a rescan, explicitly discarded=%s", async discard => {
        enableReceiptRetention();
        for (const name of ["first", "second"]) {
            receiptDraftMock.mockResolvedValueOnce({
                draft: { items: [] }, scan: { requestId: name, note: name, proof: name },
                receiptToken: name, receiptExpiresAt: new Date(Date.now() + 60_000).toISOString(),
            });
        }
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        const scan = screen.getByRole("button", { name: "Start test scan" });
        fireEvent.click(scan);
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        fireEvent.click(scan);
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("ready"));
        if (discard) fireEvent.click(screen.getByRole("button", { name: "Discard test scan" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(request.body)).toMatchObject({
            receiptScan: { requestId: "first", note: "first", proof: "first" },
            receipt: { keep: true, token: "first" },
        });
    });

    it("submits the default retained photo with reviewed items and allows discarding it", async () => {
        enableReceiptRetention();
        receiptDraftMock.mockResolvedValue({
            draft: { items: [] }, receiptToken: "test-receipt-token",
            scan: { requestId: "scan-2", note: "Confirmed note", proof: "proof" },
            receiptExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        });
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Start test scan" }));
        await waitFor(() => expect(screen.getByTestId("scan-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        const form = screen.getByRole("form", { name: "expense form" });
        fireEvent.submit(form);
        await waitFor(() => expect(apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")).toHaveLength(1));
        const first = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(first.body)).toMatchObject({
            receipt: { keep: true, token: "test-receipt-token" },
            receiptScan: { requestId: "scan-2", note: "Confirmed note", proof: "proof" },
            items: [{ description: "Coffee" }],
        });
        await waitFor(() => expect(screen.getByTestId("indicator")).toHaveTextContent("idle"));
        fireEvent.click(screen.getByRole("button", { name: "Don't keep photo" }));
        fireEvent.submit(form);
        await waitFor(() => expect(apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")).toHaveLength(2));
        const retry = apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")[1][1];
        expect(JSON.parse(retry.body)).not.toHaveProperty("receipt");
        expect(JSON.parse(retry.body).receiptScan).toEqual(JSON.parse(first.body).receiptScan);
    });

    it("submits a confirmed full redemption with zero spending", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness fullyRedeemed /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(request.body)).toMatchObject({ subTotal: "5.00", taxFeeTip: "1.65", total: "0.00", loyaltyRedemption: "6.65" });
    });

    it("saves a full redemption after clearing every receipt detail", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness fullyRedeemed /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        fireEvent.click(screen.getByRole("button", { name: "Clear receipt details" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(request.body)).toMatchObject({ subTotal: "6.65", taxFeeTip: "0.00", total: "0.00", loyaltyRedemption: "6.65" });
    });

    it("submits one purchase with canonical category amounts and reuses its retry key", async () => {
        render(<CreateExpenseProvider><CreateExpenseHarness /></CreateExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.change(screen.getByLabelText("amount"), { target: { value: "300" } });
        fireEvent.change(screen.getByLabelText("description"), { target: { value: "Costco" } });
        fireEvent.click(screen.getByRole("button", { name: "Categorize purchase" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(screen.getByTestId("submission-error").textContent).not.toBe(""));
        const first = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")![1];
        expect(JSON.parse(first.body)).toMatchObject({ expTypeId: "type-2", total: "300.00", categoryBreakdown: [{ expenseTypeId: "type-2", amount: "200.00", note: "Groceries" }, { expenseTypeId: "type-3", amount: "100.00", note: "Trolley" }] });
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")).toHaveLength(2));
        expect(apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")[1][1].headers["Idempotency-Key"]).toBe(first.headers["Idempotency-Key"]);
    });

    it("loads all initial form options with one page request", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId("member-load-status")).toHaveTextContent(
                "ready"
            );
        });
        const initialReads = apiFetchMock.mock.calls.filter(
            ([path]) => path !== "/create_expense" && path !== "/account"
        );
        expect(initialReads).toHaveLength(1);
        expect(initialReads[0][0]).toBe(
            "/expense_create_options?groupId=group-1"
        );
    });

    it("uses the fallback and clears the indicator after a request rejection", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("members")).toHaveTextContent("1");
        });
        fireEvent.change(screen.getByLabelText("expense date"), {
			target: { value: "2026-08-31" },
		});
        fireEvent.change(screen.getByLabelText("amount"), { target: { value: "10" } });
        fireEvent.change(screen.getByLabelText("description"), {
            target: { value: "Dinner" },
        });

        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));

        await waitFor(() =>
            expect(screen.getByTestId("submission-error")).toHaveTextContent(
                "We couldn't save this expense. Check your connection and try again."
            )
        );
        expect(screen.getByTestId("indicator")).toHaveTextContent("idle");
		expect(screen.getByLabelText("amount")).toHaveValue(10);
		expect(screen.getByLabelText("description")).toHaveValue("Dinner");
		const createRequest = apiFetchMock.mock.calls.find(
			([path]) => path === "/create_expense"
		)?.[1] as RequestInit;
		expect(JSON.parse(createRequest.body as string)).toMatchObject({
			occurredOn: "2026-08-31",
		});
        expect(toastSuccessMock).not.toHaveBeenCalled();
        expect(toastErrorMock).not.toHaveBeenCalled();
        expect(navigateMock).not.toHaveBeenCalled();
    });

    it("reloads members after choosing a different group", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId("members")).toHaveTextContent("1");
        });

        fireEvent.click(
            screen.getByRole("button", { name: "Select second group" })
        );

        await waitFor(() => {
            expect(screen.getByTestId("selected-group")).toHaveTextContent(
                "group-2"
            );
            expect(screen.getByTestId("members")).toHaveTextContent("2");
        });
        expect(apiFetchMock).toHaveBeenCalledWith(
            "/expense_create_options?groupId=group-2",
            expect.objectContaining({ method: "GET" })
        );
    });

    it("keeps the current payer and split until new group options load successfully", async () => {
        let rejectSecondGroup: ((error: Error) => void) | undefined;
        apiFetchMock.mockImplementation((path: string) => {
            if (path === "/expense_create_options?groupId=group-1") {
                return Promise.resolve(
                    jsonResponse({
                        groups: [],
                        expenseTypes: [
                            { id: "type-1", category: "Other", name: "General" },
                        ],
                        currencies: [
                            { code: "CAD", displayName: "Canadian Dollar", minorUnitDigits: 2, amountDigits: 2 },
                        ],
                        group: {
                            currentUserId: "user-1",
                            currency: "CAD",
                            members: [{ userId: "user-1", username: "Current" }],
                        },
                    })
                );
            }
            if (path === "/expense_create_options?groupId=group-2") {
                return new Promise((_, reject) => {
                    rejectSecondGroup = reject;
                });
            }
            throw new Error(`Unexpected path: ${path}`);
        });
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("participant-ids")).toHaveTextContent("user-1");
            expect(screen.getByTestId("payer")).toHaveTextContent("user-1");
        });

        fireEvent.click(screen.getByRole("button", { name: "Select second group" }));

        expect(screen.getByTestId("participant-ids")).toHaveTextContent("user-1");
        expect(screen.getByTestId("payer")).toHaveTextContent("user-1");
        rejectSecondGroup?.(new Error("load failed"));
        await waitFor(() => {
            expect(screen.getByTestId("member-load-status")).toHaveTextContent("error");
        });
        expect(screen.getByTestId("participant-ids")).toHaveTextContent("user-1");
        expect(screen.getByTestId("payer")).toHaveTextContent("user-1");
    });

    it("aborts the split-options request after leaving the form", async () => {
        let groupSignal: AbortSignal | undefined;
        apiFetchMock.mockImplementation(
            (path: string, init: RequestInit = {}) => {
                if (path === "/expense_create_options?groupId=group-1") {
                    groupSignal = init.signal as AbortSignal;
                    return new Promise(() => undefined);
                }
                throw new Error(`Unexpected path: ${path}`);
            }
        );

        const view = render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => expect(groupSignal).toBeDefined());

        view.unmount();

        expect(groupSignal?.aborted).toBe(true);
        expect(screen.queryByTestId("member-load-status")).toBeNull();
    });

    it("uses one idempotency key for an in-flight submit and an unchanged retry", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("members")).toHaveTextContent("1");
        });

        const form = screen.getByRole("form", { name: "expense form" });
        fireEvent.change(screen.getByLabelText("amount"), {
            target: { value: "10" },
        });
        fireEvent.change(screen.getByLabelText("description"), {
            target: { value: "Dinner" },
        });
        fireEvent.submit(form);
        fireEvent.submit(form);

        await waitFor(() => {
            expect(
                apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")
            ).toHaveLength(1);
        });
        const firstHeaders = apiFetchMock.mock.calls.find(
            ([path]) => path === "/create_expense"
        )?.[1]?.headers as Record<string, string>;
        expect(firstHeaders["Idempotency-Key"]).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        );

        await waitFor(() =>
            expect(screen.getByTestId("indicator")).toHaveTextContent("idle")
        );
        fireEvent.submit(form);
        await waitFor(() => {
            expect(
                apiFetchMock.mock.calls.filter(
                    ([path]) => path === "/create_expense"
                )
            ).toHaveLength(2);
        });
        const retryHeaders = apiFetchMock.mock.calls.filter(
            ([path]) => path === "/create_expense"
        )[1][1]?.headers as Record<string, string>;
        expect(retryHeaders["Idempotency-Key"]).toBe(firstHeaders["Idempotency-Key"]);
    });

    it("uses a new idempotency key when the visible values change before retry", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("members")).toHaveTextContent("1");
        });

        const form = screen.getByRole("form", { name: "expense form" });
        fireEvent.change(screen.getByLabelText("amount"), { target: { value: "10" } });
        fireEvent.change(screen.getByLabelText("description"), {
            target: { value: "Dinner" },
        });
        fireEvent.submit(form);
        await waitFor(() => expect(screen.getByTestId("indicator")).toHaveTextContent("idle"));

        fireEvent.change(screen.getByLabelText("description"), {
            target: { value: "Updated dinner" },
        });
        fireEvent.submit(form);
        await waitFor(() => {
            expect(
                apiFetchMock.mock.calls.filter(([path]) => path === "/create_expense")
            ).toHaveLength(2);
        });

        const createRequests = apiFetchMock.mock.calls.filter(
            ([path]) => path === "/create_expense"
        );
        const firstHeaders = createRequests[0][1]?.headers as Record<
            string,
            string
        >;
        const retryHeaders = createRequests[1][1]?.headers as Record<
            string,
            string
        >;
        expect(retryHeaders["Idempotency-Key"]).not.toBe(
            firstHeaders["Idempotency-Key"]
        );
    });

    it("submits only reviewed receipt values through the confirmed item contract", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );
        await waitFor(() => expect(screen.getByTestId("members")).toHaveTextContent("1"));

        fireEvent.click(screen.getByRole("button", { name: "Apply receipt" }));
        fireEvent.submit(screen.getByRole("form", { name: "expense form" }));

        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path]) => path === "/create_expense")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([path]) => path === "/create_expense")?.[1] as RequestInit;
        expect(JSON.parse(request.body as string)).toMatchObject({
            description: "Cafe",
            providerName: "Cafe",
            occurredOn: "2026-09-27",
            currency: "CAD",
            subTotal: "5.00",
            taxFeeTip: "1.65",
            total: "6.65",
            items: [{
                description: "Coffee", quantity: "2", unit: "cup",
                unitPrice: "2.50", lineTotal: "5.00",
            }],
        });
    });

    it("keeps the amount input editable when it is cleared or replaced", async () => {
        render(
            <CreateExpenseProvider>
                <CreateExpenseHarness />
            </CreateExpenseProvider>
        );

        const amountInput = screen.getByLabelText("amount");
        fireEvent.change(amountInput, { target: { value: "12.50" } });
        expect(amountInput).toHaveValue(12.5);
        expect(screen.getByTestId("total")).toHaveTextContent("12.50");

        fireEvent.change(amountInput, { target: { value: "" } });
        expect(amountInput).toHaveValue(null);
        expect(screen.getByTestId("total")).toHaveTextContent("");
    });
});
