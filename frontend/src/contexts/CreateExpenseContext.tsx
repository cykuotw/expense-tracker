import type { ReceiptAdjustments } from "../types/ocr";
import {
    FormEvent,
    ReactNode,
    useCallback,
    useEffect,
    useMemo,
    useReducer,
    useRef,
    useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import { useReturnNavigation } from "../hooks/navigation";
import { toast } from "react-hot-toast";
import { CreateExpenseContext } from "../hooks/CreateExpenseContextHooks";
import { useAuth } from "../hooks/AuthContextHooks";
import {
    apiFetch,
    asArray,
} from "../lib/api";
import {
    getExpenseSubmissionErrorMessage,
    getExpenseSubmissionFallback,
} from "../lib/expenseSubmissionError";
import { calculateExpenseAllocation } from "../lib/expenseAllocation";
import { isDateOnly, todayDateOnly } from "../lib/dateOnly";
import {
    CurrencyMetadata,
    currencyAmountDigits,
    decimalToUnits,
    unitsToDecimal,
} from "../lib/money";
import { ExpenseAllocation } from "../types/allocation";
import {
    CreateExpenseOptionsData,
    ConfirmedReceiptScan,
    ExpenseCreateData,
    ExpenseCategoryAmount,
    ExpenseTypeItem,
} from "../types/expense";
import {
    GroupListItem,
    GroupMember,
    GroupMembersLoadStatus,
} from "../types/group";
import { legacyCurrencySettings } from "../lib/currencySettings";
import ArchivedGroupMessage from "../components/group/ArchivedGroupMessage";
import { requestReceiptDraftWithRetention, ReceiptOCRError } from "../lib/receiptOcr";
import { hasReceiptAdjustments, printedReceiptTotal, validateReceiptExpense } from "../lib/receiptDraft";
import { createReceiptAmountsReducer, deriveCreateReceiptAmounts, emptyCreateReceiptAmounts } from "../lib/createReceiptAmounts";
import type { PreparedReceipt } from "../lib/receiptEditor";
import type { AccountSettingsData } from "../types/account";
import type { OCRDraft, OCRScanUsage, ReviewedReceiptDraft } from "../types/ocr";

import { calculateCategoryBreakdown, categoryBreakdownPayload } from "../lib/categoryBreakdown";

const EMPTY_ALLOCATION: ExpenseAllocation = {
    mode: "equal",
    participants: [],
};

interface ReceiptScanSource {
    scan: ConfirmedReceiptScan;
    keepPhoto: boolean;
    receiptToken: string | null;
    receiptExpiresAt: string | null;
}

export const CreateExpenseProvider = ({
    children,
}: {
    children: ReactNode;
}) => {
    const { finish } = useReturnNavigation("/");
    const { userID } = useAuth();
    const [searchParams] = useSearchParams();
    const groupId = searchParams.get("g");
    const [indicatorShow, setIndicatorShow] = useState(false);
    const [submissionError, setSubmissionError] = useState<string | null>(null);
    const submissionInFlightRef = useRef(false);
    const submissionIntentRef = useRef<{
        key: string;
        fingerprint: string;
    } | null>(null);
    const [mainFormVisited, setMainFormVisited] = useState(false);

    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
        groupId
    );
    const [selectedExpenseTypeId, setSelectedExpenseTypeId] = useState("");
    const [groupArchived, setGroupArchived] = useState(false);
    const [categoryBreakdown, setCategoryBreakdown] = useState<ExpenseCategoryAmount[]>([]);
    const [receiptAmounts, dispatchReceiptAmounts] = useReducer(createReceiptAmountsReducer, emptyCreateReceiptAmounts);
    const { adjustments: receiptAdjustments, subtotal: subtotalInput, tax: taxInput, tip: tipInput, items, currency } = receiptAmounts;
    const { loyaltyRedemption } = receiptAdjustments;
    const groupRequest = useRef(0);
    const [description, setDescription] = useState("");
    const [occurredOn, setOccurredOn] = useState(todayDateOnly);
    const [enabledCurrencies, setEnabledCurrencies] = useState<CurrencyMetadata[]>([]);
    const [payer, setPayer] = useState("");
    const [allocation, setAllocation] =
        useState<ExpenseAllocation>(EMPTY_ALLOCATION);
    const [merchant, setMerchant] = useState("");
    const [receiptOCREnabled, setReceiptOCREnabled] = useState<boolean | null>(null);
    const [receiptRetentionAvailable, setReceiptRetentionAvailable] = useState(false);
    const [keepReceiptPreference, setKeepReceipt] = useState(true);
    const keepReceipt = receiptRetentionAvailable && keepReceiptPreference;
    const [draftScan, setDraftScan] = useState<ReceiptScanSource>();
    const [confirmedScan, setConfirmedScan] = useState<ReceiptScanSource>();
    const receiptToken = confirmedScan?.keepPhoto ? confirmedScan.receiptToken : null;
    const receiptExpiresAt = confirmedScan?.receiptExpiresAt;
    const discardReceiptToken = useCallback(() => {
        setConfirmedScan(current => current && { ...current, keepPhoto: false, receiptToken: null, receiptExpiresAt: null });
        setKeepReceipt(false);
    }, []);
    const [ocrStatus, setOCRStatus] = useState<"idle" | "scanning" | "ready" | "error">("idle");
    const [ocrDraft, setOCRDraft] = useState<OCRDraft | null>(null);
    const [ocrUsage, setOCRUsage] = useState<OCRScanUsage | null>(null);
    const [ocrError, setOCRError] = useState<string | null>(null);
    const ocrAbortRef = useRef<AbortController | null>(null);

    const [groupList, setGroupList] = useState<GroupListItem[]>([]);
    const [expenseTypes, setExpenseTypes] = useState<ExpenseTypeItem[]>([]);
    const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
    const [currentUserId, setCurrentUserId] = useState("");
    const [groupMembersLoadStatus, setGroupMembersLoadStatus] =
        useState<GroupMembersLoadStatus>("idle");
    const [groupMembersReloadVersion, setGroupMembersReloadVersion] =
        useState(0);

    const amountDigits = groupMembersLoadStatus === "ready" ? currencyAmountDigits(enabledCurrencies, currency) : null;
    const hasAdjustments = hasReceiptAdjustments(receiptAdjustments);
    const { amountInput, usesAdjustmentBase, adjustmentsPending, paid: totalInput, subtotal: netSubtotal } =
        deriveCreateReceiptAmounts(receiptAmounts, amountDigits);
    const allocationCalculation = useMemo(
        () =>
            calculateExpenseAllocation(
                totalInput,
                amountDigits,
                allocation,
                currency, loyaltyRedemption !== undefined
            ),
        [allocation, amountDigits, currency, totalInput, loyaltyRedemption]
    );
    const totalUnits =
        amountDigits === null
            ? null
            : decimalToUnits(totalInput, amountDigits);
    const receiptDetailsActive = Boolean(
        hasAdjustments || merchant.trim() || subtotalInput.trim() || taxInput.trim() ||
        tipInput.trim() || items.length > 0
    );
    const receiptValidation = validateReceiptExpense({
        merchant, subtotal: netSubtotal, tax: taxInput, tip: tipInput,
        ...receiptAdjustments, total: printedReceiptTotal(totalInput, loyaltyRedemption, amountDigits), items,
    }, amountDigits);
    const dataOk =
        !groupArchived &&
        !adjustmentsPending &&
        totalUnits !== null &&
        (totalUnits > 0n || (totalUnits === 0n && loyaltyRedemption !== undefined)) &&
        description.length > 0 &&
        isDateOnly(occurredOn) &&
        allocationCalculation.valid &&
        receiptValidation.valid &&
        calculateCategoryBreakdown(categoryBreakdown, totalInput, amountDigits).valid &&
        groupMembersLoadStatus === "ready" &&
        Boolean(selectedGroupId && payer && (categoryBreakdown[0]?.expenseTypeId ?? selectedExpenseTypeId));

    const reloadGroupMembers = useCallback(() => {
        setGroupMembersReloadVersion((version) => version + 1);
    }, []);
    const markMainFormVisited = useCallback(() => {
        setMainFormVisited(true);
    }, []);

    const clearReceiptWorkflow = useCallback(() => {
        ocrAbortRef.current?.abort("cancelled");
        ocrAbortRef.current = null;
        setDraftScan(undefined);
        setOCRStatus("idle");
        setOCRDraft(null);
        setOCRUsage(null);
        setOCRError(null);
    }, []);

    const changeGroup = (value: string | null) => {
        if (selectedGroupId === value) return;
        const request = ++groupRequest.current;
        dispatchReceiptAmounts({ type: "group", request, amount: usesAdjustmentBase && !receiptValidation.valid ? "" : totalInput });
        setEnabledCurrencies([]);
        clearReceiptWorkflow();
        setMerchant("");
        setConfirmedScan(undefined);
        setGroupMembersLoadStatus(value ? "loading" : "idle");
        setSelectedGroupId(value);
    };

    const startReceiptOCR = useCallback(async (receipt: PreparedReceipt, note?: string) => {
        if (!userID || receiptOCREnabled !== true) {
            setOCRUsage(null);
            setOCRStatus("error");
            setOCRError("Receipt scanning is not available for this account.");
            return;
        }
        ocrAbortRef.current?.abort("replaced");
        const controller = new AbortController();
        ocrAbortRef.current = controller;
        setDraftScan(undefined);
        setOCRStatus("scanning");
        setOCRDraft(null);
        setOCRUsage(null);
        setOCRError(null);
        try {
            const result = await requestReceiptDraftWithRetention(receipt, userID, keepReceipt, controller.signal, expenseTypes, note);
            if (ocrAbortRef.current !== controller) return;
            setDraftScan({
                scan: result.scan,
                keepPhoto: keepReceipt,
                receiptToken: result.receiptToken,
                receiptExpiresAt: result.receiptExpiresAt,
            });
            setOCRDraft(result.draft);
            setOCRUsage(result.usage ?? null);
            setOCRStatus("ready");
        } catch (error) {
            if (ocrAbortRef.current !== controller) return;
            const receiptError = error instanceof ReceiptOCRError ? error : null;
            if (receiptError?.code === "receipt_ocr_not_granted") {
                setReceiptOCREnabled(false);
            }
            setOCRError(receiptError?.message ?? "The receipt could not be scanned. Continue with manual entry.");
            setOCRStatus("error");
        } finally {
            if (ocrAbortRef.current === controller) ocrAbortRef.current = null;
        }
    }, [receiptOCREnabled, userID, keepReceipt, expenseTypes]);

    const applyReviewedReceipt = useCallback((draft: ReviewedReceiptDraft) => {
        if (categoryBreakdown.length === 0 && draft.expenseTypeId && expenseTypes.some(({ id }) => id === draft.expenseTypeId)) {
            setSelectedExpenseTypeId(draft.expenseTypeId);
        }
        setConfirmedScan(draftScan);
        setMerchant(draft.merchant);
        setDescription((current) => current.trim() ? current : draft.merchant);
        setOccurredOn(draft.date);
        dispatchReceiptAmounts({ type: "ocr", receipt: draft, digits: amountDigits });
        clearReceiptWorkflow();
    }, [clearReceiptWorkflow, categoryBreakdown.length, expenseTypes, draftScan, amountDigits]);

    const handleCreateExpense = async (event: FormEvent) => {
        event.preventDefault();
        if (
            submissionInFlightRef.current ||
            !dataOk ||
            amountDigits === null ||
            totalUnits === null
        ) {
            return;
        }

        if (confirmedScan?.keepPhoto && !receiptToken) {
            setSubmissionError("Scan the photo again or choose Don't keep photo before saving.");
            return;
        }
        submissionInFlightRef.current = true;
        setSubmissionError(null);
        setIndicatorShow(true);
        try {
            const normalizedTotal = unitsToDecimal(totalUnits, amountDigits);
            const payload: ExpenseCreateData = {
                description,
                groupId: selectedGroupId ?? "",
                payByUserId: payer,
                expTypeId: categoryBreakdown[0]?.expenseTypeId ?? selectedExpenseTypeId,
                categoryBreakdown: categoryBreakdownPayload(categoryBreakdown, amountDigits),
                receiptScan: confirmedScan?.scan,
                total: normalizedTotal,
                ...receiptAdjustments,
                currency,
                allocation,
                occurredOn,
                providerName: merchant.trim(),
                ...(receiptToken ? { receipt: { keep: true, token: receiptToken } } : {}),
                ...(receiptDetailsActive ? {
                    subTotal: receiptValidation.subTotal,
                    taxFeeTip: receiptValidation.taxFeeTip,
                    items: receiptValidation.items,
                } : {}),
            };

            const fingerprint = JSON.stringify(payload);
            const isReplay = submissionIntentRef.current?.fingerprint === fingerprint;
            if (receiptToken && !isReplay && receiptExpiresAt && Date.parse(receiptExpiresAt) <= Date.now()) {
                setSubmissionError("The receipt save window expired. Scan the photo again or choose Don't keep photo.");
                return;
            }
            const submissionIntent = isReplay && submissionIntentRef.current
                ? submissionIntentRef.current
                : { key: crypto.randomUUID(), fingerprint };
            submissionIntentRef.current = submissionIntent;
            const response = await apiFetch("/create_expense", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Idempotency-Key": submissionIntent.key,
                },
                body: fingerprint,
            });
            if (!response.ok) {
                setSubmissionError(
                    await getExpenseSubmissionErrorMessage(response, "create")
                );
                return;
            }

            const result = await response.json().catch(() => null) as { expenseId?: string; receipt?: { status?: string } } | null;
            if (response.status === 202) {
                setSubmissionError("Expense saved. The receipt photo is still being secured. Tap Retry to finish it.");
                return;
            }
            submissionIntentRef.current = null;
            clearReceiptWorkflow();
            if (result?.receipt?.status === "failed") {
                toast.error("Expense saved, but the receipt photo could not be kept.");
            } else {
                toast.success("Your expense has been created!", { duration: 1000 });
            }
            if (selectedGroupId) {
                finish(`/group/${selectedGroupId}`);
            }
        } catch {
            setSubmissionError(getExpenseSubmissionFallback("create"));
        } finally {
            submissionInFlightRef.current = false;
            setIndicatorShow(false);
        }
    };

    useEffect(() => {
        const controller = new AbortController();
        const loadCapability = async () => {
            try {
                const response = await apiFetch("/account", { signal: controller.signal });
                if (!response.ok) throw new Error("account capability request failed");
                const account = (await response.json()) as Partial<AccountSettingsData>;
                setReceiptOCREnabled(account.capabilities?.receiptOcr === true);
                setReceiptRetentionAvailable(account.capabilities?.receiptRetention === true);
            } catch {
                if (!controller.signal.aborted) setReceiptOCREnabled(false);
            }
        };
        void loadCapability();
        return () => controller.abort();
    }, []);

    useEffect(() => () => {
        ocrAbortRef.current?.abort("unmounted");
    }, []);

    useEffect(() => {
        setGroupMembersLoadStatus(selectedGroupId ? "loading" : "idle");
        if (!selectedGroupId) {
            setGroupMembers([]);
            setCurrentUserId("");
            setPayer("");
            setAllocation(EMPTY_ALLOCATION);
            setEnabledCurrencies([]);
        }

        const abortController = new AbortController();
        let active = true;
        const request = groupRequest.current;
        const fetchOptions = async () => {
            try {
                const query = selectedGroupId
                    ? `?groupId=${encodeURIComponent(selectedGroupId)}`
                    : "";
                const response = await apiFetch(
                    `/expense_create_options${query}`,
                    { method: "GET", signal: abortController.signal }
                );
                if (!response.ok) {
                    throw new Error("expense options request failed");
                }
                const responseData: unknown = await response.json();
                if (
                    typeof responseData !== "object" ||
                    responseData === null ||
                    Array.isArray(responseData)
                ) {
                    throw new Error("invalid expense options response");
                }

                const options =
                    responseData as Partial<CreateExpenseOptionsData>;
                const groups = asArray<GroupListItem>(options.groups);
                const types = asArray<ExpenseTypeItem>(options.expenseTypes);
                const currencyOptions = asArray<CurrencyMetadata>(
                    options.currencies
                );
                const group = options.group;
                const groupCurrencySettings = group
                    ? group.currencySettings ?? legacyCurrencySettings(group.currency)
                    : null;
                const members = asArray<GroupMember>(group?.members);
                if (
                    selectedGroupId &&
                    (!group ||
                        members.length === 0 ||
                        !group.currentUserId ||
                        !members.some(
                            ({ userId }) => userId === group.currentUserId
                        ))
                ) {
                    throw new Error("group detail has no members");
                }
                if (
                    selectedGroupId &&
                    (!groupCurrencySettings?.settlementPreviewCurrency ||
                        currencyAmountDigits(
                            currencyOptions,
                            groupCurrencySettings.settlementPreviewCurrency
                        ) === null)
                ) {
                    throw new Error("group currency metadata is unavailable");
                }
                if (!active || groupRequest.current !== request) return;

                setGroupArchived(group?.isActive === false);
                setGroupList(groups);
                setExpenseTypes(types);
                const generalId = types.find(
                    ({ name }) => name === "General"
                )?.id;
                if (generalId) {
                    setSelectedExpenseTypeId(
                        (current) => current || generalId
                    );
                }
                if (!selectedGroupId || !group || !groupCurrencySettings) return;

                setGroupMembers(members);
                setCurrentUserId(group.currentUserId);
                setGroupMembersLoadStatus("ready");
                const enabledCodes = new Set(
                    groupCurrencySettings.currencies
                        .filter(({ enabledForNewExpenses }) => enabledForNewExpenses)
                        .map(({ currency: code }) => code)
                );
                const nextCurrencies = currencyOptions.filter(({ code }) => enabledCodes.has(code));
                setEnabledCurrencies(nextCurrencies);
                const defaultCurrency = enabledCodes.has(groupCurrencySettings.settlementPreviewCurrency)
                    ? groupCurrencySettings.settlementPreviewCurrency
                    : nextCurrencies[0]?.code ?? "";
                dispatchReceiptAmounts({
                    type: "groupReady", request, defaultCurrency,
                    enabledCurrencies: nextCurrencies.map(({ code }) => code),
                });
                setPayer(group.currentUserId);
                setAllocation({
                    mode: "equal",
                    participants: members.map(({ userId }) => ({ userId })),
                });
            } catch {
                if (active && groupRequest.current === request && selectedGroupId) {
                    setGroupMembersLoadStatus("error");
                }
            }
        };

        void fetchOptions();
        return () => {
            active = false;
            abortController.abort();
        };
    }, [groupMembersReloadVersion, selectedGroupId]);

    return (
        <CreateExpenseContext.Provider
            value={{
                groupId,
                selectedGroupId,
                setSelectedGroupId: changeGroup,
                selectedExpenseTypeId,
                setSelectedExpenseTypeId,
                categoryBreakdown,
                setCategoryBreakdown,
                ...receiptAdjustments,
                changeReceiptAdjustments: (value: ReceiptAdjustments) => dispatchReceiptAmounts({ type: "adjustments", value, digits: amountDigits }),
                adjustmentsPending,
                discountClassificationBlocked: receiptAmounts.discountClassificationBlocked,
                usesAdjustmentBase,
                amountInput,
                amountNeedsCurrencyConfirmation: receiptAmounts.requiresCurrencyReentry,
                setAmountInput: value => dispatchReceiptAmounts({ type: "amount", value }),
                total: totalInput,
                totalInput,
                description,
                setDescription,
                occurredOn,
                setOccurredOn,
                currency,
                currencies: enabledCurrencies,
                setCurrency: value => dispatchReceiptAmounts({ type: "currency", value }),
                amountDigits,
                payer,
                setPayer,
                allocation,
                setAllocation,
                allocationCalculation,
                mainFormVisited,
                markMainFormVisited,
                merchant,
                setMerchant,
                subtotalInput,
                setSubtotalInput: value => dispatchReceiptAmounts({ type: "subtotal", value }),
                taxInput,
                setTaxInput: value => dispatchReceiptAmounts({ type: "tax", value }),
                tipInput,
                setTipInput: value => dispatchReceiptAmounts({ type: "tip", value }),
                items,
                setItems: value => dispatchReceiptAmounts({ type: "items", value }),
                receiptDetailsActive,
                receiptOCREnabled,
                receiptRetentionAvailable,
                keepReceipt,
                setKeepReceipt,
                receiptToken,
                discardReceiptToken,
                ocrStatus,
                ocrDraft,
                verifiedScanNote: draftScan?.scan.note,
                ocrUsage,
                ocrError,
                startReceiptOCR,
                applyReviewedReceipt,
                clearReceiptWorkflow,
                indicatorShow,
                submissionError,
                receiptValidationMessage: receiptValidation.message,
                dataOk,
                groupList,
                expenseTypes,
                groupMembers,
                currentUserId,
                groupMembersLoadStatus,
                reloadGroupMembers,
                handleCreateExpense,
            }}
        >
            {groupArchived && selectedGroupId ? <ArchivedGroupMessage groupId={selectedGroupId} /> : children}
        </CreateExpenseContext.Provider>
    );
};
