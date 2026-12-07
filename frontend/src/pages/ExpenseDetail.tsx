import { hasReceiptAdjustments } from "@/lib/receiptDraft";
import { ReceiptAmountRows } from "@/components/receipt/ReceiptAdjustments";
import { useId, useState, type ReactNode } from "react";
import { ExpenseSectionToggle } from "@/components/expense/ExpenseSectionToggle";
import ReceiptViewer from "@/components/receipt/ReceiptViewer";
import { Link } from "react-router-dom";

import Icon from "@mdi/react";
import { mdiDeleteOutline, mdiOpenInNew, mdiPencilOutline } from "@mdi/js";

import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";

import DesktopBackLink from "../components/DesktopBackLink";
import ArchivedStatus from "../components/group/ArchivedStatus";
import { useNavigationReady, useReturnNavigation } from "../hooks/navigation";
import MobilePageHeader from "../components/MobilePageHeader";
import { ExpenseDetailProvider } from "../contexts/ExpenseDetailContext";
import { useExpenseDetail } from "../hooks/ExpenseDetailContextHooks";
import { useCurrencies } from "../hooks/useCurrencies";
import { getExpenseTypePresentation } from "../lib/expenseCategoryPresentation";
import { currencyAmountDigits, formatMoney } from "../lib/money";
import type { ExpenseDetailData } from "../types/expense";
import type { ItemData } from "../types/item";

function displayMemberName(
    userId: string,
    username: string,
    currentUserId: string
) {
    return userId === currentUserId ? "You" : username;
}

function formatExpenseMoney(
    value: string | null | undefined,
    currency: string,
    amountDigits: number | null
) {
    if (!value) return null;
    return amountDigits === null
        ? `${value} ${currency}`
        : formatMoney(value, amountDigits, currency);
}

function orderedItems(items: ItemData[]) {
    return items
        .map((item, originalIndex) => ({ item, originalIndex }))
        .sort(
            (left, right) =>
                (left.item.position ?? left.originalIndex) -
                (right.item.position ?? right.originalIndex)
        )
        .map(({ item }) => item);
}

function itemSupportingDetails(
    item: ItemData,
    currency: string,
    amountDigits: number | null
) {
    const quantityAndUnit = [item.quantity, item.unit]
        .filter((value): value is string => Boolean(value))
        .join(" ");
    const unitPrice = formatExpenseMoney(
        item.unitPrice,
        currency,
        amountDigits
    );

    return [
        quantityAndUnit || null,
        unitPrice ? `${unitPrice} each` : null,
    ].filter((value): value is string => Boolean(value));
}

const ExpenseDetailContent = () => {
    const {
        expenseDetail,
        formattedDate,
        expenseId,
        loading,
        errorMessage,
    } = useExpenseDetail();
    const { currencies } = useCurrencies();
    useNavigationReady(!loading);
    const back = useReturnNavigation(expenseDetail?.groupId ? `/group/${expenseDetail.groupId}` : "/");

    if (!expenseId) {
        return <ExpensePageMessage title="Expense ID not found" />;
    }

    if (loading) {
        return <ExpensePageMessage title="Loading expense" loading />;
    }

    if (errorMessage || !expenseDetail) {
        return (
            <ExpensePageMessage
                title="Unable to load expense"
                message={errorMessage ?? "This expense is unavailable."}
            />
        );
    }

    const categoryPresentation = getExpenseTypePresentation(
        expenseDetail.expenseCategory,
        expenseDetail.expenseType
    );
    const amountDigits = currencyAmountDigits(
        currencies,
        expenseDetail.currency
    );
    const title = expenseDetail.description || expenseDetail.expenseType;
    const editRoute = `/expense/${expenseId}/edit`;

    return (
        <main className="page-shell compact-mobile-page expense-detail-page">
            <div className="page-container max-w-5xl">
                <MobilePageHeader
                    title={title}
                    backTo={`/group/${expenseDetail.groupId}`}
                    backLabel="Back to group"
                    titleIcon={
                        <span
                            aria-hidden="true"
                            className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${categoryPresentation.iconClassName}`}
                        >
                            <Icon path={categoryPresentation.icon} size={0.8} />
                        </span>
                    }
                    action={
                        expenseDetail.groupIsActive === false ? null :
                        <Button asChild size="icon" className="size-12">
                            <Link to={editRoute} aria-label="Edit expense">
                                <Icon
                                    path={mdiPencilOutline}
                                    size={0.9}
                                    aria-hidden="true"
                                />
                            </Link>
                        </Button>
                    }
                />

                <DesktopBackLink
                    to={`/group/${expenseDetail.groupId}`}
                    label="Back to group"
                />
                {back.to !== `/group/${expenseDetail.groupId}` ? (
                    <Link className="ui-button ui-button-ghost self-start" to={`/group/${expenseDetail.groupId}`}>View group</Link>
                ) : null}

                <header className="page-header desktop-page-header">
                    <div className="page-header__copy min-w-0">
                        <div className="page-eyebrow">Expense</div>
                        <div className="mt-2 flex min-w-0 items-center gap-4">
                            <span
                                aria-hidden="true"
                                data-testid="expense-category-icon"
                                className={`flex size-14 shrink-0 items-center justify-center rounded-2xl ${categoryPresentation.iconClassName}`}
                            >
                                <Icon
                                    path={categoryPresentation.icon}
                                    size={1.45}
                                />
                            </span>
                            <h1 className="page-title min-w-0">{title}</h1>
                        </div>
                        <p className="page-copy">
                            Review the payment, split, and saved receipt details.
                        </p>
                    </div>
                    {expenseDetail.groupIsActive !== false ? <div className="page-actions w-full sm:w-auto">
                        <Button
                            asChild
                            size="lg"
                            className="min-h-11 w-full sm:w-auto"
                        >
                            <Link to={editRoute}>Edit expense</Link>
                        </Button>
                    </div> : null}
                </header>

                {expenseDetail.groupIsActive === false ? (
                    <div className="mb-4 rounded-xl border border-border bg-muted px-4 py-3 shadow-sm">
                        <ArchivedStatus label="Archived group · Read-only" />
                    </div>
                ) : null}

                <div className="flex flex-col gap-4 md:gap-6">
                    <ExpenseSummary
                        expenseDetail={expenseDetail}
                        formattedDate={formattedDate}
                        amountDigits={amountDigits}
                    />

                    <div className="flex min-w-0 flex-col gap-4 md:gap-6 lg:max-w-3xl">
                        <PaymentDetails
                            expenseDetail={expenseDetail}
                            amountDigits={amountDigits}
                        />
                        {expenseDetail.items.length > 0 ? <ReceiptDetails key={expenseId}
                            expenseDetail={expenseDetail}
                            amountDigits={amountDigits}
                        /> : null}
                        {expenseDetail.invoiceUrl ? (
                            <ReceiptImage key={expenseId}
                                invoiceUrl={expenseDetail.invoiceUrl}
                            />
                        ) : null}
                        {expenseDetail.receipt?.status === "finalized" ? <ReceiptPhotoSection key={expenseId} expenseId={expenseId} /> : null}
                        {expenseDetail.receiptScan ? <SavedReceiptScan scan={expenseDetail.receiptScan} /> : null}
                    </div>

                    {expenseDetail.groupIsActive === false ? null : <DangerZone />}
                </div>
            </div>
        </main>
    );
};

function ExpensePageMessage({
    title,
    message,
    loading = false,
}: {
    title: string;
    message?: string;
    loading?: boolean;
}) {
    return (
        <main className="page-shell">
            <div className="page-container max-w-4xl">
                <Card
                    className="panel-card min-h-56 items-center justify-center rounded-[2rem] text-center"
                    role={loading ? "status" : "alert"}
                    aria-busy={loading || undefined}
                >
                    <CardHeader className="items-center">
                        {loading ? (
                            <Spinner
                                className="size-8"
                                role="presentation"
                                aria-hidden="true"
                            />
                        ) : null}
                        <CardTitle>
                            <h1>{title}</h1>
                        </CardTitle>
                        {message ? (
                            <CardDescription>{message}</CardDescription>
                        ) : null}
                    </CardHeader>
                    {!loading ? (
                        <CardContent>
                            <Button asChild variant="outline" size="lg">
                                <Link to="/">Back to groups</Link>
                            </Button>
                        </CardContent>
                    ) : null}
                </Card>
            </div>
        </main>
    );
}

export default function ExpenseDetail() {
    return (
        <ExpenseDetailProvider>
            <ExpenseDetailContent />
        </ExpenseDetailProvider>
    );
}

function ExpenseSummary({
    expenseDetail,
    formattedDate,
    amountDigits,
}: {
    expenseDetail: ExpenseDetailData;
    formattedDate: string;
    amountDigits: number | null;
}) {
    const categoryLabel = [
        expenseDetail.expenseCategory,
        expenseDetail.expenseType,
    ]
        .filter(
            (value, index, values) =>
                Boolean(value) && values.indexOf(value) === index
        )
        .join(" · ");

    return (
        <section aria-labelledby="expense-summary-title">
            <Card className="panel-card gap-5 rounded-[2rem] py-5 sm:py-6 md:py-8">
                <CardHeader className="gap-2 px-5 sm:px-6 md:px-8">
                    <div className="section-label">Expense summary</div>
                    <CardTitle>
                        <h2 id="expense-summary-title">{hasReceiptAdjustments(expenseDetail) ? "Out of pocket" : "Total"}</h2>
                    </CardTitle>
                    <CardDescription>
                        The recorded amount for this expense.
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5 px-5 sm:px-6 md:px-8">
                    <div className="text-4xl font-bold tracking-[-0.04em] text-primary tabular-nums sm:text-5xl">
                        {formatExpenseMoney(
                            expenseDetail.total,
                            expenseDetail.currency,
                            amountDigits
                        )}
                    </div>

                    {hasReceiptAdjustments(expenseDetail) ? (
                        <div className="max-w-lg border-t border-border pt-4">
                            <ReceiptAmountRows adjustments={expenseDetail} total={expenseDetail.total} subtotal={expenseDetail.subTotal}
                                tax={expenseDetail.taxFeeTip} currency={expenseDetail.currency} digits={amountDigits} />
                        </div>
                    ) : null}
                    <dl className="grid gap-3 sm:grid-cols-3">
                        <SummaryDetail
                            label="Expense date"
                            value={formattedDate}
                        />
                        <SummaryDetail
                            label="Added by"
                            value={expenseDetail.createdByUsername}
                        />
                        <div className="metric-card flex min-w-0 flex-col gap-2 rounded-2xl p-4">
                            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                Category
                            </dt>
                            <dd>
                                <Badge
                                    variant="secondary"
                                    className="h-auto max-w-full whitespace-normal py-1 text-left leading-4"
                                >
                                    {(expenseDetail.categoryBreakdown?.length ?? 0) > 1 ? `${expenseDetail.categoryBreakdown!.length} categories` : categoryLabel}
                                </Badge>
                            </dd>
                        </div>
                    </dl>
                    {(expenseDetail.categoryBreakdown?.length ?? 0) > 1 ? (
                        <section aria-label="Category amounts" className="flex flex-col gap-3">
                            <h3 className="font-semibold">Category amounts</h3>
                            <p className="text-sm text-muted-foreground">Parts of the total, including tax and fees. This is one expense.</p>
                            <dl className="flex flex-col gap-3">
                                {expenseDetail.categoryBreakdown!.map(row => (
                                    <div key={row.expenseTypeId} className="flex flex-wrap justify-between gap-2 border-b border-border pb-3">
                                        <dt className="min-w-0 break-words"><span className="block font-medium">{row.expenseType}</span><span className="block text-sm text-muted-foreground">{row.category}</span>{row.note ? <span className="block whitespace-pre-wrap break-words text-sm">{row.note}</span> : null}</dt>
                                        <dd className="font-semibold tabular-nums">{formatExpenseMoney(row.amount, expenseDetail.currency, amountDigits)}</dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ) : null}
                </CardContent>
            </Card>
        </section>
    );
}

function SummaryDetail({ label, value }: { label: string; value: string }) {
    return (
        <div className="metric-card flex min-w-0 flex-col gap-2 rounded-2xl p-4">
            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {label}
            </dt>
            <dd className="truncate font-semibold text-foreground">{value}</dd>
        </div>
    );
}

function PaymentDetails({
    expenseDetail,
    amountDigits,
}: {
    expenseDetail: ExpenseDetailData;
    amountDigits: number | null;
}) {
    const payers = Array.from(
        new Map(
            expenseDetail.ledgers.map((ledger) => [
                ledger.lenderUserId,
                displayMemberName(
                    ledger.lenderUserId,
                    ledger.lenderUsername,
                    expenseDetail.currentUser
                ),
            ])
        ).values()
    );

    return (
        <section aria-labelledby="payment-details-title">
            <Card className="panel-card rounded-[2rem]">
                <CardHeader>
                    <div className="section-label">Payment &amp; split</div>
                    <CardTitle>
                        <h2 id="payment-details-title">
                            {payers.length > 0
                                ? `Paid by ${payers.join(" and ")}`
                                : "Split details"}
                        </h2>
                    </CardTitle>
                    <CardDescription>
                        {payers.length > 0
                            ? "The recorded amount each participant owes."
                            : "No payment relationships were saved for this expense."}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {expenseDetail.ledgers.length > 0 ? (
                        <ul className="flex flex-col gap-2">
                            {expenseDetail.ledgers.map((ledger) => {
                                const borrower = displayMemberName(
                                    ledger.borrowerUserId,
                                    ledger.borrowerUsername,
                                    expenseDetail.currentUser
                                );
                                const lender = displayMemberName(
                                    ledger.lenderUserId,
                                    ledger.lenderUsername,
                                    expenseDetail.currentUser
                                );
                                const relationship =
                                    borrower === "You"
                                        ? `You owe ${lender}`
                                        : lender === "You"
                                          ? `${borrower} owes you`
                                          : `${borrower} owes ${lender}`;

                                return (
                                    <li
                                        className="metric-card flex min-h-14 items-center justify-between gap-3 rounded-2xl px-4 py-3"
                                        key={ledger.id}
                                    >
                                        <span className="min-w-0 font-medium">
                                            {relationship}
                                        </span>
                                        <span className="shrink-0 font-semibold tabular-nums">
                                            {formatExpenseMoney(
                                                ledger.share,
                                                expenseDetail.currency,
                                                amountDigits
                                            )}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <div className="metric-card rounded-2xl p-4 text-sm text-muted-foreground">
                            No split details are available.
                        </div>
                    )}
                </CardContent>
            </Card>
        </section>
    );
}

function ExpenseDetailSection({ title, summary, summaryOnlyWhenCollapsed = false, children }: {
    title: string;
    summary: ReactNode;
    summaryOnlyWhenCollapsed?: boolean;
    children: ReactNode;
}) {
    const [expanded, setExpanded] = useState(false);
    const panelId = useId();
    const titleId = useId();

    return (
        <section aria-labelledby={titleId}>
            <Card className="panel-card rounded-[2rem]">
                <CardHeader>
                    <CardTitle>
                        <h2 id={titleId} aria-label={title}>
                            <ExpenseSectionToggle
                                expanded={expanded}
                                controls={panelId}
                                onToggle={() => setExpanded(open => !open)}
                                summary={expanded && summaryOnlyWhenCollapsed ? undefined : summary}
                            >
                                {title}
                            </ExpenseSectionToggle>
                        </h2>
                    </CardTitle>
                </CardHeader>
                <div id={panelId} hidden={!expanded}>
                    {expanded ? (
                        <CardContent className="flex flex-col gap-5">
                            <Separator />
                            {children}
                        </CardContent>
                    ) : null}
                </div>
            </Card>
        </section>
    );
}

function SavedReceiptScan({ scan }: { scan: NonNullable<ExpenseDetailData["receiptScan"]> }) {
    const { note, estimatedCostUsd } = scan;
    const estimate = estimatedCostUsd == null ? "Estimate unavailable" : `US$${estimatedCostUsd}`;

    return (
        <ExpenseDetailSection
            title="Receipt scan"
            summary={note ? "Scan note and estimated cost" : "Estimated scan cost"}
            summaryOnlyWhenCollapsed
        >
            <dl className="flex min-w-0 flex-col gap-4 text-sm">
                {note ? (
                    <div className="grid gap-1.5">
                        <dt className="font-medium text-muted-foreground">Scan note</dt>
                        <dd className="whitespace-pre-wrap wrap-anywhere leading-relaxed">{note}</dd>
                    </div>
                ) : null}
                <div className="grid gap-1.5">
                    <dt className="font-medium text-muted-foreground">Estimated scan cost (USD)</dt>
                    <dd className="font-semibold tabular-nums">{estimate}</dd>
                </div>
            </dl>
        </ExpenseDetailSection>
    );
}

function ReceiptDetails({
    expenseDetail,
    amountDigits,
}: {
    expenseDetail: ExpenseDetailData;
    amountDigits: number | null;
}) {
    const items = orderedItems(expenseDetail.items);
    const subtotal = formatExpenseMoney(
        expenseDetail.subTotal,
        expenseDetail.currency,
        amountDigits
    );
    const taxFeeTip = formatExpenseMoney(
        expenseDetail.taxFeeTip,
        expenseDetail.currency,
        amountDigits
    );
    const hasTaxFeeTip = Number(expenseDetail.taxFeeTip) !== 0;
    const subtotalLabel = expenseDetail.receiptDiscountStage === "subtotal" ? "Subtotal after discount" : "Subtotal";

    return (
        <ExpenseDetailSection
            title="Items"
            summary={`${items.length} ${items.length === 1 ? "item" : "items"}${subtotal ? ` · ${subtotalLabel} ${subtotal}` : ""}`}
        >
            {items.length > 0 ? (
                <ol className="expense-detail-items flex flex-col">
                    {items.map((item) => {
                        const supportingDetails =
                            itemSupportingDetails(
                                item,
                                expenseDetail.currency,
                                amountDigits
                            );
                        const itemTotal = formatExpenseMoney(
                            item.lineTotal || item.itemSubTotal,
                            expenseDetail.currency,
                            amountDigits
                        );

                        return (
                            <li
                                className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                                key={item.itemId}
                            >
                                <span className="min-w-0">
                                    <span className="block break-words font-medium">
                                        {item.description ||
                                            item.itemName}
                                    </span>
                                    {supportingDetails.length > 0 ? (
                                        <span className="mt-1 block text-sm text-muted-foreground">
                                            {supportingDetails.join(
                                                " · "
                                            )}
                                        </span>
                                    ) : null}
                                </span>
                                {itemTotal ? (
                                    <span className="shrink-0 font-semibold tabular-nums">
                                        {itemTotal}
                                    </span>
                                ) : null}
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <div className="metric-card rounded-2xl p-4 text-sm text-muted-foreground">
                    No itemized receipt details were saved.
                </div>
            )}
            {!hasReceiptAdjustments(expenseDetail) ? (
                <>
                    <Separator />
                    <dl className="flex flex-col gap-3">
                        {subtotal ? <MoneyRow label="Subtotal" value={subtotal} /> : null}
                        {hasTaxFeeTip && taxFeeTip ? <MoneyRow label="Tax, fees & tip" value={taxFeeTip} /> : null}
                        <MoneyRow
                            label="Total"
                            value={formatExpenseMoney(expenseDetail.total, expenseDetail.currency, amountDigits) ?? expenseDetail.total}
                            emphasized
                        />
                    </dl>
                </>
            ) : null}
        </ExpenseDetailSection>
    );
}

function MoneyRow({
    label,
    value,
    emphasized = false,
}: {
    label: string;
    value: string;
    emphasized?: boolean;
}) {
    return (
        <div className="flex items-baseline justify-between gap-3">
            <dt
                className={
                    emphasized
                        ? "font-semibold text-foreground"
                        : "text-sm text-muted-foreground"
                }
            >
                {label}
            </dt>
            <dd
                className={
                    emphasized
                        ? "font-bold text-foreground tabular-nums"
                        : "font-semibold text-foreground tabular-nums"
                }
            >
                {value}
            </dd>
        </div>
    );
}

function ReceiptImage({ invoiceUrl }: { invoiceUrl: string }) {
    return (
        <ExpenseDetailSection title="Receipt image" summary="Saved link · Opens in a new tab">
            <Button
                asChild
                variant="outline"
                size="lg"
                className="min-h-11 w-full"
            >
                <a
                    href={invoiceUrl}
                    target="_blank"
                    rel="noreferrer"
                >
                    <Icon
                        path={mdiOpenInNew}
                        size={0.8}
                        data-icon="inline-start"
                        aria-hidden="true"
                    />
                    View receipt image
                </a>
            </Button>
        </ExpenseDetailSection>
    );
}

function ReceiptPhotoSection({ expenseId }: { expenseId: string }) {
    return (
        <ExpenseDetailSection title="Receipt photo" summary="Photo saved · Open to view">
            <ReceiptViewer expenseId={expenseId} />
        </ExpenseDetailSection>
    );
}

function DangerZone() {
    const { handleDeleteExpense } = useExpenseDetail();
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const deleteExpense = async () => {
        setDeleting(true);
        try {
            await handleDeleteExpense();
        } finally {
            setDeleting(false);
        }
    };

    return (
        <section
            aria-labelledby="danger-zone-title"
            className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between"
        >
            <div>
                <h2 id="danger-zone-title" className="text-sm font-medium">
                    Remove expense
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                    Removing this expense updates the group&apos;s active balances.
                </p>
            </div>
            <Button
                variant="outline"
                size="lg"
                className="min-h-11 w-full text-destructive hover:text-destructive sm:w-auto"
                onClick={() => setDeleteOpen(true)}
            >
                <Icon
                    path={mdiDeleteOutline}
                    size={0.85}
                    data-icon="inline-start"
                    aria-hidden="true"
                />
                Delete expense
            </Button>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent aria-busy={deleting}>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this expense?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This removes the expense from the group&apos;s active
                            expense list and recalculates its balances. The
                            retained record is not permanently purged.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            variant="destructive"
                            disabled={deleting}
                            onClick={() => void deleteExpense()}
                        >
                            {deleting ? (
                                <Spinner
                                    role="presentation"
                                    aria-hidden="true"
                                    data-icon="inline-start"
                                />
                            ) : null}
                            {deleting
                                ? "Deleting expense"
                                : "Delete expense"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
