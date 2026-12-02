package repository

import (
	"context"
	"time"

	"fullstack-app/server/internal/model"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *TopicResearchRepository) BankReports(ctx context.Context, user uint) ([]model.BankReport, error) {
	rows := []model.BankReport{}
	err := r.db.WithContext(ctx).Where("user_id = ?", user).Omit("extract").Order("id desc").Find(&rows).Error
	return rows, err
}

func (r *TopicResearchRepository) BankReport(ctx context.Context, user, id uint) (model.BankReport, error) {
	var row model.BankReport
	err := r.db.WithContext(ctx).Where("user_id = ? AND id = ?", user, id).First(&row).Error
	return row, err
}

func (r *TopicResearchRepository) AddBankReport(ctx context.Context, row model.BankReport) (model.BankReport, error) {
	db := r.db.WithContext(ctx)
	if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
		return row, err
	}
	// A re-import of a legacy WebDAV object promotes it to S4 without changing its metadata.
	if row.Storage == "s4" {
		err := db.Model(&model.BankReport{}).Where("user_id = ? AND digest = ?", row.UserID, row.Digest).
			Where("storage IS NULL OR storage <> ?", row.Storage).
			Updates(map[string]any{"storage": row.Storage, "next_backup_at": row.NextBackupAt}).Error
		if err != nil {
			return row, err
		}
	}
	var saved model.BankReport
	err := db.Where("user_id = ? AND digest = ?", row.UserID, row.Digest).Omit("extract").First(&saved).Error
	return saved, err
}

func (r *TopicResearchRepository) EditBankReport(ctx context.Context, user, id uint, fields map[string]any) (model.BankReport, error) {
	db := r.db.WithContext(ctx).Model(&model.BankReport{}).Where("user_id = ? AND id = ?", user, id)
	if err := db.Updates(fields).Error; err != nil {
		return model.BankReport{}, err
	}
	return r.BankReport(ctx, user, id)
}

func (r *TopicResearchRepository) RetryBankReport(ctx context.Context, user, id uint) (model.BankReport, error) {
	err := r.db.WithContext(ctx).Model(&model.BankReport{}).Where("user_id = ? AND id = ? AND status = 'failed'", user, id).
		Updates(map[string]any{"status": "pending", "error_text": ""}).Error
	if err != nil {
		return model.BankReport{}, err
	}
	return r.BankReport(ctx, user, id)
}

// Claim one pending job, including an abandoned claim left by a stopped server.
func (r *TopicResearchRepository) ClaimBankReport(ctx context.Context, claim string) (*model.BankReport, error) {
	db := r.db.WithContext(ctx)
	now := time.Now()
	eligible := "status = 'pending' OR (status = 'processing' AND started_at < ?)"
	cutoff := now.Add(-15 * time.Minute)
	var row model.BankReport
	err := db.Where(eligible, cutoff).Order("id").Limit(1).Find(&row).Error
	if err == nil && row.ID == 0 {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	result := db.Model(&model.BankReport{}).Where("id = ?", row.ID).Where(eligible, cutoff).
		Updates(map[string]any{"status": "processing", "claim": claim, "started_at": now})
	if result.Error != nil || result.RowsAffected == 0 {
		return nil, result.Error
	}
	row.Claim = claim
	return &row, nil
}

func (r *TopicResearchRepository) FinishBankReport(ctx context.Context, row *model.BankReport, fields map[string]any) error {
	fields["claim"] = ""
	fields["started_at"] = nil
	return r.db.WithContext(ctx).Model(&model.BankReport{}).Where("id = ? AND claim = ?", row.ID, row.Claim).Updates(fields).Error
}

// Stream the owner's searchable documents in batches so retrieval memory stays bounded.
func (r *TopicResearchRepository) VisitBankReports(ctx context.Context, user, id uint, visit func(model.BankReport)) error {
	q := r.db.WithContext(ctx).Where("user_id = ? AND status = 'ready'", user)
	if id != 0 {
		q = q.Where("id = ?", id)
	}
	var rows []model.BankReport
	return q.FindInBatches(&rows, 8, func(_ *gorm.DB, _ int) error {
		for _, row := range rows {
			visit(row)
		}
		return ctx.Err()
	}).Error
}

// Postpone the next attempt before copying. After a crash the same content-addressed key can be copied again.
func (r *TopicResearchRepository) ClaimReportBackup(ctx context.Context, now time.Time) (*model.BankReport, error) {
	db := r.db.WithContext(ctx)
	due := db.Model(&model.BankReport{}).Where("storage = ? AND backed_up = ? AND next_backup_at <= ?", "s4", false, now)
	var row model.BankReport
	result := due.Session(&gorm.Session{}).Select("id", "user_id", "digest").Order("next_backup_at, id").Limit(1).Find(&row)
	if result.Error != nil || row.ID == 0 {
		return nil, result.Error
	}
	claim := due.Where("id = ?", row.ID).Update("next_backup_at", now.Add(3*time.Minute))
	if claim.Error != nil || claim.RowsAffected == 0 {
		return nil, claim.Error
	}
	return &row, nil
}

func (r *TopicResearchRepository) CompleteReportBackup(ctx context.Context, id uint) error {
	return r.db.WithContext(ctx).Model(&model.BankReport{}).Where("id = ?", id).
		Updates(map[string]any{"backed_up": true, "next_backup_at": nil}).Error
}
