import { useEffect, useId, useMemo, useState, type Ref } from "react";
import { useReturnNavigation } from "../../hooks/navigation";
import { useNavigate } from "react-router-dom";
import Icon from "@mdi/react";
import { mdiArrowLeft, mdiCameraRetakeOutline, mdiCheck, mdiChevronDown } from "@mdi/js";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel, FieldError, FieldDescription } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmedReceiptDetails } from "@/components/expense/ConfirmedReceiptDetails";
import { ExpenseDateInput } from "@/components/expense/ExpenseDateInput";
import { useCreateExpense } from "@/hooks/CreateExpenseContextHooks";
import { editableOCRDraft } from "@/lib/receiptOcr";
import { hasReceiptAdjustments, outOfPocket, validateReceiptExpense } from "@/lib/receiptDraft";
import { isDateOnly } from "@/lib/dateOnly";
import { formatMoney, moneyInputStep } from "@/lib/money";
import { Separator } from "@/components/ui/separator";
import ReceiptRedemptionReview from "./ReceiptRedemptionReview";
import ReceiptScanUsage from "./ReceiptScanUsage";
import { ExpenseTypePicker } from "@/components/expense/ExpenseTypePicker";
import type { EditableOCRDraft, EditableOCRField, ReceiptAdjustments, ReviewedReceiptDraft } from "@/types/ocr";

function ReviewCue({ field, id }: { field: EditableOCRField; id?: string }) {
    return field.requiresReview && !field.edited ? <Badge id={id} variant="secondary">Check</Badge> : null;
}

function FieldSource({ field }: { field: EditableOCRField }) {
    const source = !field.edited && field.provenance === "inferred" ? "Inferred" : null;
    return source ? <span className="text-xs text-muted-foreground">{source}</span> : null;
}

function ReviewField({
    label, field, onChange, type = "text", step, description,
}: {
    label: string;
    field: EditableOCRField;
    onChange: (field: EditableOCRField) => void;
    type?: "text" | "number";
    step?: string;
    description?: string;
}) {
    const id = useId();
    const hasInferredSource = !field.edited && field.provenance === "inferred";
    return (
        <Field className="min-w-0 gap-2">
            <div className="flex min-h-5 items-center gap-2">
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                <ReviewCue field={field} id={`${id}-review`} />
            </div>
            <Input
                id={id}
                variant="expense"
                type={type}
                step={step}
                min={type === "number" ? 0 : undefined}
                inputMode={type === "number" ? "decimal" : undefined}
                value={field.value}
                aria-describedby={[description ? `${id}-description` : null, hasInferredSource ? `${id}-source` : null, field.requiresReview && !field.edited ? `${id}-review` : null].filter(Boolean).join(" ") || undefined}
                onChange={(event) => onChange({ ...field, value: event.target.value, edited: true })}
            />
            {description ? <FieldDescription id={`${id}-description`}>{description}</FieldDescription> : null}
            {hasInferredSource ? <div id={`${id}-source`}><FieldSource field={field} /></div> : null}
        </Field>
    );
}

interface ReceiptDraftReviewProps {
    photoURL?: string | null;
    onEditPhoto?: () => void;
    mainRef?: Ref<HTMLElement>;
}

export default function ReceiptDraftReview({ photoURL, onEditPhoto, mainRef }: ReceiptDraftReviewProps) {
    const headingId = useId();
    const {
        selectedGroupId,
        currency,
        amountDigits,
        groupMembersLoadStatus,
        occurredOn,
        ocrStatus,
        ocrDraft,
        verifiedScanNote,
        ocrUsage,
        ocrError,
        applyReviewedReceipt,
        clearReceiptWorkflow,
        expenseTypes = [],
        categoryBreakdown = [],
    } = useCreateExpense();
    const [draft, setDraft] = useState<EditableOCRDraft | null>(null);

    const [detailsOpen, setDetailsOpen] = useState(false);
    const [categoryChoice, setCategoryChoice] = useState<{ source: typeof ocrDraft; groupId: typeof selectedGroupId; id: string } | null>(null);
    const suggestedType = expenseTypes.find(({ id }) => id === ocrDraft?.suggestedExpenseTypeId);
    const initialTypeId = suggestedType?.id ?? expenseTypes.find(({ name }) => name === "General")?.id ?? "";
    const categoryId = categoryChoice?.source === ocrDraft && categoryChoice?.groupId === selectedGroupId ? categoryChoice.id : initialTypeId;
    const categoryCanApply = categoryBreakdown.length === 0 && expenseTypes.some(({ id }) => id === categoryId);

    useEffect(() => {
        setDraft(ocrDraft ? (() => {
            const editable = editableOCRDraft(ocrDraft);
            if (editable.date.value) return editable;
            return {
                ...editable,
                date: { value: occurredOn, provenance: "inferred", requiresReview: true, edited: false },
            };
        })() : null);
    }, [occurredOn, ocrDraft]);

    const returnTo = `/create_expense${selectedGroupId ? `?g=${encodeURIComponent(selectedGroupId)}` : ""}`;
    const navigate = useNavigate();
    const { finish } = useReturnNavigation(returnTo);
    const reviewValidation = useMemo(() => draft ? validateReceiptExpense({
        loyaltyRedemption: draft.loyaltyRedemption,
        receiptDiscount: draft.receiptDiscount,
        receiptDiscountStage: draft.receiptDiscountStage,
        merchant: draft.merchant.value,
        subtotal: draft.subtotal.value,
        tax: draft.tax.value,
        tip: draft.tip.value,
        total: draft.total.value,
        items: draft.items.map((item) => ({
            id: item.id,
            description: item.description.value,
            quantity: item.quantity.value,
            unit: item.unit.value,
            unitPrice: item.unitPrice.value,
            lineTotal: item.lineTotal.value,
        })),
    }, amountDigits) : null, [amountDigits, draft]);
    const redemption = draft?.loyaltyRedemption;
    const adjustments = {
        loyaltyRedemption: redemption,
        receiptDiscount: draft?.receiptDiscount,
        receiptDiscountStage: draft?.receiptDiscountStage,
    };
    const setAdjustments = (values: ReceiptAdjustments) => setDraft(current => current && ({ ...current, ...values }));
    const net = redemption === undefined ? draft?.total.value : outOfPocket(draft?.total.value ?? "", redemption, amountDigits);
    const dateValid = Boolean(draft && isDateOnly(draft.date.value));
    const groupReady = groupMembersLoadStatus === "ready";

    useEffect(() => {
        if (reviewValidation?.message) setDetailsOpen(true);
    }, [reviewValidation?.message]);

    const goManual = () => {
        clearReceiptWorkflow();
        finish();
    };

    const apply = () => {
        if (!groupReady || !draft || !reviewValidation?.valid || net == null || !dateValid) return;
        const reviewed: ReviewedReceiptDraft = {
            ...(categoryCanApply ? { expenseTypeId: categoryId } : {}),
            merchant: draft.merchant.value.trim(),
            date: draft.date.value,
            currencySuggestion: draft.currencySuggestion.value.trim(),
            subtotal: reviewValidation.subTotal ?? draft.subtotal.value,
            tax: draft.tax.value,
            tip: draft.tip.value,
            total: net,
            ...adjustments,
            items: draft.items.map((item) => ({
                id: item.id,
                description: item.description.value,
                quantity: item.quantity.value,
                unit: item.unit.value,
                unitPrice: item.unitPrice.value,
                lineTotal: item.lineTotal.value,
            })),
        };
        applyReviewedReceipt(reviewed);
        finish();
    };

    if (ocrStatus === "scanning") {
        return (
            <main ref={mainRef} tabIndex={mainRef ? -1 : undefined} aria-labelledby={headingId} className="page-shell receipt-review-page">
                <div className="page-container max-w-3xl">
                    <section className="panel-card grid min-h-72 place-items-center rounded-[2rem] p-8 text-center" role="status" aria-live="polite" aria-busy="true">
                        <div>
                            <Spinner className="mx-auto size-8" aria-hidden="true" />
                            {photoURL ? <img className="mx-auto mb-4 h-28 max-w-32 rounded-lg border border-border object-contain" src={photoURL} alt="Prepared receipt being scanned" /> : null}
                            <h1 id={headingId} className="mt-5 text-xl font-semibold">Reading your receipt</h1>
                            <p className="mt-2 text-sm text-muted-foreground">This usually takes a few seconds. No expense will be saved yet.</p>
                            <Button type="button" variant="ghost" className="mt-5 min-h-11" onClick={onEditPhoto ?? goManual}>{onEditPhoto ? "Edit photo" : "Cancel and enter manually"}</Button>
                        </div>
                    </section>
                </div>
            </main>
        );
    }

    if (ocrStatus === "error" || !draft) {
        return (
            <main ref={mainRef} tabIndex={mainRef ? -1 : undefined} aria-labelledby={headingId} className="page-shell receipt-review-page">
                <div className="page-container max-w-3xl">
                    <section className="panel-card rounded-[2rem] p-6 md:p-8" role="alert">
                        <h1 id={headingId} className="text-xl font-semibold">We couldn’t create a receipt draft</h1>
                        <p className="mt-2 text-sm text-muted-foreground">{ocrError ?? "The draft is no longer available."}</p>
                        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
                            <Button type="button" className="min-h-11" onClick={onEditPhoto ?? (() => navigate(`../receipt${selectedGroupId ? `?g=${encodeURIComponent(selectedGroupId)}` : ""}`, { replace: true }))}><Icon path={mdiCameraRetakeOutline} size={0.85} data-icon="inline-start" aria-hidden="true" />{onEditPhoto ? "Edit and scan again" : "Try another photo"}</Button>
                            <Button type="button" variant="outline" className="min-h-11" onClick={goManual}>Continue manually</Button>
                        </div>
                    </section>
                </div>
            </main>
        );
    }

    const updateSummary = (key: keyof Pick<EditableOCRDraft, "merchant" | "date" | "currencySuggestion" | "subtotal" | "tax" | "tip" | "total">, field: EditableOCRField) => {
        setDraft((current) => current ? { ...current, [key]: field } : current);
    };
    const itemReviewNotices = Object.fromEntries(draft.items.flatMap((item) => {
        const checks = ([
            ["description", item.description], ["quantity", item.quantity],
            ["unit", item.unit], ["unit price", item.unitPrice], ["line total", item.lineTotal],
        ] as const).filter(([, field]) => field.requiresReview && !field.edited)
            .map(([label, field]) => `${field.provenance === "inferred" ? "inferred " : ""}${label}`);
        return checks.length ? [[item.id, `Check ${checks.join(", ")}`]] : [];
    }));
    const confirmedItems = draft.items.map((item) => ({
        id: item.id,
        description: item.description.value,
        quantity: item.quantity.value,
        unit: item.unit.value,
        unitPrice: item.unitPrice.value,
        lineTotal: item.lineTotal.value,
    }));

    const dateIsInferred = draft.date.provenance === "inferred" && !draft.date.edited;
    const breakdownNeedsReview = [draft.subtotal, draft.tax, draft.tip, ...draft.items.flatMap((item) => [item.description, item.quantity, item.unit, item.unitPrice, item.lineTotal])]
        .some((field) => field.requiresReview && !field.edited);

    return (
        <main ref={mainRef} tabIndex={mainRef ? -1 : undefined} aria-labelledby={headingId} className="page-shell receipt-review-page">
            <div className="page-container max-w-3xl">
                {!onEditPhoto ? <Button type="button" variant="ghost" className="mb-4 min-h-11" onClick={goManual}><Icon path={mdiArrowLeft} size={0.85} data-icon="inline-start" aria-hidden="true" />Back to manual entry</Button> : null}
                <header className="page-header">
                    <div className="page-header__copy">
                        <div className="page-eyebrow">Receipt draft</div>
                        <h1 id={headingId} className="page-title">Check your receipt</h1>
                        <p className="page-copy">Confirm the key details. Nothing is saved yet.</p>
                    </div>
                </header>

                <div className="grid gap-4">
                    {photoURL ? (
                        <section aria-label="Scanned receipt photo" className="panel-card grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-3 rounded-2xl p-4 sm:grid-cols-[4rem_minmax(0,1fr)_auto] sm:p-6">
                            <img className="h-20 w-16 shrink-0 rounded-lg border border-border object-contain" src={photoURL} alt="Prepared receipt sent for scanning" />
                            <div className="min-w-0 flex-1">
                                <h2 className="text-base font-medium">Receipt photo</h2>
                                <p className="mt-1 text-sm text-muted-foreground">Scanned preview · Not saved yet</p>
                            </div>
                            {onEditPhoto ? <Button type="button" variant="outline" className="col-span-2 min-h-11 sm:col-span-1" onClick={onEditPhoto}>Edit photo</Button> : null}
                        </section>
                    ) : null}
                    <section className="panel-card rounded-2xl p-4 sm:p-6" aria-labelledby="summary-title">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 id="summary-title" className="text-lg font-semibold">Key details</h2>
                            <Badge variant="secondary">{currency}</Badge>
                        </div>
                        <FieldGroup className="mt-5 grid items-start gap-4 sm:grid-cols-2">
                            <Field className="min-w-0 gap-2 sm:col-span-2">
                                <FieldLabel htmlFor={categoryBreakdown.length > 0 ? undefined : "receipt-category"}>Category</FieldLabel>
                                {categoryBreakdown.length > 0 ? (
                                    <FieldDescription>
                                        {suggestedType ? `Suggested: ${suggestedType.name}. ${ocrDraft?.categoryReason ?? ""} ` : ""}
                                        This expense has a category breakdown. Change categories in the expense form; scanning will keep your breakdown.
                                    </FieldDescription>
                                ) : (
                                    <>
                                        <ExpenseTypePicker id="receipt-category" expenseTypes={expenseTypes} value={categoryId} label="Receipt expense category" describedBy="receipt-category-help"
                                            onChange={(id) => setCategoryChoice({ source: ocrDraft, groupId: selectedGroupId, id })} />
                                        <FieldDescription id="receipt-category-help">
                                            {suggestedType && categoryId === suggestedType.id && ocrDraft?.categoryReason
                                                ? `Suggested from your receipt: ${ocrDraft.categoryReason}`
                                                : "Confirm the category for this expense. It will be applied with your reviewed values."}
                                        </FieldDescription>
                                    </>
                                )}
                            </Field>
                            <ReviewField label="Merchant" field={draft.merchant} onChange={(field) => updateSummary("merchant", field)} />
                            <Field className="min-w-0 gap-2" data-invalid={!dateValid}>
                                <div className="flex min-h-5 items-center gap-2">
                                    <FieldLabel htmlFor="receipt-date">Date</FieldLabel>
                                    <ReviewCue field={draft.date} id="receipt-date-review" />
                                </div>
                                <ExpenseDateInput
                                    id="receipt-date"
                                    value={draft.date.value}
                                    onChange={(event) => updateSummary("date", { ...draft.date, value: event.target.value, edited: true })}
                                    aria-invalid={!dateValid}
                                    aria-describedby={[dateIsInferred ? "receipt-date-source" : null, draft.date.requiresReview && !draft.date.edited ? "receipt-date-review" : null, !dateValid ? "receipt-date-error" : null].filter(Boolean).join(" ") || undefined}
                                />
                                {dateIsInferred ? <div id="receipt-date-source" className="grid gap-1">
                                    <FieldSource field={draft.date} />
                                    <p className="text-xs text-muted-foreground">No receipt date was found. Confirm the selected expense date.</p>
                                </div> : null}
                                {!dateValid ? <FieldError id="receipt-date-error">Choose a valid date.</FieldError> : null}
                            </Field>
                            <div className="sm:col-span-2">
                                <ReviewField label={hasReceiptAdjustments(adjustments) ? "Printed total" : "Total"} field={draft.total} type="number" step={amountDigits === null ? undefined : moneyInputStep(amountDigits)} onChange={(field) => updateSummary("total", field)} />
                            </div>
                        </FieldGroup>
                        <ReceiptRedemptionReview
                            note={verifiedScanNote}
                            redemptionConflict={ocrDraft?.redemptionNoteConflict}
                            discountConflict={ocrDraft?.discountNoteConflict}
                            printedRedemption={ocrDraft?.loyaltyRedemption}
                            printedDiscount={ocrDraft?.receiptDiscount}
                            printedTotal={draft.total.value}
                            adjustments={adjustments}
                            net={net}
                            subtotal={reviewValidation?.subTotal ?? draft.subtotal.value}
                            tax={reviewValidation?.taxFeeTip ?? ""}
                            currency={currency}
                            digits={amountDigits}
                            adjustmentError={hasReceiptAdjustments(adjustments)
                                ? reviewValidation?.section === "items" ? "Check the item amounts in Breakdown before applying these values." : reviewValidation?.message
                                : null}
                            onChange={setAdjustments}
                        />
                        {draft.currencySuggestion.value && draft.currencySuggestion.value.toUpperCase() !== currency.toUpperCase() ? (
                            <p className="mt-3 text-sm text-destructive">Receipt says {draft.currencySuggestion.value.toUpperCase()}, but this expense uses {currency}. Check the amounts.</p>
                        ) : null}
                    </section>

                    <details className="panel-card group/breakdown min-w-0 rounded-2xl p-4 sm:p-6" open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                            <span className="min-w-0">
                                <span className="block text-base font-medium">Breakdown</span>
                                <span className="mt-1 block text-sm text-muted-foreground">{draft.items.length} item{draft.items.length === 1 ? "" : "s"}{reviewValidation?.subTotal ? ` · Subtotal ${amountDigits === null ? `${reviewValidation.subTotal} ${currency}` : formatMoney(reviewValidation.subTotal, amountDigits, currency)}` : " · Check subtotal, tax & tip"}</span>
                                {breakdownNeedsReview || reviewValidation?.message ? <Badge variant="secondary" className="mt-2">Check details</Badge> : null}
                            </span>
                            <Icon path={mdiChevronDown} size={0.85} aria-hidden="true" className="shrink-0 group-open/breakdown:rotate-180" />
                        </summary>
                        <div className="mt-4 grid gap-4">
                            <ConfirmedReceiptDetails
                                merchant={draft.merchant.value}
                                onMerchantChange={(value) => updateSummary("merchant", { ...draft.merchant, value, edited: true })}
                                subtotal={draft.subtotal.value}
                                onSubtotalChange={(value) => updateSummary("subtotal", { ...draft.subtotal, value, edited: true })}
                                tax={draft.tax.value}
                                onTaxChange={(value) => updateSummary("tax", { ...draft.tax, value, edited: true })}
                                tip={draft.tip.value}
                                onTipChange={(value) => updateSummary("tip", { ...draft.tip, value, edited: true })}
                                items={confirmedItems}
                                itemReviewNotices={itemReviewNotices}
                                validationMessage={reviewValidation?.section === "items" ? reviewValidation.message : null}
                                onItemsChange={(items) => setDraft((current) => current ? {
                                    ...current,
                                    items: items.map((item) => {
                                        const prior = current.items.find(({ id }) => id === item.id);
                                        const changed = (value: string, old?: EditableOCRField): EditableOCRField => old && old.value === value ? old : { ...(old ?? { value }), value, edited: true };
                                        return {
                                            id: item.id,
                                            description: changed(item.description, prior?.description),
                                            quantity: changed(item.quantity, prior?.quantity),
                                            unit: changed(item.unit, prior?.unit),
                                            unitPrice: changed(item.unitPrice, prior?.unitPrice),
                                            lineTotal: changed(item.lineTotal, prior?.lineTotal),
                                        };
                                    }),
                                } : current)}
                                amountStep={amountDigits === null ? undefined : moneyInputStep(amountDigits)}
                                showSummaryFields={false}
                                embedded currency={currency} amountDigits={amountDigits}
                            />
                            <Separator />
                            <section aria-labelledby="amounts-title">
                                <h3 id="amounts-title" className="text-sm font-semibold">Amounts</h3>
                                <FieldGroup className="mt-3 grid grid-cols-2 items-start gap-4">
                                    <ReviewField label="Subtotal (optional)" description="Leave blank to use total minus tax and tip." field={draft.subtotal} type="number" step={amountDigits === null ? undefined : moneyInputStep(amountDigits)} onChange={(field) => updateSummary("subtotal", field)} />
                                    <ReviewField label="Tax" field={draft.tax} type="number" step={amountDigits === null ? undefined : moneyInputStep(amountDigits)} onChange={(field) => updateSummary("tax", field)} />
                                    <ReviewField label="Tip" field={draft.tip} type="number" step={amountDigits === null ? undefined : moneyInputStep(amountDigits)} onChange={(field) => updateSummary("tip", field)} />
                                </FieldGroup>
                                {reviewValidation?.message && reviewValidation.section !== "items" && !hasReceiptAdjustments(adjustments)
                                    ? <FieldError className="mt-4">{reviewValidation.message}</FieldError> : null}
                            </section>
                        </div>
                    </details>
                    {ocrUsage ? <ReceiptScanUsage usage={ocrUsage} /> : null}
                    <div className="receipt-workspace-actions flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="hidden text-sm text-muted-foreground sm:block">You’ll choose who paid and how to split next.</p>
                        <Button type="button" className="min-h-12 w-full sm:w-auto" disabled={!groupReady || !reviewValidation?.valid || net == null || !dateValid} onClick={apply}>
                            <Icon path={mdiCheck} size={0.85} data-icon="inline-start" aria-hidden="true" />
                            {groupReady ? "Use reviewed values" : groupMembersLoadStatus === "loading" ? "Loading group currency…" : "Group currency unavailable"}
                        </Button>
                    </div>
                </div>
            </div>
        </main>
    );
}
