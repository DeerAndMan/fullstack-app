package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"fullstack-app/server/internal/reviewlog"
)

const rotationAPI = "https://api.zizizaizai.com/v3/market"

var rotationCode = regexp.MustCompile(`^[0-9]{6}$`)

type RotationBoard struct {
	Code     string  `json:"code"`
	Name     string  `json:"name"`
	Change   float64 `json:"change"`
	Strength *int    `json:"strength,omitempty"`
	Rank     int     `json:"rank,omitempty"`
}
type RotationDay struct {
	Date   string                      `json:"date"`
	Boards []RotationBoard             `json:"boards"` // nil if this session could not be verified
	Review *rotationProfessionalReview `json:"review,omitempty"`
}
type RotationStock struct {
	Code    string  `json:"code"`
	Name    string  `json:"name"`
	Price   float64 `json:"price"`
	Change  float64 `json:"change"`
	LimitUp bool    `json:"limitUp"`
}
type RotationLeaders struct {
	Members int             `json:"members"`
	Traded  int             `json:"traded"`
	Rows    []RotationStock `json:"rows"`
}

type marketRateLimit struct{ after time.Duration }

func (e marketRateLimit) Error() string { return "market provider: HTTP 429" }

func rotationType(kind string) string {
	return map[string]string{"industry": "14", "concept": "17"}[kind]
}
func closedThrough(now time.Time) string {
	now = now.In(marketZone)
	// Intraday quotes cannot enter a historical closing snapshot.
	if now.Hour() < 15 {
		now = now.AddDate(0, 0, -1)
	}
	return now.Format(time.DateOnly)
}
func validRotationDate(date string) bool {
	_, err := time.Parse(time.DateOnly, date)
	return err == nil && date <= closedThrough(time.Now())
}
func rotationRead[T any](dir, key string, load func() (T, error)) (T, error) {
	var data T
	if b, err := os.ReadFile(filepath.Join(dir, key+".json")); err == nil && json.Unmarshal(b, &data) == nil {
		return data, nil
	}
	data, err := load()
	if err != nil {
		return data, err
	}
	return data, saveHistorySnapshot(dir, key, data)
}
func rotationFetch[T any](ctx context.Context, s *MarketService, path string, q url.Values) (T, error) {
	type envelope struct {
		Code int
		Data T
	}
	client := *s.client
	client.Timeout = 25 * time.Second
	for attempt := 0; ; attempt++ {
		var reply envelope
		finish := reviewlog.Begin("读取轮动数据", "GET "+rotationAPI+path+"?"+q.Encode())
		raw, err := marketRequest(ctx, &client, rotationAPI+path, q, 2<<20)
		finish(err)
		if err == nil {
			err = json.Unmarshal(raw, &reply)
		}
		var limit marketRateLimit
		if attempt == 0 && errors.As(err, &limit) && limit.after <= time.Minute {
			select {
			case <-ctx.Done():
				return reply.Data, ctx.Err()
			case <-time.After(limit.after + time.Second):
				continue
			}
		}
		if err == nil && reply.Code != 200 && reply.Code != 20000 {
			err = errMarketData
		}
		return reply.Data, err
	}
}

func (s *MarketService) Rotation(ctx context.Context, through, kind string) ([]RotationDay, error) {
	return s.rotationDays(ctx, through, kind, 0)
}

func (s *MarketService) rotationDays(ctx context.Context, through, kind string, last int) ([]RotationDay, error) {
	plate := rotationType(kind)
	_, dateErr := time.Parse(time.DateOnly, through)
	if dateErr != nil || through > time.Now().In(marketZone).Format(time.DateOnly) || plate == "" {
		return nil, ErrMarketQuery
	}
	first := through[:7] + "-01"
	through = min(through, closedThrough(time.Now()))
	if through < first {
		return []RotationDay{}, nil
	}
	dates, err := rotationRead(filepath.Join(s.rotationDir, "calendar"), through, func() ([]string, error) {
		dates, err := rotationFetch[[]string](ctx, s, "/trade/days", url.Values{"day_start": {first}, "day_end": {through}})
		if err != nil {
			return nil, err
		}
		if dates == nil {
			return nil, errMarketData
		}
		sort.Strings(dates)
		for i, d := range dates {
			if !validRotationDate(d) || d < first || d > through || i > 0 && dates[i-1] == d {
				return nil, errMarketData
			}
		}
		return dates, nil
	})
	if err != nil {
		return nil, err
	}
	if last > 0 && len(dates) > last {
		dates = dates[len(dates)-last:]
	}
	days := make([]RotationDay, len(dates))
	var workers sync.WaitGroup
	jobs := make(chan int, len(days))
	for i := range days {
		jobs <- len(days) - 1 - i
	}
	close(jobs)
	for range min(4, len(days)) {
		workers.Add(1)
		go func() {
			defer workers.Done()
			for i := range jobs {
				date := dates[i]
				var review *rotationProfessionalReview
				folder := kind
				if kind == "concept" {
					folder = "concept-strength-v1"
				}
				if kind == "concept" && (last == 0 || i == len(days)-1) {
					saved, err := rotationRead(filepath.Join(s.rotationDir, "kaipanla-review-v1"), date, func() (rotationProfessionalReview, error) { return s.professionalReview(ctx, date) })
					if err == nil {
						review = &saved
					}
				}
				rows, _ := rotationRead(filepath.Join(s.rotationDir, folder), date, func() ([]RotationBoard, error) { return s.rotationBoards(ctx, date, plate) })
				days[i] = RotationDay{Date: date, Boards: rows, Review: review}
			}
		}()
	}
	workers.Wait()
	return days, ctx.Err()
}
func (s *MarketService) rotationBoards(ctx context.Context, date, plate string) ([]RotationBoard, error) {
	rows, err := rotationFetch[[]struct {
		Date  string   `json:"date1"`
		Code  string   `json:"plate_code"`
		Name  string   `json:"plate_name"`
		Type  int      `json:"plate_type"`
		Rate  *float64 `json:"rate"`
		Stamp string   `json:"time"

 "fullstack-app/server/internal/reviewlog"`
		Score *int `json:"score"`
	}](ctx, s, "/plates/"+plate+"/rank", url.Values{"date1": {date}, "limit": {"2000"}})
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 || len(rows) >= 2000 {
		return nil, errMarketData
	}
	boards := make([]RotationBoard, 0, len(rows))
	seen := map[string]bool{}
	for _, r := range rows {
		if date == time.Now().In(marketZone).Format(time.DateOnly) {
			stamp, err := time.ParseInLocation(time.DateTime, r.Stamp, marketZone)
			if err != nil || stamp.Format(time.DateOnly) != date || stamp.Hour() < 15 {
				return nil, errMarketSession
			}
		}
		if r.Date != date || fmt.Sprint(r.Type) != plate || !rotationCode.MatchString(r.Code) || r.Name == "" || seen[r.Code] {
			return nil, errMarketSession
		}
		seen[r.Code] = true
		if r.Rate != nil && (plate != "17" || r.Score != nil) {
			board := RotationBoard{Code: r.Code, Name: r.Name, Change: *r.Rate}
			if plate == "17" {
				board.Strength = r.Score
			}
			boards = append(boards, board)
		}
	}
	if len(boards) == 0 {
		return nil, errMarketData
	}
	if plate == "17" {
		sort.Slice(boards, func(i, j int) bool { return *boards[i].Strength > *boards[j].Strength })
		rank := 1
		for i := range boards {
			if i > 0 && *boards[i].Strength != *boards[i-1].Strength {
				rank = i + 1
			}
			boards[i].Rank = rank
		}
	}
	sort.Slice(boards, func(i, j int) bool {
		if boards[i].Change == boards[j].Change {
			return boards[i].Code < boards[j].Code
		}
		return boards[i].Change > boards[j].Change
	})
	return boards, nil
}

func (s *MarketService) RotationStocks(ctx context.Context, date, kind, code string) (RotationLeaders, error) {
	plate := rotationType(kind)
	if !validRotationDate(date) || plate == "" || !rotationCode.MatchString(code) {
		return RotationLeaders{}, ErrMarketQuery
	}
	folder := kind
	if kind == "concept" {
		folder = "concept-strength-v1"
	}
	return rotationRead(filepath.Join(s.rotationDir, "leaders", folder, date), code, func() (RotationLeaders, error) {
		var result RotationLeaders
		members, err := rotationFetch[[]struct {
			Code  string `json:"stock_code"`
			Name  string `json:"stock_name"`
			Board string `json:"plate_code"`
			Type  int    `json:"plate_type"`
			In    string `json:"time_in"`
			Out   string `json:"time_out"`
		}](ctx, s, "/plates/"+plate+"/"+code+"/stocks", url.Values{"date": {date}})
		if err != nil {
			return result, err
		}
		names := map[string]string{}
		for _, m := range members {
			if m.Board != code || fmt.Sprint(m.Type) != plate || !rotationCode.MatchString(m.Code) || m.In == "" {
				return result, errMarketSession
			}
			if m.In <= date && (m.Out == "" || m.Out > date) {
				names[m.Code] = m.Name
			}
		}
		if len(names) == 0 {
			return result, errMarketData
		}
		quotes, err := s.cachedWithTimeout(ctx, "rotation-quotes:"+date, 30*time.Minute, s.rotationQuotes, date, 35*time.Second)
		if err != nil {
			return result, err
		}
		if len(quotes.Rows) == 0 {
			return result, errMarketData
		}
		result.Members = len(names)
		result.Rows = []RotationStock{}
		for _, q := range quotes.Rows {
			name, ok := names[q.Code]
			if !ok {
				continue
			}
			result.Rows = append(result.Rows, RotationStock{q.Code, name, *q.Price, *q.Change, q.High != nil && *q.Price == *q.High})
		}
		sort.Slice(result.Rows, func(i, j int) bool {
			a, b := result.Rows[i], result.Rows[j]
			if a.Change == b.Change {
				return a.Code < b.Code
			}
			return a.Change > b.Change
		})
		result.Traded = len(result.Rows)
		result.Rows = result.Rows[:min(20, result.Traded)]
		return result, nil
	})
}

func (s *MarketService) rotationQuotes(ctx context.Context, date string) (MarketDataset, error) {
	stamp := strings.ReplaceAll(date, "-", "")
	q := url.Values{"trade_date": {stamp}, "candle_mode": {"0"}, "limit": {"8000"}}
	var payload struct {
		Code int
		Data struct {
			Date  string `json:"trade_date"`
			Count int
			List  []struct {
				Symbol        string `json:"ts_code"`
				Date          string `json:"trade_date"`
				Close, Volume float64
				Change        *float64 `json:"quote_rate"`
				Limit         *float64 `json:"high_limit"`
				Paused        int      `json:"is_paused"`
			}
		}
	}
	// A complete daily market snapshot can exceed the standard feed's 2 MiB cap.
	client := *s.client
	client.Timeout = 35 * time.Second
	raw, err := marketRequest(ctx, &client, rotationAPI+"/kline/day", q, 8<<20)
	if err != nil {
		return MarketDataset{}, err
	}
	if json.Unmarshal(raw, &payload) != nil || payload.Code != 200 || payload.Data.Date != stamp || payload.Data.Count != len(payload.Data.List) || payload.Data.Count == 0 || payload.Data.Count >= 8000 {
		return MarketDataset{}, errMarketData
	}
	out := MarketDataset{}
	seen := map[string]bool{}
	for _, r := range payload.Data.List {
		code, _, ok := strings.Cut(r.Symbol, ".")
		if !ok || !rotationCode.MatchString(code) || r.Date != stamp || seen[code] {
			return MarketDataset{}, errMarketSession
		}
		seen[code] = true
		if r.Paused == 0 && r.Volume > 0 && r.Close > 0 && r.Change != nil {
			out.Rows = append(out.Rows, MarketRow{Code: code, Price: &r.Close, Change: r.Change, High: r.Limit})
		}
	}
	return out, nil
}
