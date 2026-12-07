import {
    createContext,
    useContext,
    FormEvent,
    Dispatch,
    SetStateAction,
} from "react";
import { ExpenseAllocation } from "../types/allocation";
import { AllocationCalculation } from "../lib/expenseAllocation";
import {
    GroupListItem,
    GroupMember,
    GroupMembersLoadStatus,
} from "../types/group";
import { ExpenseCategoryAmount, ExpenseTypeItem } from "../types/expense";
import { CurrencyMetadata } from "../lib/money";
import type { PreparedReceipt } from "../lib/receiptEditor";
import type { ConfirmedExpenseItem, OCRDraft, OCRScanUsage, ReviewedReceiptDraft, ReceiptAdjustments } from "../types/ocr";

export type OCRWorkflowStatus = "idle" | "scanning" | "ready" | "error";

export interface CreateExpenseContextType extends ReceiptAdjustments {
    changeReceiptAdjustments: (changes: ReceiptAdjustments) => void;
    adjustmentsPending: boolean;
    discountClassificationBlocked: boolean;
    usesAdjustmentBase: boolean;
    amountInput: string;
    amountNeedsCurrencyConfirmation: boolean;
    setAmountInput: (value: string) => void;
    groupId: string | null;
    selectedGroupId: string | null;
    setSelectedGroupId: (value: string | null) => void;
    selectedExpenseTypeId: string;
    setSelectedExpenseTypeId: Dispatch<SetStateAction<string>>;
    categoryBreakdown: ExpenseCategoryAmount[];
    setCategoryBreakdown: Dispatch<SetStateAction<ExpenseCategoryAmount[]>>;
    total: string;
    totalInput: string;
    description: string;
    setDescription: Dispatch<SetStateAction<string>>;
    occurredOn: string;
    setOccurredOn: Dispatch<SetStateAction<string>>;
    currency: string;
    currencies: CurrencyMetadata[];
    setCurrency: (value: string) => void;
    amountDigits: number | null;
    payer: string;
    setPayer: Dispatch<SetStateAction<string>>;
    allocation: ExpenseAllocation;
    setAllocation: Dispatch<SetStateAction<ExpenseAllocation>>;
    allocationCalculation: AllocationCalculation;
    mainFormVisited: boolean;
    markMainFormVisited: () => void;
    merchant: string;
    setMerchant: Dispatch<SetStateAction<string>>;
    subtotalInput: string;
    setSubtotalInput: (value: string) => void;
    taxInput: string;
    setTaxInput: (value: string) => void;
    tipInput: string;
    setTipInput: (value: string) => void;
    items: ConfirmedExpenseItem[];
    setItems: (value: ConfirmedExpenseItem[]) => void;
    receiptDetailsActive: boolean;

    receiptOCREnabled: boolean | null;
    receiptRetentionAvailable: boolean;
    keepReceipt: boolean;
    setKeepReceipt: Dispatch<SetStateAction<boolean>>;
    receiptToken: string | null;
    discardReceiptToken: () => void;
    ocrStatus: OCRWorkflowStatus;
    ocrDraft: OCRDraft | null;
    verifiedScanNote?: string;
    ocrUsage: OCRScanUsage | null;
    ocrError: string | null;
    startReceiptOCR: (receipt: PreparedReceipt, note?: string) => Promise<void>;
    applyReviewedReceipt: (draft: ReviewedReceiptDraft) => void;
    clearReceiptWorkflow: () => void;

    indicatorShow: boolean;
    submissionError: string | null;
    receiptValidationMessage: string | null;
    dataOk: boolean;

    groupList: GroupListItem[];
    expenseTypes: ExpenseTypeItem[];
    groupMembers: GroupMember[];
    currentUserId: string;
    groupMembersLoadStatus: GroupMembersLoadStatus;
    reloadGroupMembers: () => void;

    handleCreateExpense: (e: FormEvent) => Promise<void>;
}

export const CreateExpenseContext = createContext<
    CreateExpenseContextType | undefined
>(undefined);

export const useCreateExpense = () => {
    const context = useContext(CreateExpenseContext);
    if (!context) {
        throw new Error(
            "useCreateExpense must be used within a CreateExpenseProvider"
        );
    }
    return context;
};
