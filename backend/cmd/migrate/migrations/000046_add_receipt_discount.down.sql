LOCK TABLE expense IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM expense WHERE receipt_discount IS NOT NULL) THEN
        RAISE EXCEPTION 'Remove or migrate saved receipt discounts before reversing this migration';
    END IF;
END
$$;

ALTER TABLE expense
    DROP CONSTRAINT expense_receipt_adjustment_totals,
    DROP CONSTRAINT expense_receipt_discount_amounts,
    DROP COLUMN receipt_discount,
    DROP COLUMN receipt_discount_stage,
    ADD CONSTRAINT expense_loyalty_redemption_amounts CHECK (
        loyalty_redemption IS NULL OR (
            loyalty_redemption >= 0 AND total >= 0
            AND sub_total + tax_fee_tip > 0
            AND total = sub_total + tax_fee_tip - loyalty_redemption
        )
    ) NOT VALID;
