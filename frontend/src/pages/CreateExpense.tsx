import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";

import Icon from "@mdi/react";
import { mdiCamera } from "@mdi/js";

import { CreateExpenseProvider } from "../contexts/CreateExpenseContext";
import { useCreateExpense } from "../hooks/CreateExpenseContextHooks";
import AmountCalculator from "../components/expense/AmountCalculator";
import { useFormFocusVisibility } from "../hooks/useFormFocusVisibility";
import { ExpenseCategoryEditor } from "../components/expense/ExpenseCategoryEditor";
import { ExpenseFormPicker } from "../components/expense/ExpenseFormPicker";
import MobilePageHeader from "../components/MobilePageHeader";
import { getGroupTypePresentation } from "../lib/groupTypePresentation";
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
import { hasReceiptAdjustments, receiptMoney } from "../lib/receiptDraft";
import { InlineReceiptAdjustments } from "../components/receipt/ReceiptAdjustments";

const ReceiptScanPage = lazy(() => import("../components/receipt/ReceiptScanPage"));
const ReceiptDraftReview = lazy(() => import("../components/receipt/ReceiptDraftReview"));

const CreateExpenseContent = () => {
    usePWAUpdateBlocker(true);
    const pageRef = useFormFocusVisibility();
    const [receiptDetailsExpanded, setReceiptDetailsExpanded] = useState(false);
    const {
        groupId,
        selectedGroupId,
        setSelectedGroupId,
        categoryBreakdown,
        setCategoryBreakdown,
        selectedExpenseTypeId,
        setSelectedExpenseTypeId,
        totalInput,
        amountInput,
        amountNeedsCurrencyConfirmation,
        setAmountInput,
        loyaltyRedemption,
        receiptDiscount,
        receiptDiscountStage,
        adjustmentsPending,
        discountClassificationBlocked,
        usesAdjustmentBase,
        changeReceiptAdjustments,
        description,
        setDescription,
        occurredOn,
        setOccurredOn,
        currency,
        currencies,
        setCurrency,
        amountDigits,
        payer,
        setPayer,
        allocation,
        setAllocation,
        allocationCalculation,
        indicatorShow,
        submissionError,
        receiptValidationMessage,
        dataOk,
        groupList,
        expenseTypes,
        groupMembers,
        currentUserId,
        groupMembersLoadStatus,
        reloadGroupMembers,
        handleCreateExpense,
        markMainFormVisited,
        merchant,
        setMerchant,
        subtotalInput,
        setSubtotalInput,
        taxInput,
        setTaxInput,
        tipInput,
        setTipInput,
        items,
        setItems,
        receiptDetailsActive,
        receiptOCREnabled,
        receiptToken,
        discardReceiptToken,
    } = useCreateExpense();

    useEffect(() => {
        markMainFormVisited();
    }, [markMainFormVisited]);

    const selectGroup = (value: string) => {
        setReceiptDetailsExpanded(false);
        setSelectedGroupId(value);
    };

    const adjustments = { loyaltyRedemption, receiptDiscount, receiptDiscountStage };
    const hasAdjustments = hasReceiptAdjustments(adjustments);
    const canEditAmount = amountDigits !== null;
    const currencyUnavailableMessage = groupMembersLoadStatus === "loading"
        ? "Loading group currency…"
        : selectedGroupId ? "Group currency unavailable" : "Choose a group first";
    const amountHint = usesAdjustmentBase
        ? "Use the prices on your receipt before subtracting any separate discounts or rewards."
        : amountNeedsCurrencyConfirmation ? `Enter the amount in ${currency} for this group.` : "";

    return (
        <div ref={pageRef} className="page-shell expense-form-page">
            <div className="page-container max-w-5xl">
                <MobilePageHeader
                    title="Add expense"
                    backTo={groupId ? `/group/${groupId}` : "/"}
                    backLabel={groupId ? "Back to group" : "Back to groups"}
                    action={
                        <ExpenseSubmitButton
                            form="create-expense-form"
                            className="ui-button ui-button-primary min-h-12 min-w-12 px-3"
                            disabled={!dataOk}
                            iconOnly
                            idleLabel="Save expense"
                            saving={indicatorShow}
                            savingLabel="Saving expense"
                        />
                    }
                />
                <DesktopBackLink to={groupId ? `/group/${groupId}` : "/"} label={groupId ? "Back to group" : "Back to groups"} />
                <div className="page-header desktop-page-header expense-form-header">
                    <div className="page-header__copy expense-form-header__copy">
                        <div className="page-eyebrow">Expense</div>
                        <h1 className="page-title">Add expense</h1>
                        <p className="page-copy">
                            Track what was paid and split it across the group.
                        </p>
                    </div>
                </div>

                <form
                    id="create-expense-form"
                    className="panel-card expense-form-panel rounded-[2rem] p-4 sm:p-6 md:p-8"
                    onSubmit={handleCreateExpense}
                    aria-busy={indicatorShow}
                >
                        {receiptOCREnabled ? (
                            <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="font-semibold">Have a receipt?</p>
                                    <p className="mt-1 text-sm text-muted-foreground">Crop or cover private details, then review an OCR draft before saving.</p>
                                </div>
                                {selectedGroupId && canEditAmount ? (
                                    <Link className="ui-button ui-button-primary min-h-11 shrink-0" to={`receipt?g=${encodeURIComponent(selectedGroupId)}`}>
                                        <Icon path={mdiCamera} size={0.85} aria-hidden="true" />
                                        Scan receipt
                                    </Link>
                                ) : (
                                    <button type="button" className="ui-button ui-button-primary min-h-11 shrink-0" disabled>
                                        {currencyUnavailableMessage}
                                    </button>
                                )}
                            </div>
                        ) : null}
                        {receiptToken ? (
                            <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/30 p-4">
                                <p className="text-sm">Edited receipt photo will be kept with this expense.</p>
                                <button type="button" className="ui-button ui-button-secondary min-h-11 shrink-0" onClick={discardReceiptToken}>Don't keep photo</button>
                            </div>
                        ) : null}
                        <ExpenseSubmissionFeedback
                            error={submissionError}
                            errorTitle="Check expense status"
                            idPrefix="create-expense"
                            retryDisabled={!dataOk}
                            saving={indicatorShow}
                            savingLabel="Saving expense"
                        />
                        <div className="grid grid-cols-2 gap-3 md:gap-5">
                            <div data-form-field className="col-span-2">
                                <label className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    Group
                                </label>
                                <div className="mt-2">
                                    <ExpenseFormPicker
                                        label="Group"
                                        emptyLabel="Choose a group"
                                        value={selectedGroupId ?? ""}
                                        onChange={selectGroup}
                                        options={groupList.map((group) => {
                                            const groupType = getGroupTypePresentation(
                                                group.groupType
                                            );
                                            return {
                                                value: group.id,
                                                label: group.groupName,
                                                description: group.description,
                                                icon: groupType.icon,
                                                iconClassName: groupType.iconClassName,
                                            };
                                        })}
                                    />
                                </div>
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
                                    value={occurredOn}
                                    onChange={(event) => setOccurredOn(event.target.value)}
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
                                        value={description}
                                        onChange={(e) =>
                                            setDescription(e.target.value)
                                        }
                                        required
                                    />
                                </label>
                            </div>

                            <div data-form-field className="col-span-2 sm:col-span-1">
                                <label className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    Currency
                                </label>
                                <div className="mt-2">
                                    <CurrencyPicker
                                        value={currency}
                                        currencies={currencies}
                                        onChange={setCurrency}
                                        disabled={currencies.length === 0}
                                    />
                                </div>
                            </div>

                            <div data-form-field className="col-span-2 sm:col-span-1">
                                <label htmlFor="expense-total" className="text-xs font-semibold uppercase tracking-[0.2em] text-foreground/60">
                                    {usesAdjustmentBase ? "Amount before adjustments" : "Total paid"}
                                </label>
                                <div className="mt-2 flex items-center gap-2">
                                    <label className="expense-form-input-shell flex w-full items-center rounded-2xl border border-border bg-background px-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition hover:border-primary/60 focus-within:border-primary focus-within:outline-none focus-within:ring-2 focus-within:ring-primary">
                                        <input
                                            type="number"
                                            id="expense-total"
                                            name={usesAdjustmentBase ? "amountBeforeAdjustments" : "total"}
                                            className="min-w-0 grow border-0 bg-transparent outline-none"
                                            step={amountDigits === null ? undefined : moneyInputStep(amountDigits)}
                                            placeholder={amountDigits === null ? "Select a group" : moneyInputPlaceholder(amountDigits)}
                                            value={amountInput}
                                            aria-describedby={amountHint ? "expense-amount-hint" : undefined}
                                            onChange={(e) =>
                                                setAmountInput(e.target.value)
                                            }
                                            required
                                            min={0}
                                            disabled={!canEditAmount}
                                        />
                                    </label>
                                    <AmountCalculator amount={amountInput} amountDigits={canEditAmount ? amountDigits : null} currency={currency} onApply={setAmountInput} />
                                </div>
                                {amountHint ? <p id="expense-amount-hint" className="mt-2 text-sm text-muted-foreground">{amountHint}</p> : null}
                                {usesAdjustmentBase ? (
                                    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border pt-3">
                                        <label htmlFor="expense-paid-total" className="text-sm font-semibold">Total paid</label>
                                        <output id="expense-paid-total" aria-live="off" className="text-end font-semibold tabular-nums">
                                            {totalInput ? receiptMoney(totalInput, currency, amountDigits) : "—"}
                                        </output>
                                    </div>
                                ) : null}
                            </div>
                        </div>

                        <ExpenseCategoryEditor rows={categoryBreakdown} onChange={setCategoryBreakdown}
                            expenseTypes={expenseTypes} singleTypeId={selectedExpenseTypeId} onSingleTypeChange={setSelectedExpenseTypeId}
                            total={totalInput} currency={currency} amountDigits={amountDigits} />

                        <ConfirmedReceiptDetails
                                key={selectedGroupId}
                                merchant={merchant}
                                onMerchantChange={setMerchant}
                                subtotal={subtotalInput}
                                onSubtotalChange={setSubtotalInput}
                                tax={taxInput}
                                onTaxChange={setTaxInput}
                                tip={tipInput}
                                onTipChange={setTipInput}
                                items={items}
                                onItemsChange={setItems}
                                editUnavailableMessage={canEditAmount ? undefined : currencyUnavailableMessage}
                                amountStep={amountDigits === null ? undefined : moneyInputStep(amountDigits)}
                                validationMessage={receiptDetailsActive && !adjustmentsPending ? receiptValidationMessage : null}
                                disclosure={{
                                    expanded: receiptDetailsExpanded,
                                    onToggle: () => setReceiptDetailsExpanded(open => !open),
                                    summary: adjustmentsPending || discountClassificationBlocked ? "Check redemption or discount"
                                        : receiptDetailsActive && receiptValidationMessage ? "Check receipt amounts"
                                            : "Subtotal, tax, tip, redemption and discount",
                                }}
                                subtotalLabel={receiptDiscountStage === "subtotal" ? "Subtotal before discount (optional)" : undefined}
                                subtotalDescription={hasAdjustments ? "Leave blank to calculate from the receipt amounts." : undefined}
                                amountAdjustments={
                                    <InlineReceiptAdjustments adjustments={adjustments} amount={amountInput} total={totalInput}
                                        subtotal={subtotalInput} digits={amountDigits} currency={currency}
                                        pending={adjustmentsPending} usesAdjustmentBase={usesAdjustmentBase}
                                        discountClassificationBlocked={discountClassificationBlocked}
                                        onChange={changeReceiptAdjustments} />
                                }
                                collapseItems
                                compactItems
                        />

                        <div className="mt-4 md:mt-6">
                            {groupMembersLoadStatus === "loading" ? (
                                <p
                                    role="status"
                                    className="flex min-h-14 items-center rounded-2xl border border-border bg-muted/40 px-4 text-sm text-foreground/60 md:min-h-20"
                                >
                                    Loading split options…
                                </p>
                            ) : groupMembersLoadStatus === "error" ? (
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
                                    Choose a group to see split options.
                                </p>
                            ) : (
                                <>
                                    <ExpenseSimpleSplitControl
                                        allocation={allocation}
                                        amountDigits={amountDigits}
                                        calculation={allocationCalculation}
                                        currency={currency}
                                        groupMembers={groupMembers}
                                        currentUserId={currentUserId}
                                        onAllocationChange={setAllocation}
                                        onPayerChange={setPayer}
                                        payerUserId={payer}
                                        splitTo={`split${selectedGroupId ? `?g=${encodeURIComponent(selectedGroupId)}` : ""}`}
                                    />
                                </>
                            )}
                        </div>

                        <div className="mt-5 hidden flex-col gap-3 md:flex md:flex-row md:items-center md:justify-between">
                            <ExpenseSubmitButton
                                className="ui-button ui-button-primary w-full sm:w-auto"
                                disabled={!dataOk}
                                idleLabel="Save Expense"
                                saving={indicatorShow}
                                savingLabel="Saving…"
                            />
                        </div>
                </form>
            </div>
        </div>
    );
};

const CreateExpense = () => {
    return (
        <CreateExpenseProvider>
            <Routes>
                <Route index element={<CreateExpenseContent />} />
                <Route path="split" element={<CreateExpenseSplit />} />
                <Route path="receipt" element={<Suspense fallback={null}><ReceiptScanPage /></Suspense>} />
                <Route path="receipt/review" element={<Suspense fallback={null}><ReceiptDraftReview /></Suspense>} />
            </Routes>
        </CreateExpenseProvider>
    );
};

const CreateExpenseSplit = () => {
    const {
        allocation,
        amountDigits,
        currency,
        groupMembers,
        mainFormVisited,
        selectedGroupId,
        setAllocation,
        loyaltyRedemption,
        totalInput,
    } = useCreateExpense();
    const returnTo = `/create_expense${selectedGroupId ? `?g=${encodeURIComponent(selectedGroupId)}` : ""}`;

    return (
        <SplitExpensePage
            allocation={allocation}
            amountDigits={amountDigits}
            currency={currency}
            groupMembers={groupMembers}
            mainFormVisited={mainFormVisited}
            onSave={setAllocation}
            returnTo={returnTo}
            allowZero={loyaltyRedemption !== undefined}
            total={totalInput}
        />
    );
};

export default CreateExpense;
