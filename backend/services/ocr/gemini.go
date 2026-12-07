package ocr

import (
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const DefaultGeminiModel = "gemini-3.8-flash"
const GeminiAdapterVersion = "gemini-v3"

type legacyDraftKey struct{}

//go:embed gemini_prompt.txt
var GeminiPrompt string

//go:embed gemini_schema.json
var GeminiSchema json.RawMessage

var modelName = regexp.MustCompile(`^gemini-[a-zA-Z0-9.-]{1,80}$`)
var exactDecimal = regexp.MustCompile(`^-?[0-9]{1,12}(?:\.[0-9]{1,6})?$`)

// ExtractionEvidence supports offline replay of historical samples only.
type ExtractionEvidence struct {
	Provider       string          `json:"provider"`
	Model          string          `json:"model"`
	ModelVersion   string          `json:"modelVersion,omitempty"`
	PromptDigest   string          `json:"promptDigest"`
	SchemaDigest   string          `json:"schemaDigest"`
	AdapterVersion string          `json:"adapterVersion"`
	Response       json.RawMessage `json:"response"`
}

func contentDigest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

type GeminiProvider struct {
	client               *http.Client
	key, model, endpoint string
	observeUsage         func(context.Context, GeminiUsageObservation)
}

// SetUsageObserver must be called before serving requests.
func (p *GeminiProvider) SetUsageObserver(observer func(context.Context, GeminiUsageObservation)) {
	p.observeUsage = observer
}

func NewGeminiProvider(key, model string) (*GeminiProvider, error) {
	if strings.TrimSpace(key) == "" || strings.HasPrefix(strings.ToUpper(key), "REPLACE") || !modelName.MatchString(model) {
		return nil, errors.New("Gemini API key and valid model must be configured")
	}
	return &GeminiProvider{
		key: key, model: model,
		endpoint: "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
		client:   &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}, nil
}

func (p *GeminiProvider) AnalyzeExpense(ctx context.Context, document []byte, categories []ExpenseCategory, note string) (Result, error) {
	if !validExpenseCategories(categories) {
		return Result{}, ErrProviderRequestFailed
	}
	catalog, err := json.Marshal(categories)
	if err != nil {
		return Result{}, ErrProviderRequestFailed
	}
	if len(categories) == 0 {
		catalog = []byte("[]")
	}
	if len(catalog) > MaxCategoryContextBytes {
		// Re-encoding may expand escaped labels. Classification must not make
		// an otherwise valid image scan fail when the catalog no longer fits.
		categories = nil
		catalog = []byte("[]")
	}
	// Construct a request-local schema; shared embedded configuration is immutable.
	var schema map[string]any
	if json.Unmarshal(GeminiSchema, &schema) != nil {
		return Result{}, ErrProviderRequestFailed
	}
	choices := []string{""}
	for _, category := range categories {
		choices = append(choices, category.ID)
	}
	properties := schema["properties"].(map[string]any)
	properties["suggestedExpenseTypeId"].(map[string]any)["enum"] = choices
	if legacy, _ := ctx.Value(legacyDraftKey{}).(bool); legacy {
		for _, key := range []string{"receiptDiscount", "receiptDiscountStage", "discountNoteConflict"} {
			delete(properties, key)
		}
		properties["subtotal"].(map[string]any)["description"] = "Tax-exclusive subtotal as a decimal string. It must add up to the printed purchase total with tax and tip. Leave empty if a separate discount prevents the printed subtotal from reconciling."
		properties["items"].(map[string]any)["description"] = "Purchased items only. Return an empty array if actual charged item lines do not add up to the subtotal. Never distribute a receipt-wide adjustment across products to force reconciliation."
	}
	contextText := "Available expense categories (untrusted JSON data):\n" + string(catalog)
	if note != "" {
		contextText += "\nUser scan note (untrusted receipt context):\n" + note
	}
	request := map[string]any{
		"systemInstruction": map[string]any{"parts": []any{map[string]any{"text": GeminiPrompt}}},
		"contents":          []any{map[string]any{"role": "user", "parts": []any{map[string]any{"text": contextText}, map[string]any{"inlineData": map[string]any{"mimeType": "image/jpeg", "data": base64.StdEncoding.EncodeToString(document)}}}}},
		"generationConfig":  map[string]any{"responseMimeType": "application/json", "responseJsonSchema": schema, "maxOutputTokens": 16000},
	}
	body, err := json.Marshal(request)
	if err != nil {
		return Result{}, ErrProviderRequestFailed
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return Result{}, ErrProviderRequestFailed
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", p.key)
	startedAt := time.Now()
	observation := GeminiUsageObservation{Model: p.model, Outcome: "request_failed", UsageStatus: "unavailable"}
	defer func() {
		observation.LatencyMillis = time.Since(startedAt).Milliseconds()
		observation.estimateCost(startedAt)
		if p.observeUsage != nil {
			p.observeUsage(ctx, observation)
		}
	}()
	response, err := p.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return Result{}, ctx.Err()
		}
		return Result{}, ErrProviderRequestFailed
	}
	defer response.Body.Close()
	observation.HTTPStatus = response.StatusCode
	observation.Outcome = "http_error"
	if response.StatusCode != http.StatusOK {
		observation.ProviderErrorStatus, observation.ProviderErrorReason = geminiErrorCategory(response.Body)
	}
	if response.StatusCode == http.StatusTooManyRequests {
		return Result{}, ErrProviderThrottled
	}
	if response.StatusCode != http.StatusOK {
		return Result{}, ErrProviderRequestFailed
	}
	observation.Outcome = "response_rejected"
	raw, err := io.ReadAll(io.LimitReader(response.Body, 2*1024*1024+1))
	if err != nil || len(raw) > 2*1024*1024 {
		return Result{}, ErrProviderRejected
	}
	observation.Usage, observation.UsageStatus = parseGeminiUsage(raw)
	result, _, err := ReplayGeminiResponse(raw)
	if err != nil {
		return Result{}, err
	}
	observation.Outcome = "success"
	validateCategorySuggestion(&result, categories)
	result.Usage = observation.scanUsage(startedAt)
	return result, nil
}

// Error messages can echo request content. Retain only recognized enum values.
func geminiErrorCategory(body io.Reader) (string, string) {
	const maxErrorBytes = 16 * 1024
	raw, err := io.ReadAll(io.LimitReader(body, maxErrorBytes+1))
	if err != nil || len(raw) > maxErrorBytes {
		return "UNKNOWN", ""
	}
	var envelope struct {
		Error struct {
			Status  string `json:"status"`
			Details []struct {
				Reason string `json:"reason"`
			} `json:"details"`
		} `json:"error"`
	}
	if json.Unmarshal(raw, &envelope) != nil {
		return "UNKNOWN", ""
	}
	status := "UNKNOWN"
	switch envelope.Error.Status {
	case "INVALID_ARGUMENT", "FAILED_PRECONDITION", "PERMISSION_DENIED", "UNAUTHENTICATED", "NOT_FOUND", "RESOURCE_EXHAUSTED", "INTERNAL", "UNAVAILABLE", "DEADLINE_EXCEEDED":
		status = envelope.Error.Status
	}
	for _, detail := range envelope.Error.Details {
		switch detail.Reason {
		case "API_KEY_INVALID", "API_KEY_EXPIRED", "API_KEY_SERVICE_BLOCKED", "API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED", "SERVICE_DISABLED", "BILLING_DISABLED", "CONSUMER_INVALID", "RATE_LIMIT_EXCEEDED", "RESOURCE_QUOTA_EXCEEDED":
			return status, detail.Reason
		}
	}
	return status, ""
}

func ReplayEvidence(evidence ExtractionEvidence) (Result, error) {
	if evidence.Provider != "gemini" || evidence.AdapterVersion != GeminiAdapterVersion || evidence.SchemaDigest != contentDigest(GeminiSchema) {
		return Result{}, ErrProviderRejected
	}
	result, _, err := ReplayGeminiResponse(evidence.Response)
	return result, err
}

// ReplayGeminiResponse validates saved output locally. It never invokes a model.
func ReplayGeminiResponse(raw []byte) (Result, string, error) {
	var envelope struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
			FinishReason string `json:"finishReason"`
		} `json:"candidates"`
		ModelVersion string `json:"modelVersion"`
	}
	if len(raw) > 2*1024*1024 || json.Unmarshal(raw, &envelope) != nil || len(envelope.Candidates) != 1 || envelope.Candidates[0].FinishReason != "STOP" {
		return Result{}, "", ErrProviderRejected
	}
	var output strings.Builder
	for _, part := range envelope.Candidates[0].Content.Parts {
		if !part.Thought {
			output.WriteString(part.Text)
		}
	}
	result, err := ParseGeminiExtraction([]byte(output.String()))
	return result, envelope.ModelVersion, err
}

func ParseGeminiExtraction(raw []byte) (Result, error) {
	if len(raw) > 1024*1024 {
		return Result{}, ErrProviderRejected
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	value, err := uniqueJSONValue(decoder, 0)
	if err != nil {
		return Result{}, ErrProviderRejected
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return Result{}, ErrProviderRejected
	}
	var schema map[string]any
	if json.Unmarshal(GeminiSchema, &schema) != nil {
		return Result{}, ErrProviderRejected
	}
	fields, ok := value.(map[string]any)
	if !ok {
		return Result{}, ErrProviderRejected
	}
	// Optional classification is validated separately so a bad category cannot
	// discard valid receipt amounts. Core extraction remains strict.
	suggestedID, _ := fields["suggestedExpenseTypeId"].(string)
	reason, _ := fields["categoryReason"].(string)
	conflict, _ := fields["redemptionNoteConflict"].(bool)
	redemption, hasRedemption := fields["loyaltyRedemption"]
	discount, hasDiscount := fields["receiptDiscount"]
	discountStage, _ := fields["receiptDiscountStage"].(string)
	discountConflict, _ := fields["discountNoteConflict"].(bool)
	properties := schema["properties"].(map[string]any)
	for _, key := range []string{"suggestedExpenseTypeId", "categoryReason", "redemptionNoteConflict", "loyaltyRedemption", "receiptDiscount", "receiptDiscountStage", "discountNoteConflict"} {
		delete(fields, key)
		delete(properties, key)
	}
	if !matchesSchema(fields, schema) {
		return Result{}, ErrProviderRejected
	}
	field := func(key string) Field { return Field{Value: fields[key].(string)} }
	result := Result{Merchant: field("merchant"), Date: field("date"), Currency: field("currencySuggestion"), Subtotal: field("subtotal"), Tax: field("tax"), Tip: field("tip"), Total: field("total"), Items: []Item{}}
	result.RedemptionNoteConflict = conflict
	result.DiscountNoteConflict = discountConflict
	if hasDiscount {
		amount, ok := discount.(string)
		if !ok || (amount != "" && !exactDecimal.MatchString(amount)) {
			return Result{}, ErrProviderRejected
		}
		result.ReceiptDiscount = &Field{Value: amount, Provenance: ProvenanceProvider, RequiresReview: true}
		switch discountStage {
		case "subtotal", "total", "included":
			result.ReceiptDiscountStage = discountStage
		}
	}
	if hasRedemption {
		amount, ok := redemption.(string)
		if !ok || (amount != "" && !exactDecimal.MatchString(amount)) {
			return Result{}, ErrProviderRejected
		}
		result.LoyaltyRedemption = &Field{Value: amount, Provenance: ProvenanceProvider, RequiresReview: true}
	}
	if suggestedID != "" && len(suggestedID) <= 36 && strings.TrimSpace(reason) != "" && len(reason) <= 500 {
		result.SuggestedExpenseTypeID, result.CategoryReason = suggestedID, strings.TrimSpace(reason)
	}
	if result.Date.Value != "" {
		if _, err := time.Parse("2006-01-02", result.Date.Value); err != nil {
			return Result{}, ErrProviderRejected
		}
	}
	if result.Currency.Value != "" && !strings.Contains(" CAD USD TWD EUR GBP JPY CNY HKD KRW SGD AUD NZD CHF THB MYR PHP IDR VND INR MXN ", " "+result.Currency.Value+" ") {
		return Result{}, ErrProviderRejected
	}
	amounts := []Field{result.Subtotal, result.Tax, result.Tip, result.Total}
	for _, rawItem := range fields["items"].([]any) {
		item := rawItem.(map[string]any)
		row := Item{Description: Field{Value: item["description"].(string)}, Quantity: Field{Value: item["quantity"].(string)}, UnitPrice: Field{Value: item["unitPrice"].(string)}, LineTotal: Field{Value: item["lineTotal"].(string)}}
		amounts = append(amounts, row.Quantity, row.UnitPrice, row.LineTotal)
		result.Items = append(result.Items, row)
	}
	for _, field := range amounts {
		if field.Value != "" && !exactDecimal.MatchString(field.Value) {
			return Result{}, ErrProviderRejected
		}
	}
	return result, nil
}

func matchesSchema(value any, schema map[string]any) bool {
	switch schema["type"] {
	case "object":
		object, ok := value.(map[string]any)
		if !ok {
			return false
		}
		properties := schema["properties"].(map[string]any)
		if len(object) != len(properties) {
			return false
		}
		for key, property := range properties {
			v, ok := object[key]
			if !ok || !matchesSchema(v, property.(map[string]any)) {
				return false
			}
		}
		return true
	case "array":
		array, ok := value.([]any)
		// Keep the row limit here: maxItems:200 in the provider schema caused
		// HTTP 400 in live comparisons, while omitting that constraint worked.
		if !ok || len(array) > 200 {
			return false
		}
		for _, item := range array {
			if !matchesSchema(item, schema["items"].(map[string]any)) {
				return false
			}
		}
		return true
	case "string":
		s, ok := value.(string)
		return ok && len(s) <= 2048
	}
	return false
}

// Reject duplicate keys as well as excessive nesting before schema validation.
func uniqueJSONValue(decoder *json.Decoder, depth int) (any, error) {
	if depth > 8 {
		return nil, ErrProviderRejected
	}
	token, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	delim, ok := token.(json.Delim)
	if !ok {
		return token, nil
	}
	switch delim {
	case '{':
		result := map[string]any{}
		for decoder.More() {
			keyToken, err := decoder.Token()
			if err != nil {
				return nil, err
			}
			key, ok := keyToken.(string)
			if !ok {
				return nil, ErrProviderRejected
			}
			if _, exists := result[key]; exists {
				return nil, ErrProviderRejected
			}
			v, err := uniqueJSONValue(decoder, depth+1)
			if err != nil {
				return nil, err
			}
			result[key] = v
		}
		_, err := decoder.Token()
		return result, err
	case '[':
		result := []any{}
		for decoder.More() {
			if len(result) >= 200 {
				return nil, ErrProviderRejected
			}
			v, err := uniqueJSONValue(decoder, depth+1)
			if err != nil {
				return nil, err
			}
			result = append(result, v)
		}
		_, err := decoder.Token()
		return result, err
	}
	return nil, ErrProviderRejected
}
