import { useId, useState, type FocusEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { decimalToUnits, unitsToDecimal } from "@/lib/money";
import { hasReceiptAdjustments, printedReceiptTotal, receiptMoney, reviseReceiptAdjustments } from "@/lib/receiptDraft";
import type { ReceiptAdjustments, ReceiptDiscountStage } from "@/types/ocr";

const receiptAdjustmentsTitle = "Redemption / Discount";
const addReceiptAdjustmentLabel = "Add redemption or discount";

function AmountRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="ms-auto text-end font-medium tabular-nums">{children}</dd>
        </div>
    );
}

export function ReceiptAmountRows({ adjustments, total, subtotal, tax, currency, digits, heading: Heading, showAdjustments = true }: {
    adjustments: ReceiptAdjustments;
    total: string;
    subtotal: string;
    tax: string;
    currency: string;
    digits: number | null;
    heading?: "h2" | "h3";
    showAdjustments?: boolean;
}) {
    const id = useId();
    const { receiptDiscount, receiptDiscountStage, loyaltyRedemption } = adjustments;
    const printed = printedReceiptTotal(total, loyaltyRedemption, digits);
    const money = (value: string) => receiptMoney(value, currency, digits);
    const subtotalUnits = digits === null ? null : decimalToUnits(subtotal, digits);
    const discountUnits = digits === null || receiptDiscount === undefined ? null : decimalToUnits(receiptDiscount, digits);
    const beforeDiscount = digits !== null && subtotalUnits !== null && discountUnits !== null
        ? money(unitsToDecimal(subtotalUnits + discountUnits, digits)) : null;
    const discountLabel = receiptDiscountStage === "included" ? "Receipt discount · Included in total"
        : Heading && receiptDiscountStage === "subtotal" ? "Receipt discount · Before tax"
            : Heading && receiptDiscountStage === "total" ? "Receipt discount · After tax" : "Receipt discount";
    const discount = receiptDiscount === undefined ? null : (
        <AmountRow label={discountLabel}>
            {receiptDiscountStage === "included" ? "" : "−"}{money(receiptDiscount)}
        </AmountRow>
    );
    const taxRow = tax && !/^0(?:\.0+)?$/.test(tax) ? <AmountRow label="Tax, fees & tip">{money(tax)}</AmountRow> : null;
    const redemptionRow = loyaltyRedemption === undefined ? null
        : <AmountRow label="Loyalty redemption">−{money(loyaltyRedemption)}</AmountRow>;

    if (Heading) {
        return (
            <div className="grid gap-3">
                <section aria-labelledby={`${id}-amounts`} className="grid gap-2">
                    <Heading id={`${id}-amounts`} className="text-sm font-semibold">Receipt amounts</Heading>
                    <dl className="grid gap-2 text-sm">
                        {subtotal ? <AmountRow label={receiptDiscountStage === "subtotal" ? "Subtotal after discount" : "Subtotal"}>{money(subtotal)}</AmountRow> : null}
                        {taxRow}
                        {hasReceiptAdjustments(adjustments) ? <AmountRow label="Printed receipt total">{printed ? money(printed) : "Unavailable"}</AmountRow> : null}
                    </dl>
                </section>
                {showAdjustments && (discount || redemptionRow) ? (
                    <section aria-labelledby={`${id}-adjustments`} className="grid gap-2 border-t border-border pt-3">
                        <Heading id={`${id}-adjustments`} className="text-sm font-semibold">{receiptAdjustmentsTitle}</Heading>
                        <dl className="grid gap-2 text-sm">{discount}{redemptionRow}</dl>
                    </section>
                ) : null}
            </div>
        );
    }
    return (
        <dl className="grid gap-2 text-sm">
            {subtotal ? (
                <AmountRow label={receiptDiscountStage === "subtotal" ? "Subtotal before receipt discount" : "Subtotal"}>
                    {receiptDiscountStage === "subtotal" ? beforeDiscount : money(subtotal)}
                </AmountRow>
            ) : null}
            {receiptDiscountStage === "subtotal" ? discount : null}
            {taxRow}
            {receiptDiscountStage === "total" ? discount : null}
            <AmountRow label="Printed total">{printed ? money(printed) : "Unavailable"}</AmountRow>
            {redemptionRow}
            {receiptDiscountStage === "included" ? discount : null}
        </dl>
    );
}

type AdjustmentError = { field?: "discount" | "stage" | "redemption"; message: string };

export function ReceiptAdjustmentInputs({ adjustments, onChange, printedTotal, showFullRedemption = false, showAddChoices = false, inline = false, error, onFieldBlur }: {
    adjustments: ReceiptAdjustments;
    onChange: (values: ReceiptAdjustments) => void;
    printedTotal?: string;
    showFullRedemption?: boolean;
    showAddChoices?: boolean;
    inline?: boolean;
    error?: AdjustmentError;
    onFieldBlur?: (event: FocusEvent<HTMLInputElement | HTMLSelectElement>) => void;
}) {
    const id = useId();
    const { receiptDiscount, receiptDiscountStage, loyaltyRedemption } = adjustments;
    const errorID = `${id}-error`;
    const showIncludedHint = inline && receiptDiscountStage === "included";
    const stageDescription = [
        showIncludedHint ? `${id}-included-hint` : "",
        error?.field === "stage" ? errorID : "",
    ].filter(Boolean).join(" ") || undefined;
    const addField = (field: "receiptDiscount" | "loyaltyRedemption", fieldID: string, button: HTMLButtonElement) => {
        onChange({ ...adjustments, [field]: "" });
        if (inline) {
            button.closest("details")?.removeAttribute("open");
            requestAnimationFrame(() => document.getElementById(fieldID)?.focus());
        }
    };
    const removeField = (field: "receiptDiscount" | "loyaltyRedemption") => {
        onChange(field === "receiptDiscount"
            ? { ...adjustments, receiptDiscount: undefined, receiptDiscountStage: undefined }
            : { ...adjustments, loyaltyRedemption: undefined });
        if (inline) requestAnimationFrame(() => document.getElementById(`${id}-add`)?.focus());
    };

    return (
        <fieldset className="grid min-w-0 gap-4">
            <legend className={hasReceiptAdjustments(adjustments) ? "mb-2 text-sm font-semibold" : "sr-only"}>
                {receiptAdjustmentsTitle}
            </legend>
            {receiptDiscount !== undefined ? (
                <div className="grid gap-2">
                    <Field className="gap-1.5" data-invalid={error?.field === "discount" || undefined}>
                        <FieldLabel htmlFor={`${id}-discount`}>Receipt discount</FieldLabel>
                        <Input id={`${id}-discount`} inputMode="decimal" variant="expense"
                            aria-invalid={error?.field === "discount" || undefined}
                            aria-describedby={error?.field === "discount" ? `${id}-discount-hint ${errorID}` : `${id}-discount-hint`}
                            onBlur={onFieldBlur}
                            value={receiptDiscount} onChange={event => onChange({ ...adjustments, receiptDiscount: event.target.value })} />
                        <p id={`${id}-discount-hint`} className="text-sm text-muted-foreground">Enter the discount as a positive amount.</p>
                        {error?.field === "discount" ? <FieldError id={errorID}>{error.message}</FieldError> : null}
                    </Field>
                    {!inline || receiptDiscount.trim() ? <Field className="gap-1.5" data-invalid={error?.field === "stage" || undefined}>
                        <FieldLabel htmlFor={`${id}-stage`}>Where the discount was applied</FieldLabel>
                        <select id={`${id}-stage`} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
                            aria-invalid={error?.field === "stage" || undefined}
                            aria-describedby={stageDescription}
                            onBlur={onFieldBlur}
                            value={receiptDiscountStage ?? ""} onChange={event => onChange({
                                ...adjustments, receiptDiscountStage: (event.target.value || undefined) as ReceiptDiscountStage | undefined,
                            })}>
                            <option value="" disabled={inline}>Choose from the receipt</option>
                            <option value="subtotal">Before tax</option>
                            <option value="total">After tax</option>
                            <option value="included">Already included in prices</option>
                        </select>
                        {showIncludedHint ? (
                            <p id={`${id}-included-hint`} className="text-sm text-muted-foreground">This discount is recorded for reference.</p>
                        ) : null}
                        {error?.field === "stage" ? <FieldError id={errorID}>{error.message}</FieldError> : null}
                    </Field> : null}
                    <Button type="button" variant="ghost" className="min-h-11 justify-self-start" data-remove-adjustment
                        onPointerDown={inline ? event => event.preventDefault() : undefined}
                        onClick={() => removeField("receiptDiscount")}>Remove discount</Button>
                </div>
            ) : null}
            {loyaltyRedemption !== undefined ? (
                <div className="grid gap-2">
                    <Field className="gap-1.5" data-invalid={error?.field === "redemption" || undefined}>
                        <FieldLabel htmlFor={`${id}-redemption`}>Loyalty redemption</FieldLabel>
                        <Input id={`${id}-redemption`} inputMode="decimal" variant="expense"
                            aria-invalid={error?.field === "redemption" || undefined} aria-describedby={error?.field === "redemption" ? errorID : undefined}
                            onBlur={onFieldBlur}
                            value={loyaltyRedemption} onChange={event => onChange({ ...adjustments, loyaltyRedemption: event.target.value })} />
                        {error?.field === "redemption" ? <FieldError id={errorID}>{error.message}</FieldError> : null}
                    </Field>
                    <div className="flex flex-wrap gap-2">
                        {showFullRedemption && printedTotal ? (
                            <Button type="button" variant="outline" className="min-h-11"
                                onClick={() => onChange({ ...adjustments, loyaltyRedemption: printedTotal })}>Redeem full total</Button>
                        ) : null}
                        <Button type="button" variant="ghost" className="min-h-11" data-remove-adjustment
                            onPointerDown={inline ? event => event.preventDefault() : undefined}
                            onClick={() => removeField("loyaltyRedemption")}>Remove redemption</Button>
                    </div>
                </div>
            ) : null}
            {receiptDiscount === undefined || loyaltyRedemption === undefined ? (
                <details className="text-sm" open={showAddChoices || undefined}>
                    <summary id={`${id}-add`} className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 text-primary">
                        <span aria-hidden="true">+</span> {addReceiptAdjustmentLabel}
                    </summary>
                    <div className="flex flex-wrap gap-2 pt-2">
                        {receiptDiscount === undefined ? <Button type="button" variant="outline" className="min-h-11"
                            onClick={event => addField("receiptDiscount", `${id}-discount`, event.currentTarget)}>Add receipt discount</Button> : null}
                        {loyaltyRedemption === undefined ? <Button type="button" variant="outline" className="min-h-11"
                            onClick={event => addField("loyaltyRedemption", `${id}-redemption`, event.currentTarget)}>Add loyalty redemption</Button> : null}
                    </div>
                </details>
            ) : null}
            {error && !error.field ? <FieldError>{error.message}</FieldError> : null}
        </fieldset>
    );
}

function describeAdjustmentError(values: ReceiptAdjustments, digits: number | null, purchaseTotal: string | undefined, hasAmount: boolean): AdjustmentError | undefined {
    if (digits !== null) {
        if (values.receiptDiscount !== undefined) {
            if ((decimalToUnits(values.receiptDiscount, digits) ?? 0n) <= 0n) {
                return { field: "discount", message: "Enter a valid discount greater than zero." };
            }
            if (!values.receiptDiscountStage) {
                return { field: "stage", message: "Choose where the discount was applied." };
            }
        }
        if (values.loyaltyRedemption !== undefined) {
            const redemption = decimalToUnits(values.loyaltyRedemption, digits);
            const limit = purchaseTotal === undefined ? null : decimalToUnits(purchaseTotal, digits);
            if (redemption === null) return { field: "redemption", message: "Enter a valid redemption amount." };
            if (limit !== null && redemption > limit) {
                return { field: "redemption", message: "Enter a redemption at or below the receipt total." };
            }
        }
    }
    return hasAmount ? { message: "Check the expense amount and make sure the adjustments fit the receipt total." } : undefined;
}

export function InlineReceiptAdjustments({ adjustments, amount, total, subtotal, currency, digits, pending, usesAdjustmentBase, discountClassificationBlocked = false, onChange }: {
    adjustments: ReceiptAdjustments;
    amount: string;
    total: string;
    subtotal: string;
    currency: string;
    digits: number | null;
    pending: boolean;
    usesAdjustmentBase: boolean;
    discountClassificationBlocked?: boolean;
    onChange: (values: ReceiptAdjustments) => void;
}) {
    const [showError, setShowError] = useState(false);
    const printed = printedReceiptTotal(total, adjustments.loyaltyRedemption, digits);
    const error: AdjustmentError | undefined = discountClassificationBlocked
        ? { field: "stage", message: `Check the discount and receipt amounts in ${currency} before changing the discount type.` }
        : pending && showError ? describeAdjustmentError(adjustments, digits,
            reviseReceiptAdjustments(amount, subtotal, {}, { ...adjustments, loyaltyRedemption: undefined }, digits)?.total,
            amount !== "",
        ) : undefined;

    return (
        <div className="grid gap-3">
            <ReceiptAdjustmentInputs inline adjustments={adjustments} onChange={next => {
                setShowError(false);
                onChange(next);
            }}
                error={error}
                onFieldBlur={event => {
                    if (pending && !event.relatedTarget?.hasAttribute("data-remove-adjustment")) setShowError(true);
                }} />
            {usesAdjustmentBase && amount === "" ? (
                <p className="text-sm text-muted-foreground">Enter the amount before adjustments above to calculate the total paid.</p>
            ) : null}
            {!pending && printed && adjustments.loyaltyRedemption && !/^0(?:\.0+)?$/.test(adjustments.loyaltyRedemption) &&
                adjustments.receiptDiscount !== undefined && adjustments.receiptDiscountStage !== "included" ? (
                <dl className="text-sm">
                    <AmountRow label="Receipt total">{receiptMoney(printed, currency, digits)}</AmountRow>
                </dl>
            ) : null}
        </div>
    );
}

export function ExpenseReceiptAdjustments({ adjustments, total, subtotal, tax, tip = "", currency, digits, pending, preview, onApply, onPendingChange }: {
    adjustments: ReceiptAdjustments;
    total: string;
    subtotal: string;
    tax: string;
    tip?: string;
    currency: string;
    digits: number | null;
    pending: ReceiptAdjustments | null;
    preview: ReturnType<typeof reviseReceiptAdjustments>;
    onApply: () => void;
    onPendingChange: (values: ReceiptAdjustments | null) => void;
}) {
    const [showError, setShowError] = useState(false);
    const active = hasReceiptAdjustments(adjustments);
    const id = useId();
    const taxUnits = digits === null ? null : decimalToUnits(tax || "0", digits);
    const tipUnits = digits === null ? null : decimalToUnits(tip || "0", digits);
    const charges = digits !== null && taxUnits !== null && tipUnits !== null ? unitsToDecimal(taxUnits + tipUnits, digits) : "";

    return (
        <div className="mt-3 grid gap-2">
            {active ? <ReceiptAmountRows heading="h2" showAdjustments={pending === null} adjustments={adjustments}
                total={total} subtotal={subtotal} tax={charges} currency={currency} digits={digits} /> : null}
            <Button type="button" variant="ghost" className="min-h-11 justify-self-start px-2"
                aria-expanded={pending !== null} aria-controls={id} onClick={() => {
                    setShowError(false);
                    onPendingChange(pending === null ? adjustments : null);
                }}>{pending !== null ? "Cancel adjustment edits" : active ? "Edit redemption or discount" : addReceiptAdjustmentLabel}</Button>
            <div id={id} hidden={pending === null}>
                {pending !== null ? (
                    <div className="grid gap-3 rounded-xl border border-border p-3">
                        <ReceiptAdjustmentInputs adjustments={pending} onChange={onPendingChange} showAddChoices />
                        <p className="text-sm" role="status">
                            {preview ? <>Out of pocket: <strong className="tabular-nums">{receiptMoney(preview.total, currency, digits)}</strong></> : null}
                        </p>
                        {showError && !preview ? <FieldError>Check the expense amount and enter valid adjustments that fit the total.</FieldError> : null}
                        <Button type="button" className="min-h-11 justify-self-start" onClick={() => {
                            if (!preview) {
                                setShowError(true);
                                return;
                            }
                            setShowError(false);
                            onApply();
                        }}>Apply adjustments</Button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
