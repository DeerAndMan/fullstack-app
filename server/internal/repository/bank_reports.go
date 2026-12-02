package repository

import (
	"context"
	"fmt"
	"time"

	"fullstack-app/server/internal/model"
	"fullstack-app/server/pkg/errcode"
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

func (r *TopicResearchRepository) BankReportFolders(ctx context.Context, user uint) ([]model.BankReportEntry, error) {
	folders := []model.BankReportEntry{}
	err := r.db.WithContext(ctx).Where("user_id = ? AND is_folder = ?", user, true).Order("path").Find(&folders).Error
	return folders, err
}

// Reserve before uploading so concurrent imports can never overwrite another indexed file.
func reserveReportEntry(tx *gorm.DB, user, parent uint, name string, folder bool) (model.BankReportEntry, error) {
	entry := model.BankReportEntry{UserID: user, ParentID: parent, Name: name, Path: name, IsFolder: folder}
	if parent != 0 {
		var dir model.BankReportEntry
		if err := tx.Where("id = ? AND user_id = ? AND is_folder = ?", parent, user, true).First(&dir).Error; err != nil {
			return entry, err
		}
		entry.Path = dir.Path + "/" + name
	}
	if len(fmt.Sprintf("reports/%d/%s", user, entry.Path)) > 1024 {
		return entry, errcode.New(400, "目录路径太长，请缩短名称。", 400)
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&entry).Error; err != nil {
		return entry, err
	}
	var saved model.BankReportEntry
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("user_id = ? AND parent_id = ? AND name = ?", user, parent, name).First(&saved).Error
	if err == nil && (saved.IsFolder != folder || saved.Name != name) {
		err = errcode.New(409, "该目录已存在同名项目。", 409)
	}
	return saved, err
}

func (r *TopicResearchRepository) CreateBankReportFolder(ctx context.Context, user, parent uint, name string) (folder model.BankReportEntry, err error) {
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var e error
		folder, e = reserveReportEntry(tx, user, parent, name, true)
		return e
	})
	return
}

func (r *TopicResearchRepository) ImportReportFile(ctx context.Context, parent uint, name string, row model.BankReport, upload func(model.BankReport) error) (model.BankReport, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		entry, err := reserveReportEntry(tx, row.UserID, parent, name, false)
		if err != nil {
			return err
		}
		var existing model.BankReport
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("entry_id = ?", entry.ID).Omit("extract").Limit(1).Find(&existing).Error; err != nil {
			return err
		}
		if existing.ID != 0 {
			if existing.Digest != row.Digest {
				return errcode.New(409, "该目录已存在同名 PDF，请修改文件名后再导入。", 409)
			}
			row = existing
			return upload(row)
		}
		row.EntryID, row.FilePath = &entry.ID, entry.Path
		if err := upload(row); err != nil {
			return err
		}
		// Preserve the report ID, annotations and citations when an old PDF is re-imported.
		var legacy model.BankReport
		if err := tx.Where("user_id = ? AND digest = ? AND entry_id IS NULL", row.UserID, row.Digest).Select("id").Limit(1).Find(&legacy).Error; err != nil {
			return err
		}
		if legacy.ID != 0 {
			changed := tx.Model(&model.BankReport{}).Where("id = ? AND entry_id IS NULL", legacy.ID).
				Updates(map[string]any{"entry_id": entry.ID, "file_path": entry.Path, "storage": "s4", "backed_up": false, "next_backup_at": row.NextBackupAt})
			if changed.Error != nil {
				return changed.Error
			}
			if changed.RowsAffected > 0 {
				return tx.Where("id = ?", legacy.ID).Omit("extract").First(&row).Error
			}
		}
		return tx.Create(&row).Error
	})
	return row, err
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
	result := due.Session(&gorm.Session{}).Select("id", "user_id", "digest", "file_path").Order("next_backup_at, id").Limit(1).Find(&row)
	if result.Error != nil || row.ID == 0 {
		return nil, result.Error
	}
	claim := due.Where("id = ?", row.ID).Update("next_backup_at", now.Add(3*time.Minute))
	if claim.Error != nil || claim.RowsAffected == 0 {
		return nil, claim.Error
	}
	return &row, nil
}

func (r *TopicResearchRepository) CompleteReportBackup(ctx context.Context, row model.BankReport) error {
	return r.db.WithContext(ctx).Model(&model.BankReport{}).Where("id = ? AND COALESCE(file_path, '') = ?", row.ID, row.FilePath).
		Updates(map[string]any{"backed_up": true, "next_backup_at": nil}).Error
}
