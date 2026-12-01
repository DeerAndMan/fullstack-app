// Package reviewlog stores each review attempt alongside the persistent market cache.
package reviewlog

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/google/uuid"
)

type Attempt struct {
	DeepSeek    *TokenSummary `json:"deepSeek,omitempty"`
	ID          string        `json:"id"`
	Date        string        `json:"date"`
	Kind        string        `json:"kind"`
	Provider    string        `json:"provider"`
	State       string        `json:"state"`
	Reason      string        `json:"reason,omitempty"`
	RetryReason string        `json:"retryReason,omitempty"`
	Started     int64         `json:"started"`
	Ended       int64         `json:"ended,omitempty"`
	ElapsedMS   int64         `json:"elapsedMs,omitempty"`
	LastSeen    int64         `json:"lastSeen,omitempty"`
}
type Event struct {
	Usage     *TokenUsage `json:"usage,omitempty"`
	Parent    string      `json:"parent,omitempty"`
	ElapsedMS int64       `json:"elapsedMs,omitempty"`
	ID        string      `json:"id"`
	At        int64       `json:"at"`
	Name      string      `json:"name,omitempty"`
	API       string      `json:"api,omitempty"`
	State     string      `json:"state"`
	Reason    string      `json:"reason,omitempty"`
}
type Step struct {
	Usage     *TokenUsage `json:"usage,omitempty"`
	parent    string
	ElapsedMS int64  `json:"elapsedMs,omitempty"`
	ID        string `json:"id"`
	Name      string `json:"name"`
	API       string `json:"api"`
	State     string `json:"state"`
	Reason    string `json:"reason,omitempty"`
	Started   int64  `json:"started"`
	Ended     int64  `json:"ended,omitempty"`
}
type Journal struct {
	Attempt
	dir  string
	stop chan struct{}
}

func validDate(date string) bool {
	_, err := time.Parse(time.DateOnly, date)
	return err == nil
}
func List(root, date string) ([]Attempt, error) {
	if !validDate(date) {
		return nil, errors.New("invalid date")
	}
	attempts := []Attempt{}
	entries, err := os.ReadDir(filepath.Join(root, date))
	if errors.Is(err, os.ErrNotExist) {
		return attempts, nil
	}
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		a, err := Read(root, date, e.Name())
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		attempts = append(attempts, a)
	}
	sort.Slice(attempts, func(i, j int) bool { return attempts[i].Started > attempts[j].Started })
	return attempts, nil
}
func Read(root, date, id string) (Attempt, error) {
	var a Attempt
	if !validDate(date) || uuid.Validate(id) != nil {
		return a, os.ErrNotExist
	}
	path := filepath.Join(root, date, id, "run.json")
	f, err := os.Open(path)
	if err != nil {
		return a, err
	}
	defer f.Close()
	if err = json.NewDecoder(f).Decode(&a); err != nil {
		return a, err
	}
	if a.State == "running" {
		stat, err := f.Stat()
		if err != nil {
			return a, err
		}
		if time.Since(stat.ModTime()) > 2*time.Minute {
			a.State = "interrupted"
			a.LastSeen = stat.ModTime().UnixMilli()
			a.Reason = "任务心跳中断，未收到结束记录"
		}
	}
	return a, nil
}
func Start(root, date, kind, provider string) (*Journal, error) {
	previous, err := List(root, date)
	if err != nil {
		return nil, err
	}
	a := Attempt{ID: uuid.NewString(), Date: date, Kind: kind, Provider: provider, State: "running", Started: time.Now().UnixMilli()}
	if kind == "close" {
		for _, old := range previous {
			if old.Kind != kind {
				continue
			}
			switch old.State {
			case "running":
				a.RetryReason = "上一次收盘任务尚无结束记录"
			case "failed", "timeout", "unpublished", "interrupted":
				a.RetryReason = old.Reason
			}
			break
		}
	}
	dir := filepath.Join(root, date, a.ID)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	j := &Journal{Attempt: a, dir: dir, stop: make(chan struct{})}
	if err = os.WriteFile(j.StepPath(), nil, 0600); err != nil {
		return nil, err
	}
	if err = j.save(); err != nil {
		return nil, err
	}
	go func() {
		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-j.stop:
				return
			case t := <-ticker.C:
				if err := os.Chtimes(filepath.Join(dir, "run.json"), t, t); err != nil {
					fmt.Fprintln(os.Stderr, "review log heartbeat:", err)
				}
			}
		}
	}()
	return j, nil
}
func (j *Journal) StepPath() string { return filepath.Join(j.dir, "steps.jsonl") }
func (j *Journal) save() error {
	raw, err := json.Marshal(j.Attempt)
	if err != nil {
		return err
	}
	path := filepath.Join(j.dir, "run.json")
	if err = os.WriteFile(path+".new", raw, 0600); err != nil {
		return err
	}
	return os.Rename(path+".new", path)
}
func (j *Journal) Finish(state, reason string) error {
	close(j.stop)
	j.State, j.Reason, j.Ended = state, reason, time.Now().UnixMilli()
	j.ElapsedMS = j.Ended - j.Started
	summary, err := tokenSummary(j.StepPath())
	j.DeepSeek = summary
	return errors.Join(err, j.save())
}

// Begin records a child-process step without mixing telemetry into its JSON stdout.
func Begin(name, api string) func(error) {
	finish := beginAt(os.Getenv("REVIEW_STEP_LOG"), name, api, false)
	return func(err error) { finish(err, nil) }
}

type stepLogKey struct{}

func (j *Journal) Context(ctx context.Context) context.Context {
	return context.WithValue(ctx, stepLogKey{}, j.StepPath())
}

const DeepSeekChatAPI = "POST https://api.deepseek.com/chat/completions"

func BeginDeepSeek(ctx context.Context, name string) func(error, *TokenUsage) {
	path, ok := ctx.Value(stepLogKey{}).(string)
	if !ok {
		path = os.Getenv("REVIEW_STEP_LOG")
	}
	return beginAt(path, name, DeepSeekChatAPI, true)
}

func beginAt(path, name, api string, meter bool) func(error, *TokenUsage) {
	if path == "" && (!meter || tokenLedger == nil) {
		return func(error, *TokenUsage) {}
	}
	id := uuid.NewString()
	started := time.Now()
	emit := func(e Event) {
		if meter && tokenLedger != nil {
			if err := saveTokenCall(tokenLedger, "deepseek", id, started.UnixMilli(), e.Usage); err != nil {
				fmt.Fprintln(os.Stderr, "save DeepSeek token usage:", err)
			}
		}
		if path == "" {
			return
		}
		e.ID, e.At = id, time.Now().UnixMilli()
		if e.State == "running" {
			e.At = started.UnixMilli()
		}
		f, err := os.OpenFile(path, os.O_WRONLY|os.O_APPEND, 0)
		if err == nil {
			err = json.NewEncoder(f).Encode(e)
			f.Close()
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "review step log:", err)
		}
	}
	emit(Event{Name: name, API: api, Parent: os.Getenv("REVIEW_PARENT_STEP"), State: "running"})
	return func(err error, usage *TokenUsage) {
		end := Event{Usage: usage, State: "done", ElapsedMS: time.Since(started).Milliseconds()}
		if err != nil {
			end.State = "failed"
			end.Reason = err.Error()
		}
		emit(end)
	}
}

func Call[T any](name, api string, call func() (T, error)) (T, error) {
	finish := Begin(name, api)
	result, err := call()
	finish(err)
	return result, err
}

func readEvents(path string, visit func(Event)) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	input := bufio.NewReader(f)
	for {
		line, err := input.ReadBytes('\n')
		// Only complete JSON lines are visible while the writer is appending.
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		var e Event
		if err = json.Unmarshal(line, &e); err != nil {
			return err
		}
		visit(e)
	}
	return nil
}

func Steps(root string, a Attempt, filter string) ([]Step, error) {
	rows := []Step{}
	index := map[string]int{}
	err := readEvents(filepath.Join(root, a.Date, a.ID, "steps.jsonl"), func(e Event) {
		if e.State == "running" {
			index[e.ID] = len(rows)
			rows = append(rows, Step{ID: e.ID, parent: e.Parent, Name: e.Name, API: e.API, State: e.State, Started: e.At})
		} else if i, ok := index[e.ID]; ok {
			rows[i].Usage = e.Usage
			rows[i].State, rows[i].Ended, rows[i].Reason, rows[i].ElapsedMS = e.State, e.At, e.Reason, e.ElapsedMS
		}
	})
	if err != nil {
		return nil, err
	}
	selected := make([]Step, 0, len(rows))
	for _, s := range rows {
		if i, found := index[s.parent]; s.State == "running" && found && rows[i].Ended != 0 {
			s.State, s.Ended, s.Reason = "interrupted", rows[i].Ended, rows[i].Reason
		}
		if s.State == "running" && a.State != "running" {
			s.State, s.Ended, s.Reason = "interrupted", a.Ended, a.Reason
		}
		if s.Ended != 0 && s.ElapsedMS == 0 {
			s.ElapsedMS = max(0, s.Ended-s.Started)
		}
		if filter == "" || s.State == filter || (filter == "errors" && (s.State == "failed" || s.State == "interrupted")) {
			selected = append(selected, s)
		}
	}
	sort.SliceStable(selected, func(i, j int) bool {
		// Keep active and interrupted calls visible above completed parallel batches.
		priority := func(s Step) bool { return s.State == "running" || s.State == "interrupted" }
		if priority(selected[i]) != priority(selected[j]) {
			return priority(selected[i])
		}
		if selected[i].Started == selected[j].Started {
			return index[selected[i].ID] > index[selected[j].ID]
		}
		return selected[i].Started > selected[j].Started
	})
	return selected, nil
}

type TokenUsage struct {
	Input  int64 `json:"input"`
	Output int64 `json:"output"`
	Total  int64 `json:"total"`
}
type TokenSummary struct {
	TokenUsage
	Calls   int `json:"calls"`
	Missing int `json:"missing"`
}

// LoadUsage reconstructs live and older runs from the append-only journal.
func (a *Attempt) LoadUsage(root string) error {
	if a.DeepSeek != nil {
		return nil
	}
	summary, err := tokenSummary(filepath.Join(root, a.Date, a.ID, "steps.jsonl"))
	a.DeepSeek = summary
	return err
}

func tokenSummary(path string) (*TokenSummary, error) {
	calls := map[string]*TokenUsage{}
	err := readEvents(path, func(e Event) {
		if e.State == "running" && e.API == DeepSeekChatAPI {
			calls[e.ID] = nil
		} else if _, ok := calls[e.ID]; ok && e.Usage != nil {
			calls[e.ID] = e.Usage
		}
	})
	if err != nil {
		return nil, err
	}
	sum := TokenSummary{Calls: len(calls)}
	for _, usage := range calls {
		if usage == nil {
			sum.Missing++
			continue
		}
		sum.Input += usage.Input
		sum.Output += usage.Output
		sum.Total += usage.Total
	}
	return &sum, nil
}
