import { FieldError } from "@/components/ui/field";
import type { OCRField, ReceiptAdjustments } from "@/types/ocr";
import { hasReceiptAdjustments, receiptMoney } from "@/lib/receiptDraft";
import { ReceiptAdjustmentInputs, ReceiptAmountRows } from "./ReceiptAdjustments";

export default function ReceiptRedemptionReview({
    note, redemptionConflict, discountConflict, printedRedemption, printedDiscount,
    printedTotal, adjustments, net, subtotal, tax, currency, digits, adjustmentError, onChange,
}: {
    note?: string;
    redemptionConflict?: boolean;
    discountConflict?: boolean;
    printedRedemption?: OCRField;
    printedDiscount?: OCRField;
    printedTotal: string;
    adjustments: ReceiptAdjustments;
    net?: string | null;
    subtotal: string;
    tax: string;
    currency: string;
    digits: number | null;
    adjustmentError?: string | null;
    onChange: (values: ReceiptAdjustments) => void;
}) {
    const active = hasReceiptAdjustments(adjustments);
    return (
        <div className="mt-4 grid gap-3">
            {note ? <p className="whitespace-pre-wrap wrap-anywhere text-sm text-muted-foreground">Scan note: {note}</p> : null}
            {printedDiscount ? (
                <p className="text-sm text-muted-foreground">Printed receipt discount: {printedDiscount.value ? receiptMoney(printedDiscount.value, currency, digits) : "Unreadable"}</p>
            ) : null}
            {printedRedemption ? (
                <p className="text-sm text-muted-foreground">Printed loyalty redemption: {printedRedemption.value ? receiptMoney(printedRedemption.value, currency, digits) : "Unreadable"}</p>
            ) : null}
            {note && discountConflict ? (
                <FieldError>The scan note conflicts with the printed discount. Confirm the amount to use.</FieldError>
            ) : null}
            {note && redemptionConflict ? (
                <FieldError>The scan note conflicts with the printed redemption. Confirm the amount to use.</FieldError>
            ) : null}
            <ReceiptAdjustmentInputs adjustments={adjustments} onChange={onChange} printedTotal={printedTotal} showFullRedemption />
            {active && net != null && !adjustmentError ? (
                <div className="grid gap-3 border-t border-border pt-3">
                    <ReceiptAmountRows adjustments={adjustments} total={net} subtotal={subtotal} tax={tax} currency={currency} digits={digits} />
                    <p className="text-sm font-semibold tabular-nums" role="status">{`Out of pocket: ${receiptMoney(net, currency, digits)}`}</p>
                </div>
            ) : null}
            {adjustments.loyaltyRedemption !== undefined && net == null ? (
                <p className="text-sm text-destructive">Enter a redemption between zero and the printed total.</p>
            ) : null}
            {adjustmentError ? <FieldError>{adjustmentError}</FieldError> : null}
        </div>
    );
}
