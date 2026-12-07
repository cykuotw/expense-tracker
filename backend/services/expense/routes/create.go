package expense

import (
	"bytes"
	"errors"
	"expense-tracker/backend/services/middleware/extractors"
	"expense-tracker/backend/services/ocr"
	"expense-tracker/backend/types"
	"expense-tracker/backend/utils"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

var errInvalidConfirmedScan = errors.New("invalid confirmed receipt scan")

func (h *Handler) handleCreateExpense(c *gin.Context) {
	userID := c.GetString("userID")
	payload, err := extractors.GetExpensePayload(c)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}
	key, err := uuid.Parse(c.GetHeader("Idempotency-Key"))
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, types.ErrInvalidIdempotencyKey)
		return
	}
	occurredOn, err := resolveCreateOccurredOn(payload.OccurredOn, time.Now())
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}

	// create expense
	expenseID := uuid.New()
	groupID, err := uuid.Parse(payload.GroupID)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}
	creatorID, err := uuid.Parse(userID)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}
	payerID, err := uuid.Parse(payload.PayByUserId)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}
	if err := h.validateGroupParticipants(groupID, payerID); err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}
	expTypeID, err := uuid.Parse(payload.ExpenseTypeID)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}
	expense := types.Expense{
		ID:                   expenseID,
		CategoryBreakdown:    payload.CategoryBreakdown,
		Description:          payload.Description,
		GroupID:              groupID,
		CreateByUserID:       creatorID,
		PayByUserId:          payerID,
		ExpenseTypeID:        expTypeID,
		ProviderName:         payload.ProviderName,
		IsSettled:            false,
		LoyaltyRedemption:    payload.LoyaltyRedemption,
		ReceiptDiscount:      payload.ReceiptDiscount,
		ReceiptDiscountStage: payload.ReceiptDiscountStage,
		SubTotal:             payload.SubTotal,
		TaxFeeTip:            payload.TaxFeeTip,
		Total:                payload.Total,
		Currency:             payload.Currency,
		InvoicePicUrl:        payload.InvoicePicUrl,
		AllocationMode:       payload.Allocation.Mode,
		OccurredOn:           occurredOn,
	}
	if scan := payload.ReceiptScan; scan != nil {
		expense.OCRRequestID = &scan.RequestID
		expense.ReceiptScanNote = scan.Note
	}
	allocations, err := parseExpenseAllocationPayload(expenseID, payload.Allocation)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}

	items, err := normalizeCreateItems(expenseID, payload.Items)
	if err != nil {
		utils.WriteError(c, http.StatusBadRequest, err)
		return
	}

	existingAttempt, err := h.store.GetExpenseCreateIdempotency(creatorID, key)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}
	var pendingReceipt *types.ExpenseReceipt
	if existingAttempt == nil {
		pendingReceipt, err = h.prepareReceipt(c.Request.Context(), payload.Receipt, userID, expenseID, key)
		if err != nil {
			if errors.Is(err, errReceiptChoiceInvalid) {
				utils.WriteError(c, http.StatusBadRequest, err)
				return
			}
			if errors.Is(err, errReceiptUnavailable) {
				utils.WriteError(c, http.StatusServiceUnavailable, err)
				return
			}
			utils.WriteError(c, http.StatusServiceUnavailable, err)
			return
		}
	}

	resultExpenseID := expenseID

	err = h.store.RunInTransaction(func(store types.ExpenseTransactionStore) error {
		groupCurrency, err := lockExpenseCurrency(store, payload.GroupID, payload.Currency, false)
		if err != nil {
			return err
		}
		expense.Currency = groupCurrency
		if err := store.CheckGroupParticipants(payload.GroupID, expenseParticipantIDs(creatorID, expense, allocations)); err != nil {
			return err
		}
		amountDigits, err := validateExpenseMoney(store, expense, items)
		if err != nil {
			return err
		}
		if err := validateCategoryBreakdown(expense, payload.CategoryBreakdown, amountDigits); err != nil {
			return err
		}
		ledgers, err := deriveExpenseLedgers(expense, allocations, amountDigits)
		if err != nil {
			return err
		}

		fingerprint, err := expenseCreateFingerprint(expense, items, allocations, payload.OccurredOn, payload.Receipt)
		if err != nil {
			return err
		}
		existing, claimed, err := store.ClaimExpenseCreateIdempotency(types.ExpenseCreateIdempotency{
			CreatorUserID: creatorID, Key: key, RequestFingerprint: fingerprint, ExpenseID: expenseID,
		})
		if err != nil {
			return err
		}
		if !claimed {
			if !bytes.Equal(existing.RequestFingerprint, fingerprint) {
				return types.ErrIdempotencyKeyConflict
			}
			resultExpenseID = existing.ExpenseID
			return nil
		}
		if scan := payload.ReceiptScan; scan != nil && !ocr.VerifyScanProof(h.receiptSecret, userID, scan.RequestID, scan.Note, scan.Proof) {
			return errInvalidConfirmedScan
		}
		if err := store.CreateExpense(expense); err != nil {
			return err
		}
		if len(payload.CategoryBreakdown) > 0 {
			if err := store.ReplaceExpenseCategoryBreakdown(expenseID, payload.CategoryBreakdown); err != nil {
				return err
			}
		}
		if pendingReceipt != nil {
			if err := store.CreateExpenseReceipt(*pendingReceipt); err != nil {
				return err
			}
		}
		for _, item := range items {
			if err := store.CreateItem(item); err != nil {
				return err
			}
		}
		for _, allocation := range allocations {
			if err := store.CreateExpenseAllocation(allocation); err != nil {
				return err
			}
		}
		for _, ledger := range ledgers {
			if err := store.CreateLedger(ledger); err != nil {
				return err
			}
		}

		return h.updateBalanceWithStore(store, payload.GroupID)
	})
	if err != nil {
		if writeBalanceLedgerConflict(c, err) {
			return
		}
		if errors.Is(err, types.ErrIdempotencyKeyConflict) {
			utils.WriteError(c, http.StatusConflict, err)
			return
		}
		if errors.Is(err, errInvalidConfirmedScan) || errors.Is(err, types.ErrInvalidCategoryBreakdown) || errors.Is(err, types.ErrCurrencyMismatch) {
			utils.WriteError(c, http.StatusBadRequest, err)
			return
		}
		if errors.Is(err, types.ErrInvalidMoney) || errors.Is(err, types.ErrInvalidAction) || errors.Is(err, types.ErrUnsupportedCurrency) || errors.Is(err, types.ErrCurrencyDisabled) || errors.Is(err, types.ErrGroupParticipantNotAllowed) {
			utils.WriteError(c, http.StatusBadRequest, err)
			return
		}
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}

	if payload.Receipt != nil && payload.Receipt.Keep {
		record, err := h.store.GetExpenseReceiptByRequest(resultExpenseID, key)
		if err != nil || record == nil {
			utils.WriteError(c, http.StatusInternalServerError, errReceiptObjectMissing)
			return
		}
		result, err := h.reconcileReceipt(c.Request.Context(), record.ID)
		if err != nil {
			utils.WriteError(c, http.StatusServiceUnavailable, err)
			return
		}
		status := http.StatusCreated
		if result.Status == "pending" {
			status = http.StatusAccepted
		}
		utils.WriteJSON(c, status, gin.H{"expenseId": resultExpenseID.String(), "receipt": receiptSummary(result)})
		return
	}
	utils.WriteJSON(c, http.StatusCreated, map[string]string{"expenseId": resultExpenseID.String()})
}
