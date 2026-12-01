package reviewlog

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// A replay, a retry, and a call crossing midnight must not distort daily totals.
func TestLedgerCountsByRequestDateAndDeduplicatesHistory(t *testing.T) {
	root := t.TempDir()
	dbPath := filepath.Join(root, "ledger.sqlite")
	if err := EnableTokenLedger(dbPath); err != nil {
		t.Fatal(err)
	}
	defer func() { tokenLedger.Close(); tokenLedger = nil }()
	folder := filepath.Join(root, "old", "2025-01-01", "run")
	if err := os.MkdirAll(folder, 0700); err != nil {
		t.Fatal(err)
	}
	journal := `{"id":"a","api":"POST https://api.deepseek.com/chat/completions","state":"running","at":1767196799000}
{"id":"a","state":"failed","at":1767196801000,"usage":{"input":25,"output":5,"total":30}}
{"id":"b","api":"POST https://api.deepseek.com/chat/completions","state":"running","at":1767196802000}
{"id":"b","state":"done","usage":{"input":10,"output":3,"total":13}}
{"id":"c","api":"POST https://api.deepseek.com/chat/completions","state":"running","at":1767196803000}
`
	if err := os.WriteFile(filepath.Join(folder, "steps.jsonl"), []byte(journal), 0600); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := ImportReviewUsage(filepath.Join(root, "old")); err != nil {
			t.Fatal(err)
		}
	}
	before, err := GlobalTokenUsage(context.Background(), "")
	if err != nil || before.Total.Total != 43 || before.Total.Calls != 3 || before.Total.Missing != 1 || len(before.Days) != 2 || before.Days[0].Day != "2026-01-01" || before.Days[0].Total != 13 || before.Days[1].Total != 30 {
		t.Fatalf("%+v %v", before, err)
	}
	gateway := BeginGatewayTokens()
	gateway(&TokenUsage{Input: 12, Output: 2, Total: 14})
	// A response can be consumed more than once without duplicating a call.
	gateway(&TokenUsage{Input: 12, Output: 2, Total: 14})
	t.Setenv("REVIEW_STEP_LOG", "")
	finish := BeginDeepSeek(context.Background(), "研究")
	finish(nil, &TokenUsage{Input: 50, Output: 1, Total: 51})
	tokenLedger.Close()
	if err := EnableTokenLedger(dbPath); err != nil {
		t.Fatal(err)
	}
	after, err := GlobalTokenUsage(context.Background(), "")
	if err != nil || after.Total.Total != 108 || after.Total.Input != 97 || after.Total.Output != 11 || after.Total.Missing != 1 || after.Total.Calls != 5 || after.Today.Day != time.Now().In(shanghai).Format(time.DateOnly) {
		t.Fatalf("%+v %v", after, err)
	}
	only, err := GlobalTokenUsage(context.Background(), "deepseek")
	if err != nil || only.Total.Total != 94 || only.Total.Calls != 4 {
		t.Fatalf("%+v %v", only, err)
	}
}
