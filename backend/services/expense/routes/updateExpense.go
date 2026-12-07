package expense

import (
	"errors"
	"expense-tracker/backend/services/middleware/extractors"
	"expense-tracker/backend/types"
	"expense-tracker/backend/utils"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func (h *Handler) handleUpdateExpense(c *gin.Context) {
	actorID, err := uuid.Parse(c.GetString("userID"))
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}

	expense, err := extractors.GetExpenseFromStore(c)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}

	payload, err := extractors.GetExpenseUpdatePayload(c)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}
	if payload.GroupID != expense.GroupID {
		utils.WriteError(c, http.StatusNotFound, types.ErrExpenseNotExist)
		return
	}
	if payload.OccurredOn != nil {
		occurredOn, err := validateOccurredOn(*payload.OccurredOn)
		if err != nil {
			utils.WriteError(c, http.StatusBadRequest, err)
			return
		}
		expense.OccurredOn = occurredOn
	}

	payerID, err := uuid.Parse(payload.PayByUserId)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}
	if err := h.validateGroupParticipants(expense.GroupID, payerID); err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}

	items, err := normalizeUpdateItems(expense.ID, payload.Items)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}
	allocations, err := parseExpenseAllocationPayload(expense.ID, payload.Allocation)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}

	updatedExpense := *expense
	updatedExpense.Description = payload.Description
	updatedExpense.PayByUserId = payerID
	updatedExpense.ExpenseTypeID = payload.ExpenseTypeID
	updatedExpense.ProviderName = payload.ProviderName
	if payload.ClearLoyaltyRedemption && payload.LoyaltyRedemption != nil ||
		payload.ClearReceiptDiscount && (payload.ReceiptDiscount != nil || payload.ReceiptDiscountStage != "") ||
		payload.ReceiptDiscount == nil && payload.ReceiptDiscountStage != "" {
		utils.WriteError(c, http.StatusBadRequest, types.ErrInvalidMoney)
		return
	}
	updatedExpense.SubTotal = payload.SubTotal
	updatedExpense.TaxFeeTip = payload.TaxFeeTip
	updatedExpense.Total = payload.Total
	updatedExpense.Currency = payload.Currency
	if updatedExpense.Currency == "" {
		updatedExpense.Currency = expense.Currency
	}
	updatedExpense.InvoicePicUrl = payload.InvoicePicUrl
	updatedExpense.AllocationMode = payload.Allocation.Mode
	updatedExpense.OccurredOn = expense.OccurredOn

	err = h.store.RunInTransaction(func(store types.ExpenseTransactionStore) error {
		groupCurrency, err := lockExpenseCurrency(store, expense.GroupID.String(), updatedExpense.Currency, updatedExpense.Currency == expense.Currency)
		if err != nil {
			return err
		}
		if groupCurrency != updatedExpense.Currency {
			return types.ErrCurrencyMismatch
		}
		current, err := store.GetExpenseByID(expense.ID.String())
		if err != nil {
			return err
		}
		if current == nil || current.IsDeleted {
			return types.ErrExpenseNotExist
		}
		switch {
		case payload.ClearLoyaltyRedemption:
			updatedExpense.LoyaltyRedemption = nil
		case payload.LoyaltyRedemption != nil:
			updatedExpense.LoyaltyRedemption = payload.LoyaltyRedemption
		default:
			updatedExpense.LoyaltyRedemption = current.LoyaltyRedemption
		}
		switch {
		case payload.ClearReceiptDiscount:
			updatedExpense.ReceiptDiscount = nil
			updatedExpense.ReceiptDiscountStage = ""
		case payload.ReceiptDiscount != nil:
			updatedExpense.ReceiptDiscount = payload.ReceiptDiscount
			updatedExpense.ReceiptDiscountStage = payload.ReceiptDiscountStage
		default:
			updatedExpense.ReceiptDiscount = current.ReceiptDiscount
			updatedExpense.ReceiptDiscountStage = current.ReceiptDiscountStage
		}
		if err := store.CheckGroupParticipants(expense.GroupID.String(), expenseParticipantIDs(actorID, updatedExpense, allocations)); err != nil {
			return err
		}
		amountDigits, err := validateExpenseMoney(store, updatedExpense, items)
		if err != nil {
			return err
		}
		if err := validateCategoryBreakdown(updatedExpense, payload.CategoryBreakdown, amountDigits); err != nil {
			return err
		}
		if payload.CategoryBreakdown == nil {
			existing, err := store.GetCategoryBreakdownsByExpenseIDs([]string{expense.ID.String()})
			if err != nil {
				return err
			}
			if len(existing[expense.ID.String()]) > 0 {
				return types.ErrCategoryBreakdownRequired
			}
		}
		ledgers, err := deriveExpenseLedgers(updatedExpense, allocations, amountDigits)
		if err != nil {
			return err
		}
		if err := store.ClearItemPositions(expense.ID); err != nil {
			return err
		}
		itemIDs := make([]uuid.UUID, 0, len(items))
		for index, item := range items {
			itemIDs = append(itemIDs, item.ID)
			if payload.Items[index].ID == uuid.Nil {
				if err := store.CreateItem(item); err != nil {
					return err
				}
				continue
			}
			if err := store.UpdateItem(item); err != nil {
				return err
			}
		}
		if err := store.DeleteItemsNotIn(expense.ID, itemIDs); err != nil {
			return err
		}

		if err := store.UpdateExpense(updatedExpense); err != nil {
			return err
		}
		if payload.CategoryBreakdown != nil {
			if err := store.ReplaceExpenseCategoryBreakdown(expense.ID, payload.CategoryBreakdown); err != nil {
				return err
			}
		}
		if err := store.ReconcileExpenseAllocationState(expense.ID, payerID, allocations, ledgers); err != nil {
			return err
		}
		return h.updateBalanceWithStore(store, expense.GroupID.String())
	})
	if err != nil {
		if writeBalanceLedgerConflict(c, err) {
			return
		}
		if errors.Is(err, types.ErrExpenseNotExist) || errors.Is(err, types.ErrItemNotExist) || errors.Is(err, types.ErrLedgerNotExist) {
			utils.WriteError(c, http.StatusNotFound, err)
			return
		}
		if errors.Is(err, types.ErrInvalidCategoryBreakdown) || errors.Is(err, types.ErrCategoryBreakdownRequired) || errors.Is(err, types.ErrInvalidMoney) || errors.Is(err, types.ErrInvalidAction) || errors.Is(err, types.ErrUnsupportedCurrency) || errors.Is(err, types.ErrCurrencyDisabled) || errors.Is(err, types.ErrCurrencyMismatch) || errors.Is(err, types.ErrGroupParticipantNotAllowed) {
			utils.WriteError(c, http.StatusBadRequest, err)
			return
		}
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}

	utils.WriteJSON(c, http.StatusCreated, nil)
}
