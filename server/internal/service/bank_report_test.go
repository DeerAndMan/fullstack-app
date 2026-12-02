package service

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"fullstack-app/server/internal/config"
	"fullstack-app/server/internal/model"
)

func TestBankReportChunksRetainDensePagesAndTail(t *testing.T) {
	first := strings.Repeat("文", 24002)
	chunks := reportChunks([]string{first, "", "末页观点"})
	joined := strings.Join(chunks, "")
	if len(chunks) != 2 || strings.Count(joined, "文") != 24002 || !strings.Contains(chunks[1], "[PDF 第 1 页] 文文") || !strings.Contains(chunks[1], "[PDF 第 3 页] 末页观点") {
		t.Fatal("chunk boundaries lost text or page labels")
	}
}

func TestBankReportPreviewVerifiesCloudObject(t *testing.T) {
	t.Setenv("JIANGUOYUN_USER", "test")
	t.Setenv("JIANGUOYUN_APP_PASSWORD", "test")
	const original = "%PDF-1.4 test"
	row := model.BankReport{UserID: 17, Digest: fmt.Sprintf("%x", sha256.Sum256([]byte(original)))}
	s := NewTopicResearchService(nil, nil, config.ResearchConfig{})
	body := original
	s.driveClient.Transport = marketTestTransport(func(req *http.Request) (*http.Response, error) {
		user, password, ok := req.BasicAuth()
		if req.URL.String() != reportDriveFolder+reportObject(row) || req.Method != "GET" || !ok || user != "test" || password != "test" {
			t.Fatal("invalid authenticated PDF request")
		}
		return marketTestResponse(req, 200, body), nil
	})
	if data, err := s.downloadReport(context.Background(), row); err != nil || string(data) != original {
		t.Fatal("PDF did not round trip")
	}
	body = "changed"
	if _, err := s.downloadReport(context.Background(), row); err == nil {
		t.Fatal("expected mismatched file to be rejected")
	}
}

func TestReportLibraryUnderstandsBankAliases(t *testing.T) {
	for _, pair := range [][2]string{{"高盛 2027 年展望", "Goldman_Sachs_China_2027_Outlook"}, {"大摩", "Morgan Stanley"}} {
		if got := reportScore(pair[1], reportTerms(pair[0])); got == 0 {
			t.Fatalf("no match for %q", pair[0])
		}
	}
}

func TestReportObjectBackupAndFailover(t *testing.T) {
	var settings config.ResearchConfig
	settings.S4 = config.ObjectStorageConfig{Bucket: "reports-test", AccessKeyID: "S4_test", SecretAccessKey: "local-test-secret"}
	settings.R2.ObjectStorageConfig = config.ObjectStorageConfig{Bucket: "reports-test", AccessKeyID: "R2_test", SecretAccessKey: "local-test-secret"}
	settings.R2.AccountID = strings.Repeat("a", 32)
	const original = "%PDF-1.7 fixture"
	row := model.BankReport{Storage: "s4", UserID: 1, Digest: fmt.Sprintf("%x", sha256.Sum256([]byte(original)))}
	s := NewTopicResearchService(nil, nil, settings)
	var backup string
	var breakPrimary bool
	s.driveClient.Transport = marketTestTransport(func(req *http.Request) (*http.Response, error) {
		isBackup := strings.HasSuffix(req.Host, ".r2.cloudflarestorage.com")
		scope := "S4_test"
		path := "/reports" + reportObject(row)
		if isBackup {
			scope = "R2_test"
			path = "/reports-test" + path
		}
		if req.URL.Path != path || !strings.Contains(req.Header.Get("Authorization"), "Credential="+scope+"/") || req.Header.Get("X-Amz-Content-Sha256") == "" {
			t.Fatal("wrong signed object request")
		}
		if isBackup && req.Method == "PUT" {
			data, err := io.ReadAll(req.Body)
			if err != nil {
				return nil, err
			}
			backup = string(data)
			return marketTestResponse(req, 200, ""), nil
		}
		if isBackup {
			return marketTestResponse(req, 200, backup), nil
		}
		if breakPrimary {
			return marketTestResponse(req, 200, "corrupted"), nil
		}
		return marketTestResponse(req, 200, original), nil
	})
	ctx := context.Background()
	if err := s.replicateReport(ctx, row); err != nil || backup != original {
		t.Fatalf("backup: %v", err)
	}
	breakPrimary = true
	if _, err := s.downloadReport(ctx, row); err == nil {
		t.Fatal("unconfirmed backup served")
	}
	row.BackedUp = true
	if data, err := s.downloadReport(ctx, row); err != nil || string(data) != original {
		t.Fatalf("fallback: %v", err)
	}
	backup = "corrupted"
	if _, err := s.downloadReport(ctx, row); err == nil {
		t.Fatal("corrupt backup served")
	}
}

func TestReportDirectoryObjectKeys(t *testing.T) {
	var settings config.ResearchConfig
	settings.S4 = config.ObjectStorageConfig{Bucket: "reports-test", AccessKeyID: "test", SecretAccessKey: "test"}
	settings.R2.ObjectStorageConfig = settings.S4
	settings.R2.AccountID = strings.Repeat("a", 32)
	s := NewTopicResearchService(nil, nil, settings)
	row := model.BankReport{UserID: 14, FilePath: "高盛/2027 Outlook/展望 #1+50%?.pdf"}
	for _, backup := range []bool{false, true} {
		prefix := "/reports/14/"
		if backup {
			prefix = "/reports-test" + prefix
		}
		s.driveClient.Transport = marketTestTransport(func(req *http.Request) (*http.Response, error) {
			if req.URL.Path != prefix+row.FilePath || req.URL.RawQuery != "" || req.URL.Fragment != "" || !strings.HasSuffix(req.URL.EscapedPath(), "/%E5%B1%95%E6%9C%9B%20%231%2B50%25%3F.pdf") {
				t.Fatalf("incorrect object key: %s", req.URL.EscapedPath())
			}
			return marketTestResponse(req, 200, ""), nil
		})
		res, err := s.requestReportObject(context.Background(), backup, http.MethodGet, row, nil)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
	}
	for _, invalid := range []string{"", ".", "..", "A/B", "A\\B", "file\n.pdf", " trailing "} {
		if validReportName(invalid) {
			t.Fatalf("accepted invalid name %q", invalid)
		}
	}
}
