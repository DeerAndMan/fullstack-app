package service

import (
	"context"
	"net/http"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"fullstack-app/server/internal/config"
)

func TestRotationUsesHistoricalMembershipAndClosingQuotes(t *testing.T) {
	s := NewMarketService()
	s.rotationDir = t.TempDir()
	const member = `{"stock_code":"600001","stock_name":"当日强股","plate_code":"886054","plate_type":17,"time_in":"2025-01-01"}`
	const future = `{"stock_code":"600002","stock_name":"次日调入","plate_code":"886054","plate_type":17,"time_in":"2026-12-01"}`
	const exited = `{"stock_code":"600003","stock_name":"当日调出","plate_code":"886054","plate_type":17,"time_in":"2025-01-01","time_out":"2026-11-30"}`
	s.client.Transport = marketTestTransport(func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, "/stocks") && r.URL.Query().Get("date") == "2026-11-30" {
			return marketTestResponse(r, 200, `{"code":200,"data":[`+strings.Join([]string{future, member, exited}, ",")+`]}`), nil
		}
		if strings.HasSuffix(r.URL.Path, "/kline/day") && r.URL.Query().Get("trade_date") == "20261130" {
			return marketTestResponse(r, 200, `{"code":200,"data":{"trade_date":"20261130","count":2,"list":[{"trade_date":"20261130","ts_code":"600001.SH","close":11,"high_limit":11,"volume":10,"quote_rate":10},{"trade_date":"20261130","ts_code":"600002.SH","close":12,"volume":10,"quote_rate":20}]}}`), nil
		}
		t.Errorf("unexpected request %s", r.URL)
		return marketTestResponse(r, 400, ""), nil
	})
	for range 2 {
		got, err := s.RotationStocks(context.Background(), "2026-11-30", "concept", "886054")
		if err != nil || got.Members != 1 || got.Traded != 1 || len(got.Rows) != 1 || got.Rows[0].Code != "600001" || !got.Rows[0].LimitUp {
			t.Fatalf("%+v %v", got, err)
		}
		s.client.Transport = marketTestTransport(func(r *http.Request) (*http.Response, error) {
			t.Error("cached result fetched again")
			return marketTestResponse(r, 500, ""), nil
		})
	}
}
func TestRotationRejectsWrongSessionAndKeepsGap(t *testing.T) {
	s := NewMarketService()
	s.rotationDir = t.TempDir()
	s.client.Transport = marketTestTransport(func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, "/trade/days") {
			return marketTestResponse(r, 200, `{"code":20000,"data":["2026-11-02","2026-11-03"]}`), nil
		}
		return marketTestResponse(r, 200, `{"code":200,"data":[{"date1":"2026-11-02","plate_type":14,"plate_code":"881112","plate_name":"乙","rate":1},{"date1":"2026-11-02","plate_type":14,"plate_code":"881111","plate_name":"甲","rate":3}]}`), nil
	})
	got, err := s.Rotation(context.Background(), "2026-11-03", "industry")
	if err != nil || len(got) != 2 || len(got[0].Boards) != 2 || got[0].Boards[0].Name != "甲" || got[1].Boards != nil {
		t.Fatalf("%+v %v", got, err)
	}
}

func TestProfessionalReviewBindsEvidenceToDateAndBoard(t *testing.T) {
	const date = "2026-11-27"
	s := NewMarketService()
	sourceDate := date
	s.client.Transport = marketTestTransport(func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		if r.URL.Host != "apphis.longhuvip.com" || q.Get("Date") != date || q.Get("c") != "HisLimitResumption" {
			t.Fatalf("unexpected professional source %s", r.URL)
		}
		return marketTestResponse(r, 200, `{"errcode":"0","date":"`+sourceDate+`","list":[{"ZSCode":"801234","ZSName":"新题材","num":9}]}`), nil
	})
	review, err := s.professionalReview(context.Background(), date)
	if err != nil || len(review.Topics) != 1 || review.Topics[0].Count != 9 {
		t.Fatalf("%+v %v", review, err)
	}
	sourceDate = "2026-11-30"
	if _, err := s.professionalReview(context.Background(), date); err == nil {
		t.Fatal("accepted a different trading date")
	}
	score := 100
	days := []RotationDay{
		{Date: "2026-11-26", Boards: []RotationBoard{{Code: "801234", Rank: 9, Strength: &score}}},
		{Date: date, Boards: []RotationBoard{{Code: "801234", Rank: 1, Strength: &score}, {Code: "802345", Rank: 2, Strength: &score}}, Review: &review},
	}
	first := conceptCandidates(days, 0)
	if len(first.Quotes) != 0 {
		t.Fatal("missing professional review received a theme")
	}
	sel := conceptCandidates(days, 1)
	if len(sel.Quotes) != 2 || sel.Quotes[0].Hot.Count != 9 || sel.Quotes[0].PriorRanks[0] != 9 {
		t.Fatalf("%+v", sel)
	}
	days = append(days, RotationDay{Date: sourceDate, Boards: []RotationBoard{{Code: "808888", Rank: 1, Strength: &score}}, Review: &review})
	if got := conceptCandidates(days, 1); !reflect.DeepEqual(got, sel) {
		t.Fatal("future session changed earlier evidence")
	}
	reply := rotationDailyInsight{Text: "测试", Strong: []string{"801234"}, Weak: []string{"802345"}}
	if err := sel.validate(reply); err != nil {
		t.Fatal(err)
	}
	reply.Weak = []string{"801234"}
	if sel.validate(reply) == nil {
		t.Fatal("same board accepted as strong and weak")
	}
	reply.Weak = []string{"808888"}
	if sel.validate(reply) == nil {
		t.Fatal("accepted a board from another session")
	}
}

func TestCloseAndBackfillReuseDailyConceptArchive(t *testing.T) {
	const date = "2026-11-02"
	m := NewMarketService()
	m.rotationDir = t.TempDir()
	put := func(folder string, v any) {
		t.Helper()
		if err := saveHistorySnapshot(filepath.Join(m.rotationDir, folder), date, v); err != nil {
			t.Fatal(err)
		}
	}
	strength := 100
	put("calendar", []string{date})
	put("concept-strength-v1", []RotationBoard{{Code: "801234", Name: "题材甲", Rank: 1, Strength: &strength}})
	put("kaipanla-review-v1", rotationProfessionalReview{Topics: []rotationHotTopic{{Code: "801234", Name: "题材甲", Count: 9}}})
	m.client.Transport = marketTestTransport(func(r *http.Request) (*http.Response, error) {
		t.Errorf("unexpected source refresh %s", r.URL)
		return marketTestResponse(r, 500, ""), nil
	})
	ctx := context.Background()
	report, err := m.RotationReport(ctx, date, "concept")
	if err != nil || report.Pending != 1 || len(report.Daily) != 0 {
		t.Fatalf("read before close: %+v %v", report, err)
	}
	settings := config.ResearchConfig{DeepSeekAPIKey: "test-key"}
	var calls atomic.Int32
	transport := marketTestTransport(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		return marketTestResponse(r, 200, `{"choices":[{"finish_reason":"stop","message":{"content":"{\"strong\":[\"801234\"],\"weak\":[],\"text\":\"当天强势\"}"}}]}`), nil
	})
	closeService := NewTopicResearchService(nil, m, settings)
	backfill := NewTopicResearchService(nil, m, settings)
	closeService.client.Transport = transport
	backfill.client.Transport = transport
	var group sync.WaitGroup
	group.Go(func() {
		if _, err := closeService.ArchiveCloseConcepts(ctx, date); err != nil {
			t.Error(err)
		}
	})
	group.Go(func() {
		if _, err := backfill.AnalyzeRotation(ctx, date, "concept"); err != nil {
			t.Error(err)
		}
	})
	group.Wait()
	if created, err := closeService.ArchiveCloseConcepts(ctx, date); err != nil || created {
		t.Fatalf("close replay created=%v err=%v", created, err)
	}
	report, err = m.RotationReport(ctx, date, "concept")
	if err != nil || report.Pending != 0 || len(report.Daily) != 1 || report.Daily[0].Date != date || calls.Load() != 1 {
		t.Fatalf("report=%+v calls=%d err=%v", report, calls.Load(), err)
	}
}
