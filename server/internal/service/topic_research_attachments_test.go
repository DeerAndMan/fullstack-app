package service

import (
	"context"
	"io"
	"net/http"
	"regexp"
	"testing"

	"fullstack-app/server/internal/config"
)

func TestResearchAttachmentsKeepSameNamedFilesInDistinctDatedObjects(t *testing.T) {
	uploads := []ResearchUpload{{Name: "财报.pdf", Data: []byte("%PDF-first")}, {Name: "财报.pdf", Data: []byte("%PDF-second")}}
	files, info, total, err := prepareResearchFiles(uploads)
	if err != nil || len(info) != 2 || total != len(uploads[0].Data)+len(uploads[1].Data) {
		t.Fatalf("prepare attachments: %v", err)
	}
	s := NewTopicResearchService(nil, nil, config.ResearchConfig{S4: config.ObjectStorageConfig{
		Bucket: "research-test", AccessKeyID: "test", SecretAccessKey: "test",
	}})
	objects := map[string]string{}
	keyPattern := regexp.MustCompile(`^/ai-query-attachments/[0-9]{4}-[0-9]{2}-[0-9]{2}/42/[0-9a-f]{32}\.pdf$`)
	s.driveClient.Transport = marketTestTransport(func(req *http.Request) (*http.Response, error) {
		key := req.URL.Path
		if !keyPattern.MatchString(key) || req.Header.Get("Authorization") == "" {
			t.Fatalf("invalid object request %s", key)
		}
		switch req.Method {
		case http.MethodPut:
			body, err := io.ReadAll(req.Body)
			if err != nil {
				return nil, err
			}
			objects[key] = string(body)
		case http.MethodDelete:
			delete(objects, key)
		}
		return marketTestResponse(req, 200, objects[key]), nil
	})
	ctx := context.Background()
	if err := s.uploadResearchFiles(ctx, 42, files, uploads); err != nil || len(objects) != 2 {
		t.Fatalf("upload: %v, count: %d", err, len(objects))
	}
	for i, file := range files {
		data, err := s.readResearchFile(ctx, file)
		if err != nil || string(data) != string(uploads[i].Data) {
			t.Fatalf("read %s: %v", file.Name, err)
		}
	}
	objects["/"+files[0].ObjectKey] = string(uploads[1].Data)
	if _, err := s.readResearchFile(ctx, files[0]); err == nil {
		t.Fatal("accepted mismatched object")
	}
	s.discardResearchFiles(files)
	if len(objects) != 0 {
		t.Fatal("failed run left uploaded files")
	}
}

func TestDeepSeekAttachmentFileProtocol(t *testing.T) {
	s := NewTopicResearchService(nil, nil, config.ResearchConfig{DeepSeekAPIKey: "test-key"})
	for _, tt := range []struct{ name, purpose string }{
		{"年报.pdf", "rich_layout_recognition"}, {"说明.doc", "rich_layout_recognition"}, {"合同.docx", "rich_layout_recognition"}, {"概述.pptx", "rich_layout_recognition"},
		{"数据.xls", "user_data"}, {"数据.xlsx", "user_data"}, {"表格.csv", "user_data"}, {"笔记.txt", "user_data"}, {"笔记.MD", "user_data"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			s.client.Transport = marketTestTransport(func(req *http.Request) (*http.Response, error) {
				if req.URL.String() != researchEndpoint+"/files" || req.Header.Get("Authorization") != "Bearer test-key" {
					t.Fatal("incorrect file endpoint or credentials")
				}
				form, err := req.MultipartReader()
				if err != nil {
					t.Fatal(err)
				}
				part, err := form.NextPart()
				if err != nil || part.FormName() != "purpose" {
					t.Fatal("purpose must precede file")
				}
				purpose, err := io.ReadAll(part)
				if err != nil || string(purpose) != tt.purpose {
					t.Fatalf("unexpected purpose %q", purpose)
				}
				for {
					part, err = form.NextPart()
					if err != nil {
						t.Fatal(err)
					}
					if part.FormName() == "file" {
						break
					}
				}
				raw, err := io.ReadAll(part)
				if err != nil || part.FileName() != tt.name || string(raw) != "fixture" {
					t.Fatal("file part mismatch")
				}
				return marketTestResponse(req, 200, `{"id":"file-api-example","expires_at":2000000000}`), nil
			})
			parsed, err := s.parseDeepSeekFile(context.Background(), s.client, tt.name, []byte("fixture"))
			if err != nil || parsed.ID != "file-api-example" || parsed.ExpiresAt != 2000000000 {
				t.Fatalf("parse: %+v %v", parsed, err)
			}
		})
	}
}
