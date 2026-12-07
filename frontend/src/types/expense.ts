import type { ReceiptAdjustments } from "./ocr";
import { ItemCreateData, ItemData } from "./item";
import { LedgerData } from "./ledger";
import { GroupInfo, GroupListItem } from "./group";
import { CurrencyMetadata } from "../lib/money";
import { ExpenseAllocation } from "./allocation";

export interface ExpenseCategoryAmount {
    expenseTypeId: string;
    amount: string;
    note?: string;
    expenseType?: string;
    category?: string;
}

export interface ExpenseData {
    categoryBreakdown?: ExpenseCategoryAmount[];
    expenseId: string;
    description: string;
    total: string;
    expenseTime: string;
    occurredOn: string;
    currentUser: string;
    currency: string;
    isSettled: boolean;
    payerUserIds: string[];
    payerUsernames: string[];
    expenseTypeId: string;
    expenseType: string;
    expenseCategory: string;
}

export interface ExpenseDetailData extends ReceiptAdjustments {
    receiptScan?: { note?: string; estimatedCostUsd?: string };
    providerName?: string;
    categoryBreakdown?: ExpenseCategoryAmount[];
	groupIsActive?: boolean;
    expenseId: string;
    description: string;
    createdByUserID: string;
    createdByUsername: string;
    expenseTypeId: string;
    expenseType: string;
    expenseCategory: string;
    subTotal: string;
    taxFeeTip: string;
    total: string;
    currency: string;
    expenseTime: string;
    occurredOn: string;
    invoiceUrl: string;
    currentUser: string;
    groupId: string;
    allocation: ExpenseAllocation;
    items: ItemData[];
    ledgers: LedgerData[];
    receipt?: { status: string; contentType: string; byteSize: number; width: number; height: number };
}

export interface ExpenseTypeItem {
    id: string;
    category: string;
    name: string;
}

export interface ConfirmedReceiptScan {
    requestId: string;
    note: string;
    proof: string;
}

export interface ExpenseCreateData extends ReceiptAdjustments {
    receiptScan?: ConfirmedReceiptScan;
    categoryBreakdown?: ExpenseCategoryAmount[];
    description: string;
    groupId: string;
    payByUserId: string;
    expTypeId: string;
    total: string;
    currency: string;
    allocation: ExpenseAllocation;
    occurredOn: string;

    createByUserId?: string;

    providerName?: string;
    subTotal?: string;
    taxFeeTip?: string;
    invoiceUrl?: string;
    items?: ItemCreateData[];
    receipt?: { keep: boolean; token: string };
}

export type ExpenseUpdateData = Omit<ExpenseCreateData, "createByUserId" | "receipt" | "receiptScan"> & {
    clearReceiptDiscount?: boolean;
    clearLoyaltyRedemption?: boolean;
};

export interface CreateExpenseOptionsData {
    groups: GroupListItem[];
    expenseTypes: ExpenseTypeItem[];
    currencies: CurrencyMetadata[];
    group: GroupInfo | null;
}

export interface EditExpenseOptionsData {
    expense: ExpenseDetailData;
    groups: GroupListItem[];
    expenseTypes: ExpenseTypeItem[];
    currencies: CurrencyMetadata[];
    group: GroupInfo;
}
