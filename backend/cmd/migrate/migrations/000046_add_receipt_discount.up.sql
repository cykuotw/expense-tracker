ALTER TABLE expense
    ADD COLUMN receipt_discount NUMERIC,
    ADD COLUMN receipt_discount_stage TEXT NOT NULL DEFAULT '',
    DROP CONSTRAINT expense_loyalty_redemption_amounts,
    ADD CONSTRAINT expense_receipt_discount_amounts CHECK (
        (receipt_discount IS NULL AND receipt_discount_stage = '') OR (
            receipt_discount IS NOT NULL AND receipt_discount > 0
            AND receipt_discount_stage IN ('subtotal', 'total', 'included')
        )
    ) NOT VALID,
    ADD CONSTRAINT expense_receipt_adjustment_totals CHECK (
        (loyalty_redemption IS NULL AND receipt_discount IS NULL) OR (
            COALESCE(loyalty_redemption, 0) >= 0 AND total >= 0
            AND sub_total + tax_fee_tip
                - CASE WHEN receipt_discount_stage = 'total' THEN receipt_discount ELSE 0 END > 0
            AND total = sub_total + tax_fee_tip - COALESCE(loyalty_redemption, 0)
                - CASE WHEN receipt_discount_stage = 'total' THEN receipt_discount ELSE 0 END
        )
    ) NOT VALID;
