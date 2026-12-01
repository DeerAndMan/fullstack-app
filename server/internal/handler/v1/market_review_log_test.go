//go:build unix

package v1

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"fullstack-app/server/internal/reviewlog"
	"github.com/cloudwego/hertz/pkg/app"
)

// Exercise the real worker supervision and log endpoint, without calling a market source.
func TestReviewLogsSurviveWorkerTimeoutAndLinkTheNextAttempt(t *testing.T) {
	root := t.TempDir()
	original := reviewLogRoot
	reviewLogRoot = root
	t.Cleanup(func() { reviewLogRoot = original })
	worker := filepath.Join(root, "worker")
	t.Setenv("REVIEW_PYTHON", worker)
	const day = "2026-11-30"
	const api = "BaoStock.query_hs300_stocks"
	if err := os.WriteFile(worker, []byte(`#!/bin/sh
echo '{"id":"one","at":1796022341000,"state":"running","name":"读取成份","api":"BaoStock.query_hs300_stocks"}' >> "$REVIEW_STEP_LOG"
sleep 30
`), 0700); err != nil {
		t.Fatal(err)
	}
	handler := new(MarketReviewHandler)
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	state, reason := handler.refresh.runCommand(ctx, day, "public", "close", nil)
	if state != "timeout" || !strings.Contains(reason, api) {
		t.Fatalf("state=%s reason=%s", state, reason)
	}
	if err := os.WriteFile(worker, []byte("#!/bin/sh\nexit 0\n"), 0700); err != nil {
		t.Fatal(err)
	}
	state, _ = handler.refresh.runCommand(context.Background(), day, "public", "close", nil)
	if state != "done" {
		t.Fatal(state)
	}
	get := func(query string, out any) {
		t.Helper()
		c := app.NewContext(0)
		c.Request.SetRequestURI("/api/v1/review/logs?date=" + day + query)
		handler.Logs(context.Background(), c)
		if c.Response.StatusCode() != 200 {
			t.Fatal(c.Response.StatusCode())
		}
		if err := json.Unmarshal(c.Response.Body(), out); err != nil {
			t.Fatal(err)
		}
	}
	var runs struct{ Data []reviewlog.Attempt }
	get("", &runs)
	if len(runs.Data) != 2 || runs.Data[0].RetryReason != reason || runs.Data[1].ElapsedMS <= 0 {
		t.Fatalf("%+v", runs)
	}
	var detail struct {
		Data struct {
			Rows  []reviewlog.Step
			Total int
		}
	}
	get("&filter=errors&run="+runs.Data[1].ID, &detail)
	if detail.Data.Total != 1 {
		t.Fatalf("%+v", detail)
	}
	row := detail.Data.Rows[0]
	if row.API != api || row.State != "interrupted" || row.Ended != runs.Data[1].Ended || row.Reason != reason {
		t.Fatalf("%+v", row)
	}
}
