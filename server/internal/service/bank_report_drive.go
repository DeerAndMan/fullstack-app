package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"fullstack-app/server/internal/model"
	"fullstack-app/server/pkg/errcode"
)

const MaxBankReportBytes = 19 << 20
const reportDriveFolder = "https://dav.jianguoyun.com/dav/ResearchReports"

// Follow signed download redirects within the provider, keeping the application password on the DAV host.
func reportDriveRedirect(req *http.Request, via []*http.Request) error {
	host := req.URL.Hostname()
	if len(via) >= 5 || via[0].Method != http.MethodGet || req.URL.Scheme != "https" ||
		req.URL.User != nil || (host != "jianguoyun.com" && !strings.HasSuffix(host, ".jianguoyun.com")) {
		return http.ErrUseLastResponse
	}
	if req.URL.Host != via[0].URL.Host {
		req.Header.Del("Authorization")
	}
	return nil
}

func legacyDriveConfigured() bool {
	return os.Getenv("JIANGUOYUN_USER") != "" && os.Getenv("JIANGUOYUN_APP_PASSWORD") != ""
}

func reportDriveRequest(ctx context.Context, client *http.Client, method, path string, body []byte) (*http.Response, error) {
	if !legacyDriveConfigured() {
		return nil, errcode.New(503, "请先配置坚果云账号和第三方应用密码。", 503)
	}
	req, err := http.NewRequestWithContext(ctx, method, reportDriveFolder+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(os.Getenv("JIANGUOYUN_USER"), os.Getenv("JIANGUOYUN_APP_PASSWORD"))
	if method == http.MethodPut {
		req.Header.Set("Content-Type", "application/pdf")
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, errcode.New(502, "连接坚果云失败，请重试。", 502)
	}
	if res.StatusCode/100 == 2 || (method == "MKCOL" && res.StatusCode == http.StatusMethodNotAllowed) {
		return res, nil
	}
	res.Body.Close()
	return nil, errcode.New(502, fmt.Sprintf("坚果云返回 HTTP %d，请检查应用授权、网盘空间和文件。", res.StatusCode), 502)
}

func reportObject(row model.BankReport) string {
	return fmt.Sprintf("/%d-%s.pdf", row.UserID, row.Digest)
}

func validReportName(name string) bool {
	return name != "" && name != "." && name != ".." && name == strings.TrimSpace(name) && utf8.ValidString(name) && utf8.RuneCountInString(name) <= 255 && !strings.ContainsAny(name, "/\\") && strings.IndexFunc(name, unicode.IsControl) == -1
}

func (s *TopicResearchService) CreateReportFolder(ctx context.Context, user, parent uint, name string) (model.BankReportEntry, error) {
	if !validReportName(name) {
		return model.BankReportEntry{}, errcode.New(400, "请输入有效文件夹名称，不能包含斜杠或首尾空格。", 400)
	}
	return s.repo.CreateBankReportFolder(ctx, user, parent, name)
}

func (s *TopicResearchService) ReportFolders(ctx context.Context, user uint) ([]model.BankReportEntry, error) {
	return s.repo.BankReportFolders(ctx, user)
}

func (s *TopicResearchService) ImportBankReport(ctx context.Context, user, parent uint, name string, data []byte, category string) (model.BankReport, error) {
	row := model.BankReport{UserID: user, Title: strings.TrimSpace(strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))), Category: strings.TrimSpace(category), Status: "pending"}
	if !validReportName(name) || len(data) > MaxBankReportBytes || !bytes.HasPrefix(data, []byte("%PDF-")) || !strings.EqualFold(filepath.Ext(name), ".pdf") || row.Title == "" || utf8.RuneCountInString(row.Title) > 255 || utf8.RuneCountInString(row.Category) > 60 {
		return row, errcode.New(400, "请选择 19 MiB 以内的 PDF。标题最长 255 字，分类最长 60 字。", 400)
	}
	row.Digest = fmt.Sprintf("%x", sha256.Sum256(data))
	now := time.Now()
	row.Storage, row.NextBackupAt = "s4", &now
	return s.repo.ImportReportFile(ctx, parent, name, row, func(file model.BankReport) error {
		res, err := s.requestReportObject(ctx, false, http.MethodPut, file, data)
		if err != nil {
			return err
		}
		return res.Body.Close()
	})
}

func (s *TopicResearchService) downloadReport(ctx context.Context, row model.BankReport) ([]byte, error) {
	if row.Storage == "s4" {
		data, err := s.readStoredReport(ctx, false, row)
		if err != nil && ctx.Err() == nil && row.BackedUp && s.ReportBackupConfigured() {
			return s.readStoredReport(ctx, true, row)
		}
		return data, err
	}
	res, err := reportDriveRequest(ctx, s.driveClient, http.MethodGet, reportObject(row), nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	return verifiedReportPDF(res.Body, row)
}

func verifiedReportPDF(body io.Reader, row model.BankReport) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(body, MaxBankReportBytes+1))
	if err != nil || len(data) > MaxBankReportBytes || fmt.Sprintf("%x", sha256.Sum256(data)) != row.Digest {
		return nil, errcode.New(502, "网盘原件与索引不一致，请重新导入原 PDF。", 502)
	}
	return data, nil
}

func (s *TopicResearchService) BankReportPDF(ctx context.Context, user, id uint) ([]byte, error) {
	row, err := s.repo.BankReport(ctx, user, id)
	if err != nil {
		return nil, err
	}
	return s.downloadReport(ctx, row)
}

func (s *TopicResearchService) BankReports(ctx context.Context, user uint) ([]model.BankReport, error) {
	return s.repo.BankReports(ctx, user)
}

type BankReportMetadata struct {
	Title       string `json:"title"`
	Institution string `json:"institution"`
	Category    string `json:"category"`
	Published   string `json:"published"`
}

func (s *TopicResearchService) EditBankReport(ctx context.Context, user, id uint, meta BankReportMetadata) (model.BankReport, error) {
	title, bank, category := strings.TrimSpace(meta.Title), strings.TrimSpace(meta.Institution), strings.TrimSpace(meta.Category)
	if title == "" || utf8.RuneCountInString(title) > 255 || utf8.RuneCountInString(bank) > 100 || utf8.RuneCountInString(category) > 60 {
		return model.BankReport{}, errcode.ErrBadRequest
	}
	if _, err := time.Parse("2006-01-02", meta.Published); meta.Published != "" && err != nil {
		return model.BankReport{}, errcode.ErrBadRequest
	}
	return s.repo.EditBankReport(ctx, user, id, map[string]any{"title": title, "institution": bank, "category": category, "published": meta.Published})
}

func (s *TopicResearchService) RetryBankReport(ctx context.Context, user, id uint) (model.BankReport, error) {
	return s.repo.RetryBankReport(ctx, user, id)
}
