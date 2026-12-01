package v1

import (
	"strings"
	"testing"
)

func TestGatewayUsageFromBlockingAndStreamResponse(t *testing.T) {
	const result = `{"event":"message_end","metadata":{"usage":{"prompt_tokens":11,"completion_tokens":3,"total_tokens":14}}}`
	for _, stream := range []bool{false, true} {
		body := result
		if stream {
			body = "data: {\"event\":\"message\"}\n\ndata: " + result + "\n\n"
		}
		u := gatewayUsage(strings.NewReader(body), stream)
		if u == nil || u.Total != 14 || u.Input != 11 || u.Output != 3 {
			t.Fatalf("stream=%v usage=%+v", stream, u)
		}
	}
	if gatewayUsage(strings.NewReader(`{"answer":"a"}`), false) != nil {
		t.Fatal("missing usage treated as zero")
	}
}
