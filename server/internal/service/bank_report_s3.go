package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"fullstack-app/server/internal/model"
	"fullstack-app/server/pkg/errcode"
	"github.com/aws/aws-sdk-go-v2/aws"
	v4 "github.com/aws/aws-sdk-go-v2/aws/signer/v4"
	"github.com/aws/smithy-go/encoding/httpbinding"
	"go.uber.org/zap"
)

type reportStore struct {
	name, base, region string
	credentials        aws.Credentials
}

var reportBucketName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$`)
var cloudflareAccount = regexp.MustCompile(`^[a-fA-F0-9]{32}$`)

func (s *TopicResearchService) reportStore(backup bool) (reportStore, bool) {
	settings := s.settings.S4
	store := reportStore{name: "缤纷云 S4", region: "cn-east-1"}
	if backup {
		settings = s.settings.R2.ObjectStorageConfig
		store.name, store.region = "Cloudflare R2", "auto"
	}
	bucket := settings.Bucket
	if !reportBucketName.MatchString(bucket) {
		return store, false
	}
	if backup {
		account := s.settings.R2.AccountID
		if !cloudflareAccount.MatchString(account) {
			return store, false
		}
		store.base = fmt.Sprintf("https://%s.r2.cloudflarestorage.com/%s", account, bucket)
	} else {
		store.base = "https://" + bucket + ".s3.bitiful.net"
	}
	store.credentials = aws.Credentials{AccessKeyID: settings.AccessKeyID, SecretAccessKey: settings.SecretAccessKey}
	return store, store.credentials.HasKeys()
}

func (s *TopicResearchService) ReportDriveConfigured() bool  { _, ok := s.reportStore(false); return ok }
func (s *TopicResearchService) ReportBackupConfigured() bool { _, ok := s.reportStore(true); return ok }

func (s *TopicResearchService) requestReportObject(ctx context.Context, backup bool, method string, row model.BankReport, data []byte) (*http.Response, error) {
	object := "/reports" + reportObject(row)
	if row.FilePath != "" {
		object = fmt.Sprintf("/reports/%d/%s", row.UserID, row.FilePath)
	}
	return s.requestStorageObject(ctx, backup, method, object, "application/pdf", data)
}

func (s *TopicResearchService) requestStorageObject(ctx context.Context, backup bool, method, object, contentType string, data []byte) (*http.Response, error) {
	store, ok := s.reportStore(backup)
	if !ok {
		return nil, errcode.New(503, store.name+" 的桶或密钥尚未配置完整。", 503)
	}
	req, err := http.NewRequestWithContext(ctx, method, store.base+httpbinding.EscapePath(object, false), bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if method == http.MethodPut {
		req.Header.Set("Content-Type", contentType)
	}
	hash := fmt.Sprintf("%x", sha256.Sum256(data))
	req.Header.Set("X-Amz-Content-Sha256", hash)
	if err := v4.NewSigner(func(o *v4.SignerOptions) { o.DisableURIPathEscaping = true }).SignHTTP(ctx, store.credentials, req, hash, "s3", store.region, time.Now()); err != nil {
		return nil, err
	}
	client := *s.driveClient
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return nil, errcode.New(502, store.name+" 连接失败，请重试。", 502)
	}
	if res.StatusCode/100 != 2 {
		res.Body.Close()
		return nil, errcode.New(502, fmt.Sprintf("%s 返回 HTTP %d，请检查桶名及读写权限。", store.name, res.StatusCode), 502)
	}
	return res, nil
}

func (s *TopicResearchService) readStoredReport(ctx context.Context, backup bool, row model.BankReport) ([]byte, error) {
	res, err := s.requestReportObject(ctx, backup, http.MethodGet, row, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	return verifiedReportPDF(res.Body, row)
}

func (s *TopicResearchService) replicateReport(ctx context.Context, row model.BankReport) error {
	data, err := s.readStoredReport(ctx, false, row)
	if err != nil {
		return err
	}
	res, err := s.requestReportObject(ctx, true, http.MethodPut, row, data)
	if err != nil {
		return err
	}
	return res.Body.Close()
}

func (s *TopicResearchService) runReportBackups(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		if !s.ReportBackupConfigured() || !s.ReportDriveConfigured() {
			continue
		}
		row, err := s.repo.ClaimReportBackup(ctx, time.Now())
		if err != nil {
			zap.L().Warn("claim report backup", zap.Error(err))
			continue
		}
		if row == nil {
			continue
		}
		job, cancel := context.WithTimeout(ctx, 2*time.Minute)
		err = s.replicateReport(job, *row)
		cancel()
		if err == nil {
			err = s.repo.CompleteReportBackup(ctx, *row)
		}
		if err != nil && ctx.Err() == nil {
			zap.L().Warn("retry report backup later", zap.Uint("report", row.ID), zap.Error(err))
		}
	}
}
