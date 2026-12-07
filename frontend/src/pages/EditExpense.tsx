import { useEffect } from "react";
import { Route, Routes, useParams } from "react-router-dom";

import { EditExpenseProvider } from "../contexts/EditExpenseContext";
import { useEditExpense } from "../hooks/EditExpenseContextHooks";
import AmountCalculator from "../components/expense/AmountCalculator";
import { useFormFocusVisibility } from "../hooks/useFormFocusVisibility";
import { ExpenseCategoryEditor } from "../components/expense/ExpenseCategoryEditor";
import MobilePageHeader from "../components/MobilePageHeader";
import { ExpenseDateInput } from "../components/expense/ExpenseDateInput";
import { moneyInputPlaceholder, moneyInputStep } from "../lib/money";
import SplitExpensePage from "../components/expense/SplitExpensePage";
import ExpenseSimpleSplitControl from "../components/expense/ExpenseSimpleSplitControl";
import ExpenseSubmissionFeedback from "../components/expense/ExpenseSubmissionFeedback";
import ExpenseSubmitButton from "../components/expense/ExpenseSubmitButton";
import DesktopBackLink from "../components/DesktopBackLink";
import { CurrencyPicker } from "../components/group/CurrencyPicker";
import { usePWAUpdateBlocker } from "../hooks/usePWAUpdateBlocker";
import { ConfirmedReceiptDetails } from "../components/expense/ConfirmedReceiptDetails";
import { hasReceiptAdjustments } from "../lib/receiptDraft";
import { ExpenseReceiptAdjustments } from "../components/receipt/ReceiptAdjustments";
import ExpenseReceiptAttachment from "../components/receipt/ExpenseReceiptAttachment";

const EditExpenseContent = () => {
    usePWAUpdateBlocker(true);
    const pageRef = useFormFocusVisibility();
    const {
        formData,
        receipt,
        amountDigits,
        currencies,
        setFormData,
        pendingReceiptAdjustments,
        setPendingReceiptAdjustments,
        receiptAdjustmentPreview,
        applyReceiptAdjustments,
        groupList,
        expenseTypes,
        groupMembers,
        currentUserId,
        groupMembersLoadStatus,
        reloadGroupMembers,
        indicatorShow,
        submissionError,
        receiptValidationMessage,
        dataOk,
        hasChanges,
        allocationCalculation,
        handleUpdateExpense,
        handleFormDataChange,
        markMainFormVisited,
    } = useEditExpense();
    const editingAdjustments = pendingReceiptAdjustments !== null;

    const { id: expenseId = "" } = useParams();
    useEffect(() => {
        markMainFormVisited();
    }, [markMainFormVisited]);
    return (
        <div ref={pageRef} className="page-shell expense-form-page">
            <div className="page-container max-w-5xl">
                <MobilePageHeader
                    title="Edit expense"
                    backTo={`/expense/${expenseId}`}
                    backLabel="Back to expense"
                    action={
                        <ExpenseSubmitButton
                            form="edit-expense-form"
                            className="ui-button ui-button-primary min-h-12 min-w-12 px-3"
                            disabled={editingAdjustments || !dataOk || !hasChanges}
                            iconOnly
                            idleLabel="Save changes"
                            saving={indicatorShow}
                            savingLabel="Saving changes"
                        />
                    }
                />
                <DesktopBackLink to={`/expense/${expenseId}`} label="Back to expense" />
                <div className="page-header desktop-page-header expense-form-header">
                    <div className="page-header__copy expense-form-header__copy">
                        <div className="page-eyebrow">Expense</div>
                        <h1 className="page-title">Edit expense</h1>
                        <p className="page-copy">
                            Update details and adjust how this expense is split.
                        </p>
                    </div>
                </div>

                <form
                    id="edit-expense-form"
                    className="panel-card expense-form-panel rounded-[2rem] p-4 sm:p-6 md:p-8"
                    onSubmit={handleUpdateExpense}
                    aria-busy={indicatorShow}
                >
                        <ExpenseSubmissionFeedback
                            error={submissionError}
                            errorTitle="We couldn't save your changes"
                            idPrefix="edit-expense"
                            retryDisabled={editingAdjustments || !dataOk || !hasChanges}
                            saving={indicatorShow}
                            savingLabel="Saving changes"
                        />
                        <div className="grid grid-cols-2 gap-3 md:gap-5">
                            <div data-form-field className="col-span-2">
                                <label className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    Group
                                </label>
                                <output className="ui-input-shell mt-2 flex min-h-12 items-center bg-muted/40 px-4 text-foreground/70">
                                    {groupList.find(({ id }) => id === formData.groupId)?.groupName ?? "Loading group…"}
                                </output>
                            </div>

                            <div data-form-field className="col-span-2">
                                <label
                                    htmlFor="occurredOn"
                                    className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60"
                                >
                                    Expense date
                                </label>
                                <ExpenseDateInput
                                    id="occurredOn"
                                    name="occurredOn"
                                    className="mt-2"
                                    value={formData.occurredOn}
                                    onChange={handleFormDataChange}
                                    required
                                />
                            </div>

                            <div data-form-field className="col-span-2">
                                <label htmlFor="expense-description" className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    Description
                                </label>
                                <label className="expense-form-input-shell mt-2 flex w-full items-center rounded-2xl border border-border bg-background px-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition hover:border-primary/60 focus-within:border-primary focus-within:outline-none focus-within:ring-2 focus-within:ring-primary">
                                    <input
                                        type="text"
                                        id="expense-description"
                                        name="description"
                                        className="min-w-0 grow border-0 bg-transparent outline-none"
                                        placeholder="Description"
                                        value={formData.description}
                                        onChange={handleFormDataChange}
                                    />
                                </label>
                            </div>

                            <div data-form-field className="col-span-2 sm:col-span-1">
                                <label className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    Currency
                                </label>
                                <div className="mt-2">
                                    <CurrencyPicker
                                        value={formData.currency}
                                        currencies={currencies}
                                        onChange={(currency) =>
                                            setFormData((current) => ({ ...current, currency }))
                                        }
                                        disabled={currencies.length === 0}
                                    />
                                </div>
                            </div>
                            <div data-form-field className="col-span-2 sm:col-span-1">
                                <label htmlFor="expense-total" className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    {hasReceiptAdjustments(formData) ? "Out of pocket" : "Amount"}
                                </label>
                                <div className="mt-2 flex items-center gap-2">
                                    <label className="expense-form-input-shell flex w-full items-center rounded-2xl border border-border bg-background px-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition hover:border-primary/60 focus-within:border-primary focus-within:outline-none focus-within:ring-2 focus-within:ring-primary">
                                        <input
                                            type="number"
                                            id="expense-total"
                                            name="total"
                                            className="min-w-0 grow border-0 bg-transparent outline-none"
                                            step={amountDigits === null ? undefined : moneyInputStep(amountDigits)}
                                            placeholder={amountDigits === null ? "Unavailable" : moneyInputPlaceholder(amountDigits)}
                                            value={formData.total}
                                            onChange={handleFormDataChange}
                                            required
                                            min={0}
                                            disabled={amountDigits === null}
                                        />
                                    </label>
                                    <AmountCalculator amount={formData.total} amountDigits={amountDigits} currency={formData.currency}
                                        onApply={(total) => setFormData((current) => ({ ...current, total }))} />
                                </div>
                                <ExpenseReceiptAdjustments
                                    pending={pendingReceiptAdjustments}
                                    preview={receiptAdjustmentPreview}
                                    onPendingChange={setPendingReceiptAdjustments}
                                    adjustments={{
                                        loyaltyRedemption: formData.loyaltyRedemption,
                                        receiptDiscount: formData.receiptDiscount,
                                        receiptDiscountStage: formData.receiptDiscountStage,
                                    }}
                                    total={formData.total} subtotal={formData.receiptDetails?.subtotal ?? ""}
                                    tax={formData.receiptDetails?.tax ?? ""} tip={formData.receiptDetails?.tip} digits={amountDigits} currency={formData.currency}
                                    onApply={applyReceiptAdjustments}
                                />
                            </div>
                        </div>

                        <ExpenseCategoryEditor rows={formData.categoryBreakdown ?? []}
                            onChange={(categoryBreakdown) => setFormData(current => ({ ...current, categoryBreakdown }))}
                            expenseTypes={expenseTypes} singleTypeId={formData.expenseType}
                            onSingleTypeChange={(expenseType) => setFormData(current => ({ ...current, expenseType }))}
                            total={formData.total} currency={formData.currency} amountDigits={amountDigits} />

                        {formData.receiptDetails ? <ConfirmedReceiptDetails key={expenseId} collapseItems
                            compactItems currency={formData.currency} amountDigits={amountDigits}
                            {...formData.receiptDetails}
                            onMerchantChange={merchant => setFormData(current => ({ ...current, receiptDetails: { ...current.receiptDetails!, merchant } }))}
                            onSubtotalChange={subtotal => setFormData(current => ({ ...current, receiptDetails: { ...current.receiptDetails!, subtotal } }))}
                            onTaxChange={tax => setFormData(current => ({ ...current, receiptDetails: { ...current.receiptDetails!, tax } }))}
                            onTipChange={tip => setFormData(current => ({ ...current, receiptDetails: { ...current.receiptDetails!, tip } }))}
                            onItemsChange={items => setFormData(current => ({ ...current, receiptDetails: { ...current.receiptDetails!, items } }))}
                            amountStep={amountDigits === null ? undefined : moneyInputStep(amountDigits)}
                            validationMessage={receiptValidationMessage}
                        /> : null}

                        <div className="mt-4 md:mt-6">
                            {groupMembersLoadStatus === "error" ? (
                                <div className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-2 md:min-h-20">
                                    <p className="text-sm text-destructive">
                                        Split options could not be loaded.
                                    </p>
                                    <button
                                        type="button"
                                        className="ui-button ui-button-ghost min-h-11 shrink-0 px-3"
                                        onClick={reloadGroupMembers}
                                    >
                                        Try again
                                    </button>
                                </div>
                            ) : groupMembers.length === 0 ? (
                                <p
                                    role="status"
                                    className="flex min-h-14 items-center rounded-2xl border border-border bg-muted/40 px-4 text-sm text-foreground/60 md:min-h-20"
                                >
                                    Loading split options…
                                </p>
                            ) : (
                                <>
                                    <ExpenseSimpleSplitControl
                                        allocation={formData.allocation}
                                        amountDigits={amountDigits}
                                        calculation={allocationCalculation}
                                        currency={formData.currency}
                                        groupMembers={groupMembers}
                                        currentUserId={currentUserId}
                                        onAllocationChange={(allocation) =>
                                            setFormData((current) => ({
                                                ...current,
                                                allocation,
                                            }))
                                        }
                                        onPayerChange={(payerUserId) =>
                                            setFormData((current) => ({
                                                ...current,
                                                payerUserId,
                                            }))
                                        }
                                        payerUserId={formData.payerUserId}
                                        splitTo="split"
                                    />
                                </>
                            )}
                        </div>

                        <div className="mt-5 hidden flex-col gap-3 md:flex md:flex-row md:items-center md:justify-between">
                            <ExpenseSubmitButton
                                className="ui-button ui-button-primary w-full sm:w-auto"
                                disabled={editingAdjustments || !dataOk || !hasChanges}
                                idleLabel="Save changes"
                                saving={indicatorShow}
                                savingLabel="Saving…"
                            />
                        </div>
                </form>
                <ExpenseReceiptAttachment expenseId={expenseId} initialReceipt={receipt} />
            </div>
        </div>
    );
};

const EditExpense = () => {
    const { id } = useParams();
    return (
        <EditExpenseProvider key={id}>
            <Routes>
                <Route index element={<EditExpenseContent />} />
                <Route path="split" element={<EditExpenseSplit />} />
            </Routes>
        </EditExpenseProvider>
    );
};

const EditExpenseSplit = () => {
    const {
        amountDigits,
        formData,
        groupMembers,
        mainFormVisited,
        pendingReceiptAdjustments,
        setFormData,
    } = useEditExpense();
    const { id: expenseId = "" } = useParams();
    const returnTo = `/expense/${expenseId}/edit`;

    return (
        <SplitExpensePage
            allocation={formData.allocation}
            amountDigits={amountDigits}
            currency={formData.currency}
            groupMembers={groupMembers}
            mainFormVisited={mainFormVisited}
            onSave={(allocation) =>
                setFormData((current) => ({ ...current, allocation }))
            }
            returnTo={returnTo}
            allowZero={formData.loyaltyRedemption !== undefined}
            pendingReceiptAdjustments={pendingReceiptAdjustments !== null}
            total={formData.total}
        />
    );
};

export default EditExpense;
