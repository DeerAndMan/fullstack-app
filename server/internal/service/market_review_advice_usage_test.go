package service

import (
	"context"
	"net/http"
	"testing"

	"fullstack-app/server/internal/reviewlog"
)

func TestReviewAdvicePersistsDeepSeekUsage(t *testing.T) {
	const day = "2026-11-30"
	const rejected = `{"choices":[{"finish_reason":"stop","message":{"content":"{\"market\":\"重返20以上\"}"}}],"usage":{"prompt_tokens":100,"completion_tokens":20,"total_tokens":120}}`
	const accepted = `{"choices":[{"finish_reason":"stop","message":{"content":"{\"market\":\"观察\",\"buy\":\"等待确认\"}"}}],"usage":{"prompt_tokens":130,"completion_tokens":30,"total_tokens":160}}`
	for _, tc := range []struct {
		name      string
		replies   []string
		want      reviewlog.TokenSummary
		wantError bool
	}{
		{"success", []string{accepted}, reviewlog.TokenSummary{TokenUsage: reviewlog.TokenUsage{Input: 130, Output: 30, Total: 160}, Calls: 1}, false},
		{"rule retry", []string{rejected, accepted}, reviewlog.TokenSummary{TokenUsage: reviewlog.TokenUsage{Input: 230, Output: 50, Total: 280}, Calls: 2}, false},
		{"no usage", []string{`{"choices":[]}`}, reviewlog.TokenSummary{Calls: 1, Missing: 1}, true},
		{"truncated answer", []string{`{"choices":[{"finish_reason":"length"}],"usage":{"prompt_tokens":80,"completion_tokens":900,"total_tokens":980}}`}, reviewlog.TokenSummary{TokenUsage: reviewlog.TokenUsage{Input: 80, Output: 900, Total: 980}, Calls: 1}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			journal, err := reviewlog.Start(root, day, "close", "public")
			if err != nil {
				t.Fatal(err)
			}
			calls := 0
			s := TopicResearchService{client: &http.Client{Transport: marketTestTransport(func(req *http.Request) (*http.Response, error) {
				if calls >= len(tc.replies) {
					t.Fatal("unexpected extra request")
				}
				body := tc.replies[calls]
				calls++
				return marketTestResponse(req, 200, body), nil
			})}}
			_, err = s.requestReviewAdvice(journal.Context(context.Background()), "test", map[string]any{}, "中间区间", false)
			if (err != nil) != tc.wantError || calls != len(tc.replies) {
				t.Fatalf("%d calls, error %v", calls, err)
			}
			live := journal.Attempt
			if err := live.LoadUsage(root); err != nil || live.DeepSeek == nil || *live.DeepSeek != tc.want {
				t.Fatalf("live usage %+v, error %v", live.DeepSeek, err)
			}
			state := "done"
			if tc.wantError {
				state = "failed"
			}
			if err := journal.Finish(state, ""); err != nil {
				t.Fatal(err)
			}
			run, err := reviewlog.Read(root, day, journal.ID)
			if err != nil || run.DeepSeek == nil || *run.DeepSeek != tc.want {
				t.Fatalf("persisted usage %+v, error %v", run.DeepSeek, err)
			}
			if calls == 2 {
				rows, err := reviewlog.Steps(root, run, "errors")
				if err != nil || len(rows) != 1 || rows[0].Usage == nil || rows[0].Usage.Total != 120 {
					t.Fatalf("rejected call %+v, error %v", rows, err)
				}
			}
		})
	}
}
