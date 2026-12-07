package store

import (
	"database/sql"
	"time"

	"expense-tracker/backend/types"

	"github.com/shopspring/decimal"
)

const expenseSelectColumns = `
	id, description, group_id, create_by_user_id, pay_by_user_id,
	provider_name, exp_type_id, is_settled, sub_total, tax_fee_tip,
	total, currency, invoice_pic_url, create_time_utc, update_time_utc,
	expense_time_utc, allocation_mode, is_deleted, delete_time_utc,
	settle_time_utc, occurred_on, loyalty_redemption, receipt_discount, receipt_discount_stage`

const balanceSelectColumns = `
	id, sender_user_id, receiver_user_id, share, group_id,
	create_time_utc, is_outdated, update_time_utc, is_settled, settle_time_utc, currency`

const itemSelectColumns = `
	id,
	expense_id,
	COALESCE(description, name) AS resolved_description,
	CASE WHEN description IS NULL THEN amount ELSE quantity END AS resolved_quantity,
	CASE WHEN description IS NULL THEN NULLIF(unit, '') ELSE confirmed_unit END AS resolved_unit,
	CASE WHEN description IS NULL THEN unit_price ELSE confirmed_unit_price END AS resolved_unit_price,
	COALESCE(line_total, ROUND(amount * unit_price, 3)) AS resolved_line_total,
	ROW_NUMBER() OVER (ORDER BY position NULLS LAST, id) - 1 AS resolved_position`

const ledgerSelectColumns = `id, expense_id, lender_user_id, borrower_user_id, share, currency`

const qualifiedLedgerSelectColumns = `
	l.id, l.expense_id, l.lender_user_id, l.borrower_user_id, l.share, l.currency`

func scanExpense(rows *sql.Rows, expense *types.Expense, detailFields ...any) error {
	updateTime := sql.NullTime{}
	settleTime := sql.NullTime{}
	deleteTime := sql.NullTime{}
	occurredOn := sql.NullTime{}

	fields := []any{
		&expense.ID,
		&expense.Description,
		&expense.GroupID,
		&expense.CreateByUserID,
		&expense.PayByUserId,
		&expense.ProviderName,
		&expense.ExpenseTypeID,
		&expense.IsSettled,
		&expense.SubTotal,
		&expense.TaxFeeTip,
		&expense.Total,
		&expense.Currency,
		&expense.InvoicePicUrl,
		&expense.CreateTime,
		&updateTime,
		&expense.ExpenseTime,
		&expense.AllocationMode,
		&expense.IsDeleted,
		&deleteTime,
		&settleTime,
		&occurredOn, &expense.LoyaltyRedemption, &expense.ReceiptDiscount, &expense.ReceiptDiscountStage,
	}
	if err := rows.Scan(append(fields, detailFields...)...); err != nil {
		return err
	}

	expense.CreateTime = expense.CreateTime.UTC()
	expense.ExpenseTime = expense.ExpenseTime.UTC()
	if occurredOn.Valid {
		expense.OccurredOn = occurredOn.Time.Format(time.DateOnly)
	} else {
		expense.OccurredOn = expense.ExpenseTime.Format(time.DateOnly)
	}
	if updateTime.Valid {
		expense.UpdateTime = updateTime.Time.UTC()
	}
	if settleTime.Valid {
		expense.SettleTime = settleTime.Time.UTC()
	}
	if deleteTime.Valid {
		expense.DeleteTime = deleteTime.Time.UTC()
	}
	return nil
}

func scanRowIntoItem(rows *sql.Rows) (*types.Item, error) {
	item := new(types.Item)
	quantity := sql.NullString{}
	unit := sql.NullString{}
	unitPrice := sql.NullString{}

	err := rows.Scan(
		&item.ID,
		&item.ExpenseID,
		&item.Description,
		&quantity,
		&unit,
		&unitPrice,
		&item.LineTotal,
		&item.Position,
	)
	if err != nil {
		return nil, err
	}
	if quantity.Valid {
		value, err := decimal.NewFromString(quantity.String)
		if err != nil {
			return nil, err
		}
		item.Quantity = &value
	}
	if unit.Valid {
		item.Unit = &unit.String
	}
	if unitPrice.Valid {
		value, err := decimal.NewFromString(unitPrice.String)
		if err != nil {
			return nil, err
		}
		item.UnitPrice = &value
	}
	return item, err
}

func scanRowIntoLedger(rows *sql.Rows) (*types.Ledger, error) {
	ledger := new(types.Ledger)

	err := rows.Scan(
		&ledger.ID,
		&ledger.ExpenseID,
		&ledger.LenderUserID,
		&ledger.BorrowerUesrID,
		&ledger.Share,
		&ledger.Currency,
	)
	if err != nil {
		return nil, err
	}
	return ledger, err
}
