package v1

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"

	"fullstack-app/server/internal/reviewlog"
)

// Decode metering on a copy of the response. Never change the bytes forwarded to the client.
func gatewayUsage(r io.Reader, stream bool) *reviewlog.TokenUsage {
	type envelope struct {
		Event    string
		Metadata struct {
			Usage struct {
				Input  *int64 `json:"prompt_tokens"`
				Output *int64 `json:"completion_tokens"`
				Total  *int64 `json:"total_tokens"`
			}
		}
	}
	extract := func(e envelope) *reviewlog.TokenUsage {
		u := e.Metadata.Usage
		if u.Input == nil || u.Output == nil || u.Total == nil || *u.Input < 0 || *u.Output < 0 || *u.Total < 0 {
			return nil
		}
		return &reviewlog.TokenUsage{Input: *u.Input, Output: *u.Output, Total: *u.Total}
	}
	if !stream {
		var e envelope
		if json.NewDecoder(io.LimitReader(r, 8<<20)).Decode(&e) == nil {
			return extract(e)
		}
		return nil
	}
	scan := bufio.NewScanner(r)
	scan.Buffer(make([]byte, 4096), 8<<20)
	for scan.Scan() {
		raw, ok := bytes.CutPrefix(scan.Bytes(), []byte("data:"))
		if !ok {
			continue
		}
		var e envelope
		if json.Unmarshal(raw, &e) == nil && e.Event == "message_end" {
			return extract(e)
		}
	}
	return nil
}
