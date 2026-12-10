package database

import (
	"fmt"
	"time"

	"fullstack-app/server/internal/config"
	"fullstack-app/server/internal/model"

	"go.uber.org/zap"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func NewMySQL(cfg *config.MySQLConfig, serverMode string) (*gorm.DB, error) {
	logLevel := logger.Warn
	if serverMode == "release" {
		logLevel = logger.Error
	}
	if cfg.Host == "" {
		return nil, fmt.Errorf("mysql host is required")
	}

	db, err := gorm.Open(mysql.Open(cfg.DSN()), &gorm.Config{
		Logger:                                   logger.Default.LogMode(logLevel),
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		return nil, fmt.Errorf("connect mysql: %w", err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql.DB: %w", err)
	}
	sqlDB.SetMaxIdleConns(cfg.MaxIdleConns)
	sqlDB.SetMaxOpenConns(cfg.MaxOpenConns)
	sqlDB.SetConnMaxLifetime(time.Hour)

	zap.L().Info("mysql connected", zap.String("host", cfg.Host), zap.String("database", cfg.Database))
	return db, nil
}

func AutoMigrate(db *gorm.DB) error {
	if err := db.AutoMigrate(
		&model.User{},
		&model.Role{},
		&model.Menu{},
		&model.SysUserRole{},
		&model.SysMenuRole{},
		&model.XqSubscription{},
		&model.XqThemeContent{},
		&model.Image{},
		&model.Energy{},
		&model.Summary{},
		&model.JyData{},
		&model.TradeDailySummary{},
		&model.MarketReviewDay{},
		&model.MarketReviewStudy{},
		&model.MarketReviewNote{},
		&model.TopicResearchSkillGroup{},
		&model.TopicResearchSkill{},
		&model.TopicResearchRun{},
		&model.TopicResearchFile{},
		&model.BankReportEntry{},
		&model.BankReport{},
	); err != nil {
		return err
	}
	// Earlier installations stored the bytes in a required content column. Keep
	// existing bytes readable while allowing new S4-backed rows to omit them.
	var requiredContent int64
	if err := db.Raw(`SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'topic_research_files'
    AND column_name = 'content' AND is_nullable = 'NO'`).Scan(&requiredContent).Error; err != nil {
		return err
	}
	if requiredContent != 0 {
		if err := db.Exec("ALTER TABLE topic_research_files MODIFY COLUMN content LONGBLOB NULL").Error; err != nil {
			return err
		}
	}
	// Identical PDFs can be filed in different directories. EntryID now identifies a file.
	if db.Migrator().HasIndex(&model.BankReport{}, "idx_bank_report_file") {
		return db.Migrator().DropIndex(&model.BankReport{}, "idx_bank_report_file")
	}
	return nil
}
