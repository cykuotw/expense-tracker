package ocr

import (
	"encoding/json"
	"fmt"
	"github.com/stretchr/testify/require"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const sampleExtraction = `{"merchant":"Shoppers Drug Mart","date":"2022-03-18","currencySuggestion":"CAD","subtotal":"5.39","tax":"","tip":"","total":"5.39","items":[{"description":"NEILSON MILK 2","quantity":"","unitPrice":"","lineTotal":"5.39"}]}`

func TestGeminiStrictExtractionAndProviderTransport(t *testing.T) {
	envelope := func(output, finish string) string {
		encoded, _ := json.Marshal(output)
		return fmt.Sprintf(`{"candidates":[{"content":{"parts":[{"text":%s}]},"finishReason":%q}],"modelVersion":"test-model"}`, encoded, finish)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Empty(t, r.URL.RawQuery)
		require.Equal(t, "test-secret", r.Header.Get("x-goog-api-key"))
		body, _ := io.ReadAll(r.Body)
		require.NotContains(t, string(body), "test-secret")
		var request map[string]any
		require.NoError(t, json.Unmarshal(body, &request))
		require.Contains(t, request, "systemInstruction")
		require.Contains(t, request["generationConfig"].(map[string]any), "responseJsonSchema")
		schema := request["generationConfig"].(map[string]any)["responseJsonSchema"].(map[string]any)
		properties := schema["properties"].(map[string]any)
		items := properties["items"].(map[string]any)
		for _, field := range []string{"receiptDiscount", "receiptDiscountStage", "loyaltyRedemption"} {
			require.NotEmpty(t, properties[field].(map[string]any)["description"])
			require.NotContains(t, schema["required"], field)
		}
		require.NotContains(t, items, "maxItems", "keep row limits in the server parser to avoid Gemini schema rejection")
		_, _ = w.Write([]byte(envelope(sampleExtraction, "STOP")))
	}))
	defer server.Close()
	provider, err := NewGeminiProvider("test-secret", DefaultGeminiModel)
	require.NoError(t, err)
	require.Equal(t, defaultProviderTimeout, provider.client.Timeout)
	provider.endpoint = server.URL
	result, err := provider.AnalyzeExpense(t.Context(), []byte("normalized JPEG"), nil, "")
	require.NoError(t, err)
	require.Equal(t, "Shoppers Drug Mart", result.Merchant.Value)
	require.Zero(t, result.Merchant.Confidence)
	legacy := ExtractionEvidence{Provider: "gemini", AdapterVersion: GeminiAdapterVersion,
		SchemaDigest: contentDigest(GeminiSchema), Response: json.RawMessage(envelope(sampleExtraction, "STOP"))}
	_, err = ReplayEvidence(legacy)
	require.NoError(t, err)
	changed := legacy
	changed.SchemaDigest = "unknown-schema"
	_, err = ReplayEvidence(changed)
	require.ErrorIs(t, err, ErrProviderRejected)
	draft := PrepareDraft(result)
	require.Equal(t, ProvenanceInferred, draft.Tax.Provenance)
	require.Equal(t, "0", draft.Tax.Value)
	require.Empty(t, draft.Items[0].Quantity.Value)
	_, _, err = ReplayGeminiResponse([]byte(envelope(sampleExtraction, "MAX_TOKENS")))
	require.ErrorIs(t, err, ErrProviderRejected)
}

func TestGeminiRejectsInvalidOrUnboundedOutput(t *testing.T) {
	for name, raw := range map[string]string{
		"extra":        strings.Replace(sampleExtraction, `"merchant":`, `"confidence":99,"merchant":`, 1),
		"duplicate":    strings.Replace(sampleExtraction, `"merchant":`, `"merchant":"other","merchant":`, 1),
		"null":         strings.Replace(sampleExtraction, `"tax":""`, `"tax":null`, 1),
		"missing":      strings.Replace(sampleExtraction, `"tax":"",`, "", 1),
		"invalid date": strings.Replace(sampleExtraction, "2022-03-18", "2022-02-30", 1),
		"bad currency": strings.Replace(sampleExtraction, `"CAD"`, `"ZZZ"`, 1),
		"amount":       strings.Replace(sampleExtraction, `"5.39"`, `"5e3"`, 1),
		"truncated":    sampleExtraction[:len(sampleExtraction)-1],
		"trailing":     sampleExtraction + "{}",
	} {
		t.Run(name, func(t *testing.T) {
			_, err := ParseGeminiExtraction([]byte(raw))
			require.ErrorIs(t, err, ErrProviderRejected)
		})
	}
	var data map[string]any
	require.NoError(t, json.Unmarshal([]byte(sampleExtraction), &data))
	rows := make([]any, 200)
	for i := range rows {
		rows[i] = data["items"].([]any)[0]
	}
	data["items"] = rows
	raw, _ := json.Marshal(data)
	_, err := ParseGeminiExtraction(raw)
	require.NoError(t, err, "the full 200-item application limit remains supported")
	data["items"] = append(rows, rows[0])
	raw, _ = json.Marshal(data)
	_, err = ParseGeminiExtraction(raw)
	require.ErrorIs(t, err, ErrProviderRejected)
}

func TestPrintedRedemptionIsIndependentOfTheNote(t *testing.T) {
	for _, amount := range []struct{ printed, normalized string }{{"010.00", "10"}, {"27.66", "27.66"}, {"", ""}} {
		raw := `{"merchant":"Canadian Tire","date":"","currencySuggestion":"CAD","subtotal":"24.48","tax":"3.18","tip":"","total":"27.66","items":[],"loyaltyRedemption":"` + amount.printed + `","redemptionNoteConflict":true}`
		result, err := ParseGeminiExtraction([]byte(raw))
		require.NoError(t, err)
		draft := PrepareDraft(result)
		require.True(t, draft.RedemptionNoteConflict)
		require.Equal(t, amount.normalized, draft.LoyaltyRedemption.Value)
		require.Equal(t, "27.66", draft.Total.Value)
	}
}

func TestPrintedDiscountDoesNotChangeThePurchaseTotal(t *testing.T) {
	raw := `{"merchant":"Market","date":"","currencySuggestion":"CAD","subtotal":"27.50","tax":"2.50","tip":"","total":"30.00","items":[],"receiptDiscount":"002.50","receiptDiscountStage":"subtotal","loyaltyRedemption":"10.00","discountNoteConflict":true}`
	result, err := ParseGeminiExtraction([]byte(raw))
	require.NoError(t, err)
	draft := PrepareDraft(result)
	require.Equal(t, "2.5", draft.ReceiptDiscount.Value)
	require.True(t, draft.ReceiptDiscount.RequiresReview)
	require.True(t, draft.DiscountNoteConflict)
	require.Equal(t, "subtotal", draft.ReceiptDiscountStage)
	require.Equal(t, "30", draft.Total.Value)
	unclear := strings.Replace(raw, `"receiptDiscountStage":"subtotal"`, `"receiptDiscountStage":""`, 1)
	result, err = ParseGeminiExtraction([]byte(unclear))
	require.NoError(t, err)
	require.Empty(t, result.ReceiptDiscountStage)
	require.NotNil(t, result.ReceiptDiscount)
}
