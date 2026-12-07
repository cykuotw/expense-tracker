import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditExpenseProvider } from "./EditExpenseContext";
import { useEditExpense } from "../hooks/EditExpenseContextHooks";

const { apiFetchMock, navigateMock, toastErrorMock, toastSuccessMock } =
    vi.hoisted(() => ({
        apiFetchMock: vi.fn(),
        navigateMock: vi.fn(),
        toastErrorMock: vi.fn(),
        toastSuccessMock: vi.fn(),
    }));

vi.mock("react-router-dom", () => ({
    useLocation: () => ({ key: "test", pathname: "/expense/expense-1/edit", search: "", hash: "" }),
    useNavigate: () => navigateMock,
    useParams: () => ({ id: "expense-1" }),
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

const expenseDetail = {
    expenseId: "expense-1",
    description: "Dinner",
    createdByUserID: "user-1",
    createdByUsername: "Current",
    expenseTypeId: "type-1",
    expenseType: "General",
    subTotal: "10.00",
    taxFeeTip: "0.00",
    total: "10.00",
    currency: "CAD",
    expenseTime: "2026-01-01T00:00:00Z",
    occurredOn: "2026-01-01",
    invoiceUrl: "",
    currentUser: "user-1",
    groupId: "group-1",
    allocation: {
        mode: "equal" as const,
        participants: [{ userId: "user-1" }],
    },
    items: [],
    ledgers: [
        {
            id: "ledger-1",
            lenderUserId: "user-1",
            lenderUsername: "Current",
            borrowerUserId: "user-1",
            borrowerUsername: "Current",
            share: "10.00",
        },
    ],
};

function editOptions(
    expense: typeof expenseDetail | null = expenseDetail,
    members = [{ userId: "user-1", username: "Current" }]
) {
    return {
        expense,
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
        ],
        group: {
            currentUserId: expense?.currentUser ?? "user-1",
            currency: "CAD",
            members,
        },
    };
}

function EditExpenseHarness() {
    const context = useEditExpense();

    return (
        <form aria-label="edit form" onSubmit={context.handleUpdateExpense}>
            <output data-testid="currency">{context.formData.currency}</output>
            <output data-testid="allocation-mode">
                {context.formData.allocation.mode}
            </output>
            <output data-testid="payer">{context.formData.payerUserId}</output>
            <output data-testid="members">{context.groupMembers.length}</output>
            <output data-testid="member-load-status">
                {context.groupMembersLoadStatus}
            </output>
            <output data-testid="indicator">
                {context.indicatorShow ? "loading" : "idle"}
            </output>
            <output data-testid="has-changes">
                {context.hasChanges ? "changed" : "unchanged"}
            </output>
            <output data-testid="description">
                {context.formData.description}
            </output>
            <output data-testid="submission-error">
                {context.submissionError}
            </output>
            <output data-testid="paid">{context.formData.total}</output>
            <output data-testid="pending-redemption">{context.pendingReceiptAdjustments?.loyaltyRedemption}</output>
            <output data-testid="preview-paid">{context.receiptAdjustmentPreview?.total}</output>
            <button type="button" onClick={() => context.setPendingReceiptAdjustments({
                receiptDiscount: context.formData.receiptDiscount,
                receiptDiscountStage: "included",
                loyaltyRedemption: context.formData.loyaltyRedemption,
            })}>Reclassify discount</button>
            <button type="button" onClick={() => context.setPendingReceiptAdjustments({ loyaltyRedemption: "5.00" })}>Change redemption</button>
            <button type="button" onClick={context.applyReceiptAdjustments}>Apply adjustments</button>
            <button
                type="button"
                onClick={() =>
                    context.setFormData((current) => ({
                        ...current,
                        description: "Updated dinner",
                    }))
                }
            >
                Change description
            </button>
            <button
                type="button"
                onClick={() =>
                    context.setFormData((current) => ({
                        ...current,
                        description: "Dinner",
                    }))
                }
            >
                Restore description
            </button>
            <button type="button" onClick={() => context.setFormData(current => ({
                ...current, receiptDetails: { merchant: "", subtotal: "", tax: "", tip: "", items: [] },
            }))}>Clear receipt details</button>
            <button type="submit">Update</button>
        </form>
    );
}

describe("EditExpenseProvider error handling", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        apiFetchMock.mockImplementation(
            (path: string, init: RequestInit = {}) => {
                if (path === "/expense/expense-1" && init.method === "PUT") {
                    return Promise.resolve(
                        jsonResponse(
                            {
                                error: "database-password-secret",
                                code: "user_not_permitted",
                            },
                            403
                        )
                    );
                }
                if (path === "/expense/expense-1/edit-options") {
                    return Promise.resolve(jsonResponse(editOptions()));
                }
                if (
                    path ===
                    "/expense/expense-1/edit-options?groupId=group-2"
                ) {
                    return Promise.resolve(
                        jsonResponse(
                            editOptions(expenseDetail, [
                                { userId: "user-2", username: "Other" },
                                { userId: "user-1", username: "Current" },
                            ])
                        )
                    );
                }
                throw new Error(`Unexpected path: ${path}`);
            }
        );
    });

    it("preserves paid on reclassification in the update payload", async () => {
        const existing = {
            ...expenseDetail, subTotal: "30.00", total: "18.00", loyaltyRedemption: "10.00",
            receiptDiscount: "2.00", receiptDiscountStage: "total",
        };
        const original = apiFetchMock.getMockImplementation()!;
        apiFetchMock.mockImplementation((path: string, init: RequestInit) => path.endsWith("/edit-options")
            ? Promise.resolve(jsonResponse(editOptions(existing))) : original(path, init));
        render(<EditExpenseProvider><EditExpenseHarness /></EditExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Reclassify discount" }));
        expect(screen.getByTestId("preview-paid")).toHaveTextContent("18.00");
        fireEvent.click(screen.getByRole("button", { name: "Apply adjustments" }));
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        await waitFor(() => expect(apiFetchMock).toHaveBeenCalledWith("/expense/expense-1", expect.objectContaining({ method: "PUT" })));
        const request = apiFetchMock.mock.calls.find(([, init]) => init?.method === "PUT")?.[1] as RequestInit;
        expect(JSON.parse(request.body as string)).toMatchObject({ receiptDiscountStage: "included", total: "18.00", subTotal: "28.00" });
    });

    it("retains pending adjustments across an editor remount and blocks saving until applied", async () => {
        const existing = { ...expenseDetail, subTotal: "30.00", total: "20.00", loyaltyRedemption: "10.00" };
        const original = apiFetchMock.getMockImplementation()!;
        apiFetchMock.mockImplementation((path: string, init: RequestInit) => path.endsWith("/edit-options")
            ? Promise.resolve(jsonResponse(editOptions(existing))) : original(path, init));
        const view = render(<EditExpenseProvider><EditExpenseHarness key="before" /></EditExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Change redemption" }));
        fireEvent.click(screen.getByRole("button", { name: "Change description" }));
        view.rerender(<EditExpenseProvider><EditExpenseHarness key="after" /></EditExpenseProvider>);
        expect(screen.getByTestId("pending-redemption")).toHaveTextContent("5.00");
        expect(screen.getByTestId("paid")).toHaveTextContent("20.00");
        expect(screen.getByTestId("preview-paid")).toHaveTextContent("25.00");
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        expect(apiFetchMock).not.toHaveBeenCalledWith("/expense/expense-1", expect.objectContaining({ method: "PUT" }));
        fireEvent.click(screen.getByRole("button", { name: "Apply adjustments" }));
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        await waitFor(() => expect(apiFetchMock).toHaveBeenCalledWith("/expense/expense-1", expect.objectContaining({ method: "PUT" })));
        const request = apiFetchMock.mock.calls.find(([, init]) => init?.method === "PUT")?.[1] as RequestInit;
        expect(JSON.parse(request.body as string)).toMatchObject({ loyaltyRedemption: "5.00", total: "25.00" });
    });

    afterEach(() => {
        cleanup();
    });

    it("preserves category notes, confirmed item IDs, and receipt amounts during a category-expense edit", async () => {
        const detailed = { ...expenseDetail, providerName: "Costco", total: "300", subTotal: "280", taxFeeTip: "20",
            categoryBreakdown: [{ expenseTypeId: "type-1", amount: "200", note: "Groceries" }, { expenseTypeId: "type-2", amount: "100", note: "Trolley" }],
            items: [{ itemId: "item-1", itemName: "Purchases", itemSubTotal: "280", description: "Purchases", lineTotal: "280", quantity: null, unit: null, unitPrice: null }] };
        apiFetchMock.mockImplementation((path: string) => Promise.resolve(jsonResponse(path.endsWith("edit-options") ? { ...editOptions(), expense: detailed } : {}, path.endsWith("edit-options") ? 200 : 403)));
        render(<EditExpenseProvider><EditExpenseHarness /></EditExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Change description" }));
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([path, init]) => path === "/expense/expense-1" && init.method === "PUT")).toBe(true));
        const body = JSON.parse(apiFetchMock.mock.calls.find(([path, init]) => path === "/expense/expense-1" && init.method === "PUT")![1].body);
        expect(body).toMatchObject({ total: "300.00", subTotal: "280.00", taxFeeTip: "20.00", providerName: "Costco", categoryBreakdown: [{ expenseTypeId: "type-1", amount: "200.00", note: "Groceries" }, { expenseTypeId: "type-2", amount: "100.00", note: "Trolley" }], items: [{ itemId: "item-1", description: "Purchases", lineTotal: "280.00" }] });
        expect(body.categoryBreakdown[0]).not.toHaveProperty("clientId");
    });

    it.each([["27.66", "0.00"], ["10.00", "17.66"]])("preserves redemption %s when reopening and saving", async (redeemed, net) => {
        const expense = { ...expenseDetail, subTotal: "24.48", taxFeeTip: "3.18", total: net, loyaltyRedemption: redeemed };
        apiFetchMock.mockImplementation((path: string) => Promise.resolve(jsonResponse(path.endsWith("edit-options") ? { ...editOptions(), expense } : {}, 200)));
        render(<EditExpenseProvider><EditExpenseHarness /></EditExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Change description" }));
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([, init]) => init?.method === "PUT")![1];
        const payload = JSON.parse(request.body);
        expect(payload).toMatchObject({ subTotal: "24.48", taxFeeTip: "3.18", total: net });
        expect(payload).not.toHaveProperty("loyaltyRedemption");
        expect(payload).not.toHaveProperty("clearLoyaltyRedemption");
    });

    it.each([["27.66", "0.00"], ["10.00", "17.66"]])("derives the printed subtotal when clearing receipt details for redemption %s", async (redeemed, net) => {
        const expense = { ...expenseDetail, subTotal: "24.48", taxFeeTip: "3.18", total: net, loyaltyRedemption: redeemed };
        apiFetchMock.mockImplementation((path: string) => Promise.resolve(jsonResponse(path.endsWith("edit-options") ? { ...editOptions(), expense } : {}, 200)));
        render(<EditExpenseProvider><EditExpenseHarness /></EditExpenseProvider>);
        await waitFor(() => expect(screen.getByTestId("member-load-status")).toHaveTextContent("ready"));
        fireEvent.click(screen.getByRole("button", { name: "Clear receipt details" }));
        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));
        await waitFor(() => expect(apiFetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
        const request = apiFetchMock.mock.calls.find(([, init]) => init?.method === "PUT")![1];
        expect(JSON.parse(request.body)).toMatchObject({ subTotal: "27.66", taxFeeTip: "0.00", total: net });
    });

    it("loads all initial editor data with one page request", async () => {
        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId("member-load-status")).toHaveTextContent(
                "ready"
            );
        });
        const initialReads = apiFetchMock.mock.calls.filter(
            ([, init]) => init?.method === "GET"
        );
        expect(initialReads).toHaveLength(1);
        expect(initialReads[0][0]).toBe("/expense/expense-1/edit-options");
    });

    it("shows a safe update error without exposing the backend message", async () => {
        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("currency")).toHaveTextContent("CAD");
            expect(screen.getByTestId("member-load-status")).toHaveTextContent(
                "ready"
            );
        });

        fireEvent.click(screen.getByRole("button", { name: "Change description" }));

        fireEvent.submit(screen.getByRole("form", { name: "edit form" }));

        await waitFor(() =>
            expect(screen.getByTestId("submission-error")).toHaveTextContent(
                "You no longer have permission to save expenses in this group."
            )
        );
		expect(screen.getByTestId("submission-error")).not.toHaveTextContent(
			"database-password-secret"
		);
		expect(screen.getByTestId("description")).toHaveTextContent(
			"Updated dinner"
		);
		const updateRequest = apiFetchMock.mock.calls.find(
			([path, init]) =>
				path === "/expense/expense-1" && init?.method === "PUT"
		)?.[1] as RequestInit;
		expect(JSON.parse(updateRequest.body as string)).toMatchObject({
			occurredOn: "2026-01-01",
		});
        expect(screen.getByTestId("indicator")).toHaveTextContent("idle");
        expect(toastSuccessMock).not.toHaveBeenCalled();
        expect(toastErrorMock).not.toHaveBeenCalled();
        expect(navigateMock).not.toHaveBeenCalled();
    });

    it("blocks duplicate update requests while one is in flight", async () => {
        let resolveUpdate: ((response: Response) => void) | undefined;
        apiFetchMock.mockImplementation(
            (path: string, init: RequestInit = {}) => {
                if (path === "/expense/expense-1/edit-options") {
                    return Promise.resolve(jsonResponse(editOptions()));
                }
                if (path === "/expense/expense-1" && init.method === "PUT") {
                    return new Promise<Response>((resolve) => {
                        resolveUpdate = resolve;
                    });
                }
                throw new Error(`Unexpected path: ${path}`);
            }
        );
        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );
        await waitFor(() => {
            expect(screen.getByTestId("member-load-status")).toHaveTextContent(
                "ready"
            );
        });
        fireEvent.click(
            screen.getByRole("button", { name: "Change description" })
        );

        const form = screen.getByRole("form", { name: "edit form" });
        fireEvent.submit(form);
        fireEvent.submit(form);

        expect(
            apiFetchMock.mock.calls.filter(
                ([path, init]) =>
                    path === "/expense/expense-1" && init?.method === "PUT"
            )
        ).toHaveLength(1);
        resolveUpdate?.(
            jsonResponse({ code: "user_not_permitted", error: "raw" }, 403)
        );
        await waitFor(() =>
            expect(screen.getByTestId("indicator")).toHaveTextContent("idle")
        );
    });

    it("tracks edits relative to the loaded expense", async () => {
        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId("currency")).toHaveTextContent("CAD");
        });
        expect(screen.getByTestId("has-changes")).toHaveTextContent("unchanged");

        fireEvent.click(screen.getByRole("button", { name: "Change description" }));

        expect(screen.getByTestId("has-changes")).toHaveTextContent("changed");

        fireEvent.click(screen.getByRole("button", { name: "Restore description" }));

        expect(screen.getByTestId("has-changes")).toHaveTextContent("unchanged");
    });

    it("aborts stale reads after leaving the editor", async () => {
        let expenseSignal: AbortSignal | undefined;
        apiFetchMock.mockImplementation(
            (path: string, init: RequestInit = {}) => {
                if (path === "/expense/expense-1/edit-options") {
                    expenseSignal = init.signal as AbortSignal;
                    return new Promise(() => undefined);
                }
                throw new Error(`Unexpected path: ${path}`);
            }
        );

        const view = render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );
        await waitFor(() => expect(expenseSignal).toBeDefined());

        view.unmount();

        expect(expenseSignal?.aborted).toBe(true);
        expect(toastErrorMock).not.toHaveBeenCalled();
    });

    it("restores a stored two-person allocation without changing it", async () => {
        apiFetchMock.mockImplementation((path: string) => {
            if (path === "/expense/expense-1/edit-options") {
                return Promise.resolve(
                    jsonResponse(editOptions({
                        ...expenseDetail,
                        currentUser: "user-b",
                        allocation: {
                            mode: "equal" as const,
                            participants: [
                                { userId: "user-a" },
                                { userId: "user-b" },
                            ],
                        },
                        ledgers: [
                            {
                                id: "ledger-a",
                                lenderUserId: "user-a",
                                lenderUsername: "A",
                                borrowerUserId: "user-a",
                                borrowerUsername: "A",
                                share: "5.00",
                            },
                            {
                                id: "ledger-b",
                                lenderUserId: "user-a",
                                lenderUsername: "A",
                                borrowerUserId: "user-b",
                                borrowerUsername: "B",
                                share: "5.00",
                            },
                        ],
                    }, [
                        { userId: "user-a", username: "A" },
                        { userId: "user-b", username: "B" },
                    ]))
                );
            }
            throw new Error(`Unexpected path: ${path}`);
        });

        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId("member-load-status")).toHaveTextContent(
                "ready"
            );
        });
        expect(screen.getByTestId("payer")).toHaveTextContent("user-a");
        expect(screen.getByTestId("allocation-mode")).toHaveTextContent("equal");
        expect(screen.getByTestId("has-changes")).toHaveTextContent(
            "unchanged"
        );
    });

    it("keeps the editor mounted when the expense payload is null", async () => {
        apiFetchMock.mockImplementation((path: string) => {
            if (path === "/expense/expense-1/edit-options") {
                return Promise.resolve(jsonResponse(editOptions(null)));
            }
            throw new Error(`Unexpected path: ${path}`);
        });

        render(
            <EditExpenseProvider>
                <EditExpenseHarness />
            </EditExpenseProvider>
        );

        await waitFor(() => {
            expect(toastErrorMock).toHaveBeenCalledWith(
                "Failed to load expense."
            );
        });
        expect(screen.getByRole("form", { name: "edit form" })).toBeInTheDocument();
        expect(apiFetchMock).not.toHaveBeenCalledWith(
            expect.stringContaining("undefined"),
            expect.anything()
        );
    });
});
