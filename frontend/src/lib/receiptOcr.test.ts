import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock("./api", async () => {
    const actual = await vi.importActual<typeof import("./api")>("./api");
    return { ...actual, apiFetch: (...args: unknown[]) => apiFetchMock(...args) };
});
vi.mock("../configs/config", () => ({ API_URL: "https://api.example.test/api/v0" }));

import { OCR_CLIENT_TIMEOUT_MS, parseOCRDraft, parseOCRScanUsage, ReceiptOCRError, requestReceiptDraft, requestReceiptDraftWithRetention } from "./receiptOcr";

const field = (value: string, provenance = "provider") => ({ value, provenance });
const draft = {
    merchant: field("Cafe"),
    date: { ...field("2026-09-27"), requiresReview: true },
    currencySuggestion: field("CAD"),
    subtotal: field("5.00"),
    tax: field("0.65"),
    tip: field(""),
    total: field("5.65"),
    items: [{
        description: field("Coffee"),
        quantity: field("1", "inferred"),
        unitPrice: field("5.00"),
        lineTotal: field("5.00"),
    }],
};
const scan = { requestId: "00000000-0000-4000-8000-000000000001", proof: "signed" };
const receipt = { blob: new Blob(["jpeg"], { type: "image/jpeg" }), width: 10, height: 20, quality: 0.8 };

function jsonResponse(value: unknown, status = 200) {
    return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

describe("receipt OCR client", () => {
    it.each([
        { suggestedExpenseTypeId: {}, categoryReason: "Milk" },
        { suggestedExpenseTypeId: "groceries", categoryReason: "x".repeat(501) },
        { suggestedExpenseTypeId: "groceries", categoryReason: null },
    ])("keeps valid receipt values when optional suggestion is malformed", (suggestion) => {
        const result = parseOCRDraft({ ...draft, ...suggestion });
        expect(result.total.value).toBe("5.65");
        expect(result.suggestedExpenseTypeId).toBeUndefined();
        expect(result.categoryReason).toBeUndefined();
    });

    it.each([false, true])("sends the loaded catalog, or omits all classification context when oversized: %s", async (oversized) => {
        apiFetchMock.mockResolvedValue(jsonResponse({ token: "token", requestId: "00000000-0000-4000-8000-000000000001", contentType: "image/jpeg", maxBytes: 3_670_016, expiresAt: "2026-09-27T12:00:00Z" }, 201));
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ requestId: "00000000-0000-4000-8000-000000000001", draft, scan }));
        vi.stubGlobal("fetch", fetchMock);
        const catalog = [{ id: "00000000-0000-4000-8000-000000000002", name: oversized ? "x".repeat(257) : "Groceries", category: "Food" }];
        await requestReceiptDraftWithRetention(receipt, "account-1", false, undefined, catalog);
        const body = (fetchMock.mock.calls[0][1] as RequestInit).body as FormData;
        expect(JSON.parse(body.get("categories") as string)).toEqual(oversized ? [] : catalog);
        expect(apiFetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it.each([undefined, { ...scan, requestId: "other" }, { ...scan, proof: "" }, { ...scan, proof: " " }])(
        "rejects a successful draft without a usable association (%j)", async invalidScan => {
            apiFetchMock.mockResolvedValue(jsonResponse({ token: "token", requestId: scan.requestId, contentType: "image/jpeg", maxBytes: 3670016, expiresAt: "2099-01-01" }, 201));
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ requestId: scan.requestId, draft, scan: invalidScan })));
            await expect(requestReceiptDraftWithRetention(receipt, "account-1", false)).rejects.toMatchObject({ code: "invalid_draft" });
        },
    );
    it("parses optional usage and drops malformed telemetry independently of the draft", () => {
        const tokens = { input: 1000, output: 100, thinking: 50, cachedInput: 200, total: 1150 };
        const usage = { model: "gemini-3.8-flash", tokens, estimatedCostUsd: 0.0011775 };
        expect(parseOCRScanUsage(usage)).toEqual(usage);
        expect(parseOCRScanUsage(undefined)).toBeNull();
        for (const invalid of [{ ...tokens, input: -1 }, { ...tokens, output: 0.5 }, { ...tokens, cachedInput: 1001 }, { ...tokens, total: 1 }]) {
            expect(parseOCRScanUsage({ ...usage, tokens: invalid })).toEqual({ ...usage, tokens: null, estimatedCostUsd: null });
        }
        for (const invalid of [NaN, Infinity, -1, "0.001"]) {
            expect(parseOCRScanUsage({ ...usage, estimatedCostUsd: invalid })?.estimatedCostUsd).toBeNull();
        }
    });
    beforeEach(() => {
        apiFetchMock.mockClear();
        vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("mints a capability then uploads multipart without browser credentials", async () => {
        apiFetchMock.mockResolvedValue(jsonResponse({
            token: "token",
            requestId: "00000000-0000-4000-8000-000000000001",
            contentType: "image/jpeg",
            maxBytes: 3_670_016,
            expiresAt: "2026-09-27T12:00:00Z",
        }, 201));
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
            requestId: "00000000-0000-4000-8000-000000000001",
            draft, scan,
        }));
        vi.stubGlobal("fetch", fetchMock);

        await expect(requestReceiptDraft(receipt, "account-1")).resolves.toMatchObject({ merchant: { value: "Cafe" } });
        expect(apiFetchMock).toHaveBeenCalledWith("/ocr/capabilities", expect.objectContaining({ method: "POST" }));
        expect(fetchMock).toHaveBeenCalledWith(
            "https://api.example.test/api/v0/ocr/drafts?draftVersion=2",
            expect.objectContaining({
                credentials: "omit",
                body: expect.any(FormData),
                headers: expect.objectContaining({
                    Authorization: "Bearer token",
                    "X-OCR-Account-ID": "account-1",
                    "X-OCR-Request-ID": "00000000-0000-4000-8000-000000000001",
                }),
            }),
        );
        const init = fetchMock.mock.calls[0][1] as RequestInit;
        const body = init.body as FormData;
        expect((body.get("image") as File).type).toBe("image/jpeg");
        expect(body.get("categories")).toBe("[]");
        expect(init.headers).not.toHaveProperty("Content-Type");
    });

    it("requires an explicit keep choice and a returned token before claiming retention", async () => {
        apiFetchMock.mockResolvedValue(jsonResponse({
            token: "capability", requestId: "00000000-0000-4000-8000-000000000001",
            contentType: "image/jpeg", maxBytes: 3_670_016, expiresAt: "2026-09-27T12:00:00Z",
        }, 201));
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
            requestId: "00000000-0000-4000-8000-000000000001", draft,
        })));
        await expect(requestReceiptDraftWithRetention(receipt, "account-1", true)).rejects.toMatchObject({
            code: "receipt_storage_unavailable",
        });
        const body = JSON.parse((apiFetchMock.mock.lastCall![1] as RequestInit).body as string);
        expect(body.keepReceipt).toBe(true);
    });

    it.each([
        ["submitted", undefined],
        ["", "unexpected"],
        ["submitted", "changed"],
        ["", null],
    ] as const)("rejects a mismatched note before review", async (submitted, returned) => {
        apiFetchMock.mockResolvedValue(jsonResponse({ token: "token", requestId: scan.requestId, contentType: "image/jpeg", maxBytes: 3670016, expiresAt: "2099-01-01" }, 201));
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ requestId: scan.requestId, draft, scan: { ...scan, note: returned } })));
        await expect(requestReceiptDraftWithRetention(receipt, "account-1", false, undefined, [], submitted))
            .rejects.toMatchObject({ code: "invalid_draft" });
    });

    it("returns per-request usage alongside the draft without requiring retention", async () => {
        apiFetchMock.mockResolvedValue(jsonResponse({ token: "capability", requestId: "00000000-0000-4000-8000-000000000001", contentType: "image/jpeg", maxBytes: 3_670_016, expiresAt: "2026-09-27T12:00:00Z" }, 201));
        const usage = { model: "gemini-3.8-flash", tokens: { input: 100, output: 20, thinking: 0, cachedInput: 0, total: 120 }, estimatedCostUsd: 0.00015 };
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ requestId: "00000000-0000-4000-8000-000000000001", draft, usage, scan: { requestId: "00000000-0000-4000-8000-000000000001", note: "CT\nMoney", proof: "proof" } })));
        const result = await requestReceiptDraftWithRetention(receipt, "account-1", false, undefined, [], " \u0085CT\r\nMoney ");
        expect(result.scan).toEqual({ requestId: "00000000-0000-4000-8000-000000000001", note: "CT\nMoney", proof: "proof" });
        expect(result.usage).toEqual(usage);
        expect(result.draft.merchant.value).toBe("Cafe");
        expect(result.receiptToken).toBeNull();
    });

    it("maps a revoked grant to an actionable safe error", async () => {
        apiFetchMock.mockResolvedValue(jsonResponse({
            error: "not available",
            code: "receipt_ocr_not_granted",
        }, 403));
        await expect(requestReceiptDraft(receipt, "account-1")).rejects.toMatchObject({
            code: "receipt_ocr_not_granted",
        });
    });

    it("rejects malformed provider-neutral drafts", () => {
        expect(() => parseOCRDraft({ items: [{ description: null }] })).toThrow(ReceiptOCRError);
    });

    it("aborts capability acquisition at the bounded client timeout", async () => {
        expect(OCR_CLIENT_TIMEOUT_MS).toBe(60_000);
        vi.useFakeTimers();
        apiFetchMock.mockImplementation((_path: string, init: RequestInit) => new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }));
        const pending = requestReceiptDraft(receipt, "account-1");
        const rejection = expect(pending).rejects.toMatchObject({ code: "ocr_timeout" });
        await vi.advanceTimersByTimeAsync(OCR_CLIENT_TIMEOUT_MS);
        await rejection;
    });
});
