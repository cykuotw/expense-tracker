package expense

import (
	"expense-tracker/backend/services/middleware/extractors"
	"expense-tracker/backend/types"
	"expense-tracker/backend/utils"
	"net/http"

	"github.com/gin-gonic/gin"
)

func (h *Handler) handleGetExpenseDetail(c *gin.Context) {
	response, err := h.expenseDetailResponse(c, nil)
	if err != nil {
		utils.WriteError(c, http.StatusInternalServerError, err)
		return
	}

	utils.WriteJSON(c, http.StatusOK, response)
}

func (h *Handler) expenseDetailResponse(c *gin.Context, expenseTypes []*types.ExpenseType) (types.ExpenseResponse, error) {
	// get expense id from param
	// check expense id exist and get group id
	expenseID := c.Param("expenseId")
	userID := c.GetString("userID")

	expense, err := extractors.GetExpenseFromStore(c)
	if err != nil {
		return types.ExpenseResponse{}, err
	}

	user, err := h.userStore.GetUserByID(expense.CreateByUserID.String())
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	items, err := h.store.GetItemsByExpenseID(expenseID)
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	itemRsp := make([]types.ItemResponse, 0, len(items))
	for _, it := range items {
		item := types.ItemResponse{
			ItemID: it.ID, Description: it.Description, Quantity: it.Quantity,
			Unit: it.Unit, UnitPrice: it.UnitPrice, LineTotal: it.LineTotal,
			Position: it.Position, ItemName: it.Description, ItemSubTotal: it.LineTotal,
		}
		itemRsp = append(itemRsp, item)
	}
	ledgers, err := h.store.GetLedgersByExpenseID(expenseID)
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	allocations, err := h.store.GetExpenseAllocationsByExpenseID(expenseID)
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	allocationResponse := types.ExpenseAllocationPayload{
		Mode:         expense.AllocationMode,
		Participants: make([]types.ExpenseAllocationParticipantPayload, 0, len(allocations)),
	}
	for _, allocation := range allocations {
		allocationResponse.Participants = append(
			allocationResponse.Participants,
			types.ExpenseAllocationParticipantPayload{
				UserID:                allocation.UserID.String(),
				Amount:                allocation.Amount,
				PercentageBasisPoints: allocation.PercentageBasisPoints,
			},
		)
	}
	userIDs := make([]string, 0, len(ledgers)*2)
	for _, ledger := range ledgers {
		userIDs = append(userIDs, ledger.LenderUserID.String(), ledger.BorrowerUesrID.String())
	}
	usernames, err := usernamesByIDs(h.userStore, userIDs)
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	ledgerRsp := make([]types.LedgerResponse, 0, len(ledgers))
	for _, led := range ledgers {
		ledger := types.LedgerResponse{
			ID:               led.ID.String(),
			LenderUserId:     led.LenderUserID.String(),
			LenderUsername:   usernames[led.LenderUserID.String()],
			BorrowerUserId:   led.BorrowerUesrID.String(),
			BorrowerUsername: usernames[led.BorrowerUesrID.String()],
			Share:            led.Share,
			Currency:         led.Currency,
		}
		ledgerRsp = append(ledgerRsp, ledger)
	}
	if expenseTypes == nil {
		expenseTypes, err = h.store.GetExpenseType()
		if err != nil {
			return types.ExpenseResponse{}, err
		}
	}
	expenseType := ""
	expenseCategory := ""
	for _, item := range expenseTypes {
		if item.ID != expense.ExpenseTypeID {
			continue
		}
		expenseType = item.Name
		expenseCategory = item.Category
		break
	}
	receipt, err := h.store.GetExpenseReceiptByRole(expense.ID, "candidate")
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	if receipt == nil {
		receipt, err = h.store.GetExpenseReceiptByRole(expense.ID, "current")
		if err != nil {
			return types.ExpenseResponse{}, err
		}
	}
	if receipt == nil {
		cleanups, err := h.store.ListExpenseReceiptsForCleanup(expense.ID)
		if err != nil {
			return types.ExpenseResponse{}, err
		}
		if len(cleanups) > 0 {
			receipt = &cleanups[0]
		}
	}
	groupActive := true
	if lifecycleStore, ok := h.groupStore.(types.GroupLifecycleStore); ok {
		lifecycle, err := lifecycleStore.GetGroupLifecycle(expense.GroupID.String(), userID)
		if err != nil {
			return types.ExpenseResponse{}, err
		}
		groupActive = lifecycle.IsActive
	}
	breakdowns, err := h.store.GetCategoryBreakdownsByExpenseIDs([]string{expenseID})
	if err != nil {
		return types.ExpenseResponse{}, err
	}
	var scan *types.ReceiptScanSummary
	if expense.OCRRequestID != nil {
		scan = &types.ReceiptScanSummary{Note: expense.ReceiptScanNote, EstimatedCostUSD: expense.EstimatedScanCostUSD}
	}
	return types.ExpenseResponse{
		ReceiptScan:          scan,
		CategoryBreakdown:    effectiveCategoryBreakdown(expense, breakdowns[expenseID], &types.ExpenseType{Name: expenseType, Category: expenseCategory}),
		GroupIsActive:        groupActive,
		ID:                   expense.ID,
		Description:          expense.Description,
		ProviderName:         expense.ProviderName,
		CreatedByUserID:      expense.CreateByUserID,
		CreatedByUsername:    user.DisplayName(),
		ExpenseTypeId:        expense.ExpenseTypeID,
		ExpenseType:          expenseType,
		ExpenseCategory:      expenseCategory,
		LoyaltyRedemption:    expense.LoyaltyRedemption,
		ReceiptDiscount:      expense.ReceiptDiscount,
		ReceiptDiscountStage: expense.ReceiptDiscountStage,
		SubTotal:             expense.SubTotal,
		TaxFeeTip:            expense.TaxFeeTip,
		Total:                expense.Total,
		Currency:             expense.Currency,
		ExpenseTime:          expense.ExpenseTime,
		OccurredOn:           expense.OccurredOn,
		CurrentUser:          userID,
		InvoicePicUrl:        expense.InvoicePicUrl,
		GroupId:              expense.GroupID.String(),
		Items:                itemRsp,
		Ledgers:              ledgerRsp,
		Allocation:           allocationResponse,
		Receipt:              receiptSummary(receipt),
	}, nil
}
