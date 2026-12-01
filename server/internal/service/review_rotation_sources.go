package service

import (
	"context"
	"encoding/json"
	"net/url"

	"fullstack-app/server/internal/reviewlog"
)

type rotationHotTopic struct {
	Code  string `json:"code"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}
type rotationProfessionalReview struct {
	URL    string             `json:"url"`
	Topics []rotationHotTopic `json:"topics"`
}

func (s *MarketService) professionalReview(ctx context.Context, date string) (rotationProfessionalReview, error) {
	q := url.Values{"a": {"GetPlateInfo_w38"}, "c": {"HisLimitResumption"}, "apiv": {"w42"}, "Date": {date}, "Index": {"0"}, "st": {"12"}}
	finish := reviewlog.Begin("读取开盘啦题材复盘", "GET "+kplHistory+"?"+q.Encode())
	raw, err := s.request(ctx, kplHistory, q)
	finish(err)
	if err != nil {
		return rotationProfessionalReview{}, err
	}
	var result struct {
		Status json.Number `json:"errcode"`
		Date   string
		List   []struct {
			ZSCode, ZSName string
			Num            *int
		}
	}
	if json.Unmarshal(raw, &result) != nil || result.Status.String() != "0" || result.Date != date || result.List == nil {
		return rotationProfessionalReview{}, errMarketSession
	}
	review := rotationProfessionalReview{URL: kplHistory + "?" + q.Encode(), Topics: []rotationHotTopic{}}
	seen := map[string]bool{}
	for _, r := range result.List {
		// The feed can also return catch-all categories without a tradable board code.
		if !rotationCode.MatchString(r.ZSCode) {
			continue
		}
		if r.ZSName == "" || r.Num == nil || *r.Num < 0 || seen[r.ZSCode] {
			return rotationProfessionalReview{}, errMarketData
		}
		seen[r.ZSCode] = true
		review.Topics = append(review.Topics, rotationHotTopic{r.ZSCode, r.ZSName, *r.Num})
	}
	return review, nil
}
