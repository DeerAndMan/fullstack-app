package config

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/viper"
	"github.com/subosito/gotenv"
	"go.uber.org/zap"
)

type ObjectStorageConfig struct {
	Bucket          string `mapstructure:"bucket"`
	AccessKeyID     string `mapstructure:"access_key_id"`
	SecretAccessKey string `mapstructure:"secret_access_key"`
}

type ResearchConfig struct {
	DeepSeekAPIKey string              `mapstructure:"deepseek_api_key"`
	S4             ObjectStorageConfig `mapstructure:"s4"`
	R2             struct {
		ObjectStorageConfig `mapstructure:",squash"`
		AccountID           string `mapstructure:"account_id"`
	} `mapstructure:"r2"`
}

type Config struct {
	Research ResearchConfig `mapstructure:"research"`
	Server   ServerConfig   `mapstructure:"server"`
	MySQL    MySQLConfig    `mapstructure:"mysql"`
	Redis    RedisConfig    `mapstructure:"redis"`
	JWT      JWTConfig      `mapstructure:"jwt"`
	Upload   UploadConfig   `mapstructure:"upload"`
	CORS     CORSConfig     `mapstructure:"cors"`
	AI       AIConfig       `mapstructure:"ai"`
}

type AIConfig struct {
	BaseURL string `mapstructure:"base_url"`
	Token   string `mapstructure:"token"`
}

type ServerConfig struct {
	Port int    `mapstructure:"port"`
	Mode string `mapstructure:"mode"` // debug / release
}

type MySQLConfig struct {
	Host         string `mapstructure:"host"`
	Port         int    `mapstructure:"port"`
	Username     string `mapstructure:"username"`
	Password     string `mapstructure:"password"`
	Database     string `mapstructure:"database"`
	MaxIdleConns int    `mapstructure:"max_idle_conns"`
	MaxOpenConns int    `mapstructure:"max_open_conns"`
}

func (c *MySQLConfig) DSN() string {
	return fmt.Sprintf("%s:%s@tcp(%s:%d)/%s?charset=utf8mb4&parseTime=True&loc=Local",
		c.Username, c.Password, c.Host, c.Port, c.Database)
}

type RedisConfig struct {
	Host     string `mapstructure:"host"`
	Port     int    `mapstructure:"port"`
	Password string `mapstructure:"password"`
	DB       int    `mapstructure:"db"`
}

func (c *RedisConfig) Addr() string {
	return fmt.Sprintf("%s:%d", c.Host, c.Port)
}

type JWTConfig struct {
	AccessExpire  float64 `mapstructure:"access_expire"`  // 单位：小时，支持小数（如 0.1 表示 6 分钟）
	RefreshExpire float64 `mapstructure:"refresh_expire"` // 单位：小时，支持小数
}

type UploadConfig struct {
	Path      string   `mapstructure:"path"`
	MaxSize   int64    `mapstructure:"max_size"` // MB
	AllowExts []string `mapstructure:"allow_exts"`
}

type CORSConfig struct {
	AllowOrigins []string `mapstructure:"allow_origins"`
}

func Load(path string) (*Config, error) {
	v := viper.New()
	v.SetConfigFile(path)
	v.SetEnvPrefix("APP")
	// 将嵌套 key 的点替换为下划线，使 APP_MYSQL_HOST 这类环境变量能覆盖 mysql.host
	v.SetEnvKeyReplacer(strings.NewReplacer(".", "_"))
	v.AutomaticEnv()

	if err := v.ReadInConfig(); err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}

	// Older debug installations may still keep these settings in adjacent dotenv files.
	for file, bindings := range map[string]map[string]string{
		".env.deepseek.local": {"deepseek_api_key": "DEEPSEEK_API_KEY"},
		".env.reports.local": {
			"s4.bucket": "S4_BUCKET", "s4.access_key_id": "S4_ACCESS_KEY_ID", "s4.secret_access_key": "S4_SECRET_ACCESS_KEY",
			"r2.bucket": "R2_BUCKET", "r2.account_id": "R2_ACCOUNT_ID", "r2.access_key_id": "R2_ACCESS_KEY_ID", "r2.secret_access_key": "R2_SECRET_ACCESS_KEY",
		},
	} {
		var legacy gotenv.Env
		if v.GetString("server.mode") == "debug" {
			var err error
			legacy, err = gotenv.Read(filepath.Join(filepath.Dir(path), file))
			if err != nil && !os.IsNotExist(err) {
				return nil, fmt.Errorf("could not read legacy config %s", file)
			}
		}
		for field, env := range bindings {
			key := "research." + field
			v.SetDefault(key, legacy[env])
			if err := v.BindEnv(key, env); err != nil {
				return nil, err
			}
		}
	}

	var cfg Config
	if err := v.Unmarshal(&cfg); err != nil {
		return nil, fmt.Errorf("unmarshal config: %w", err)
	}

	zap.L().Info("config loaded", zap.String("file", path))
	return &cfg, nil
}
