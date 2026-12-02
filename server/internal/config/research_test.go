package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResearchConfigPrecedence(t *testing.T) {
	dir := t.TempDir()
	for name, body := range map[string]string{
		"settings.yaml":       "server:\n  mode: debug\nresearch:\n  deepseek_api_key: yaml-key\n  s4:\n    bucket: yaml-bucket\n  r2:\n    account_id: example-account\n    secret_access_key: yaml-secret\n",
		".env.deepseek.local": "DEEPSEEK_API_KEY=old-key\n",
		".env.reports.local":  "S4_ACCESS_KEY_ID=legacy-id\nS4_BUCKET=old-bucket\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"DEEPSEEK_API_KEY", "S4_BUCKET", "S4_ACCESS_KEY_ID", "R2_ACCOUNT_ID", "R2_SECRET_ACCESS_KEY"} {
		t.Setenv(name, "")
	}
	path := filepath.Join(dir, "settings.yaml")
	c, err := Load(path)
	if err != nil || c.Research.DeepSeekAPIKey != "yaml-key" || c.Research.S4.Bucket != "yaml-bucket" || c.Research.S4.AccessKeyID != "legacy-id" || c.Research.R2.AccountID != "example-account" || c.Research.R2.SecretAccessKey != "yaml-secret" {
		t.Fatal("expected YAML settings and legacy fallback for the missing field")
	}
	t.Setenv("DEEPSEEK_API_KEY", "env-key")
	t.Setenv("S4_BUCKET", "env-bucket")
	c, err = Load(path)
	if err != nil || c.Research.DeepSeekAPIKey != "env-key" || c.Research.S4.Bucket != "env-bucket" {
		t.Fatal("expected environment overrides")
	}
}
