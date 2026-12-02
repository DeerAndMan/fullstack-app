package service

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"fullstack-app/server/internal/model"
)

func usesReportLibrary(skills []ResearchSkill) bool {
	return slices.ContainsFunc(skills, func(skill ResearchSkill) bool { return skill.seedKey == skillReportLibrary })
}

var reportNumber = regexp.MustCompile(`研报\s*[#＃]\s*([0-9]+)`)
var reportAliases = strings.NewReplacer("goldman sachs", "高盛", "goldman_sachs", "高盛", "morgan stanley", "摩根士丹利", "大摩", "摩根士丹利", "outlook", "展望")

func reportTerms(query string) []string {
	query = reportAliases.Replace(strings.ToLower(query))
	terms := map[string]bool{}
	var word []rune
	flush := func() {
		if len(word) > 1 {
			terms[string(word)] = true
		}
		word = nil
	}
	var last rune
	for _, c := range query {
		switch {
		case unicode.Is(unicode.Han, c):
			flush()
			if last != 0 {
				terms[string([]rune{last, c})] = true
			}
			last = c
		case unicode.IsLetter(c) || unicode.IsDigit(c):
			last = 0
			word = append(word, c)
		default:
			flush()
			last = 0
		}
	}
	flush()
	delete(terms, "研报")
	out := make([]string, 0, len(terms))
	for term := range terms {
		out = append(out, term)
	}
	return out
}

func reportScore(text string, terms []string) int {
	text = reportAliases.Replace(strings.ToLower(text))
	score := 0
	for _, term := range terms {
		if strings.Contains(text, term) {
			score++
		}
	}
	return score
}

type reportHit struct {
	score  int
	source ResearchSource
}

func (s *TopicResearchService) libraryEvidence(ctx context.Context, user uint, question string, ref *ResearchRunView) ResearchReport {
	report := ResearchReport{Topics: []string{"研报知识库"}, Match: "all", Candidates: []ResearchCandidate{}, Sources: []ResearchSource{}, Notes: []string{}}
	previous := map[string]bool{}
	if ref != nil && ref.Result != nil {
		for _, src := range ref.Result.Sources {
			previous[src.ID] = true
		}
	}
	var id uint64
	if m := reportNumber.FindStringSubmatch(question); m != nil {
		id, _ = strconv.ParseUint(m[1], 10, 32)
	}
	terms := reportTerms(question)
	var hits []reportHit
	err := s.repo.VisitBankReports(ctx, user, uint(id), func(row model.BankReport) {
		meta := strings.Join([]string{row.Title, row.Institution, row.Published, row.Category, row.SuggestedCategory}, " ")
		analysis := row.Summary + "\n展望：" + row.Outlook + "\n关注方向：" + row.Watch
		score := 5*reportScore(meta, terms) + 2*reportScore(analysis, terms)
		page, excerpt, best := 1, "", -1
		for i, p := range strings.Split(row.Extract, "\f") {
			runes := []rune(p)
			for start := 0; start < len(runes); start += 520 {
				passage := string(runes[start:min(start+650, len(runes))])
				if n := reportScore(passage, terms); n > best {
					best = n
					page = i + 1
					excerpt = passage
				}
			}
		}
		score += max(0, best)
		label := fmt.Sprintf("R%d", row.ID)
		if previous[label] {
			score += 2
		}
		if id == 0 && score == 0 && len(terms) > 0 && !strings.Contains(question, "哪些研报") && !strings.Contains(question, "知识库") {
			return
		}
		hits = append(hits, reportHit{score, ResearchSource{ID: label, Provider: row.Institution, Title: row.Title, Date: row.Published, Kind: "original",
			URL: fmt.Sprintf("/reports?id=%d&page=%d", row.ID, page), Excerpt: fmt.Sprintf("第 %d 页 · %s", page, excerpt), content: analysis}})
		slices.SortStableFunc(hits, func(a, b reportHit) int { return b.score - a.score })
		hits = hits[:min(6, len(hits))]
	})
	if err != nil {
		report.Conclusion = "研报索引读取失败，请重试。"
		return report
	}
	for _, hit := range hits {
		report.Sources = append(report.Sources, hit.source)
		// Persist the digest with its citation so a saved answer can be audited later.
		report.Notes = append(report.Notes, hit.source.ID+" · "+hit.source.Title+"\n"+hit.source.content)
	}
	if len(hits) == 0 {
		report.Conclusion = "当前账号没有匹配且已完成提炼的研报。"
	}
	return report
}
