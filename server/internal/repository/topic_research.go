package repository

import (
	"context"
	"errors"
	"time"

	"fullstack-app/server/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type TopicResearchRepository struct{ db *gorm.DB }

func NewTopicResearchRepository(db *gorm.DB) *TopicResearchRepository {
	return &TopicResearchRepository{db: db}
}

func (r *TopicResearchRepository) Skills(ctx context.Context, userID uint) ([]model.TopicResearchSkill, error) {
	rows := []model.TopicResearchSkill{}
	err := r.db.WithContext(ctx).Where("user_id = ?", userID).Order("sort_order DESC, id ASC").Find(&rows).Error
	return rows, err
}

func (r *TopicResearchRepository) EnsureSkills(ctx context.Context, rows []model.TopicResearchSkill) error {
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error
}

func (r *TopicResearchRepository) SaveSkill(ctx context.Context, userID, id uint, name, instructions string, markdown bool) (model.TopicResearchSkill, error) {
	row := model.TopicResearchSkill{UserID: userID, Name: name, Instructions: instructions, Markdown: markdown}
	db := r.db.WithContext(ctx)
	if id == 0 {
		err := db.Create(&row).Error
		return row, err
	}
	if err := db.Where("user_id = ?", userID).First(&row, id).Error; err != nil {
		return row, err
	}
	row.Name, row.Instructions, row.Markdown = name, instructions, markdown
	err := db.Model(&row).Where("user_id = ?", userID).Select("name", "instructions", "markdown").Updates(&row).Error
	return row, err
}

type SkillGroupMove struct {
	SkillID uint `json:"skillId"`
	GroupID uint `json:"groupId"`
}

// OrderSkills updates the entire account list atomically.
func (r *TopicResearchRepository) OrderSkills(ctx context.Context, userID uint, ids []uint, move *SkillGroupMove) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if move != nil && move.GroupID != 0 {
			var target model.TopicResearchSkillGroup
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("user_id = ?", userID).First(&target, move.GroupID).Error; err != nil {
				return err
			}
		}
		var rows []model.TopicResearchSkill
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id", "sort_order").
			Where("user_id = ?", userID).Order("id ASC").Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(ids) {
			return gorm.ErrRecordNotFound
		}
		ranks := make(map[uint]int, len(rows))
		for _, row := range rows {
			ranks[row.ID] = row.SortOrder
		}
		for index, id := range ids {
			old, ok := ranks[id]
			if !ok {
				return gorm.ErrRecordNotFound
			}
			delete(ranks, id)
			rank := len(ids) - index
			updates := map[string]any{}
			if move != nil && move.SkillID == id {
				updates["group_id"] = move.GroupID
			}
			if rank != old {
				updates["sort_order"] = rank
			}
			if len(updates) > 0 {
				if err := tx.Model(&model.TopicResearchSkill{}).Where("user_id = ? AND id = ?", userID, id).
					UpdateColumns(updates).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (r *TopicResearchRepository) AddRun(ctx context.Context, row *model.TopicResearchRun, files []model.TopicResearchFile) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if row.ReferenceID != 0 {
			// Serialize a follow-up against deletion of its parent conversation.
			var parent model.TopicResearchRun
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ? AND user_id = ?", row.ReferenceID, row.UserID).Take(&parent).Error; err != nil {
				return err
			}
		}
		if err := tx.Create(row).Error; err != nil {
			return err
		}
		for i := range files {
			files[i].RunID = row.ID
			files[i].UserID = row.UserID
			if err := tx.Create(&files[i]).Error; err != nil {
				return err
			}
			row.Attachments[i].ID = files[i].ID
		}
		return nil
	})
}

func (r *TopicResearchRepository) ResearchFiles(ctx context.Context, userID uint, runIDs []uint) ([]model.TopicResearchFile, error) {
	var files []model.TopicResearchFile
	err := r.db.WithContext(ctx).Where("user_id = ? AND run_id IN ?", userID, runIDs).Order("id ASC").Find(&files).Error
	return files, err
}

func (r *TopicResearchRepository) CacheDeepSeekFile(ctx context.Context, file model.TopicResearchFile, id string, expires int64) error {
	return r.db.WithContext(ctx).Model(&model.TopicResearchFile{}).Where("user_id = ? AND id = ?", file.UserID, file.ID).
		Updates(map[string]any{"deep_seek_file_id": id, "deep_seek_expires_at": expires}).Error
}

func (r *TopicResearchRepository) FinishRun(ctx context.Context, userID, id uint, status, result, errorText string) error {
	return r.db.WithContext(ctx).Model(&model.TopicResearchRun{}).
		Where("id = ? AND user_id = ? AND status = ?", id, userID, "running").
		Updates(map[string]any{"status": status, "result_text": result, "error_text": errorText}).Error
}

func (r *TopicResearchRepository) ExpireRuns(ctx context.Context, userID uint, cutoff, fileCutoff time.Time) error {
	return r.db.WithContext(ctx).Model(&model.TopicResearchRun{}).
		Where("user_id = ? AND status = ?", userID, "running").
		Where("((COALESCE(file_context_count, 0) = 0 AND created_at < ?) OR (file_context_count > 0 AND created_at < ?))", cutoff, fileCutoff).
		Updates(map[string]any{"status": "failed", "error_text": "查询任务已中断，可以用原问题重新查询。"}).Error
}

func (r *TopicResearchRepository) Runs(ctx context.Context, userID, beforeID uint, limit int) ([]model.TopicResearchRun, error) {
	rows := []model.TopicResearchRun{}
	query := r.db.WithContext(ctx).Where("user_id = ?", userID)
	if beforeID != 0 {
		query = query.Where("id < ?", beforeID)
	}
	err := query.Omit("skill_text", "result_text").Order("id DESC").Limit(limit).Find(&rows).Error
	return rows, err
}

func (r *TopicResearchRepository) Run(ctx context.Context, userID, id uint) (model.TopicResearchRun, error) {
	var row model.TopicResearchRun
	err := r.db.WithContext(ctx).Where("user_id = ?", userID).First(&row, id).Error
	if err == nil && len(row.Attachments) > 0 {
		// The run snapshot predates file IDs. Read the canonical records in upload order.
		var attachments []model.ResearchAttachmentInfo
		err = r.db.WithContext(ctx).Model(&model.TopicResearchFile{}).Select("id, name, size").
			Where("user_id = ? AND run_id = ?", userID, id).Order("id ASC").Scan(&attachments).Error
		if len(attachments) > 0 {
			row.Attachments = attachments
		}
	}
	return row, err
}

type ResearchFileEntry struct {
	ObjectKey string    `json:"objectKey"`
	ID        uint      `json:"id"`
	RunID     uint      `json:"runId"`
	Name      string    `json:"name"`
	Size      int       `json:"size"`
	CreatedAt time.Time `json:"createdAt"`
	Question  string    `json:"question"`
}

func (r *TopicResearchRepository) accountFiles(ctx context.Context, userID uint) *gorm.DB {
	return r.db.WithContext(ctx).Table("topic_research_files AS f").
		Joins("JOIN topic_research_runs AS r ON r.id = f.run_id AND r.user_id = f.user_id AND r.deleted_at IS NULL").
		Where("f.user_id = ?", userID)
}

func (r *TopicResearchRepository) fileEntries(ctx context.Context, userID uint) *gorm.DB {
	return r.accountFiles(ctx, userID).Select("f.id, f.run_id, f.name, f.size, f.object_key, r.created_at, r.question")
}

func (r *TopicResearchRepository) ResearchFileEntry(ctx context.Context, userID, id uint) (ResearchFileEntry, error) {
	var file ResearchFileEntry
	err := r.fileEntries(ctx, userID).Where("f.id = ?", id).Take(&file).Error
	return file, err
}

// Strip the object name, preserving the directory exactly as stored in OSS.
const attachmentDirectory = "LEFT(f.object_key, CHAR_LENGTH(f.object_key) - CHAR_LENGTH(SUBSTRING_INDEX(f.object_key, '/', -1)))"

func (r *TopicResearchRepository) ResearchFileFolders(ctx context.Context, userID uint) ([]string, error) {
	folders := []string{}
	err := r.accountFiles(ctx, userID).Select("DISTINCT " + attachmentDirectory + " AS folder").Order("folder DESC").Scan(&folders).Error
	return folders, err
}

func (r *TopicResearchRepository) ListResearchFiles(ctx context.Context, userID, before uint, folder string) ([]ResearchFileEntry, error) {
	files := []ResearchFileEntry{}
	query := r.fileEntries(ctx, userID)
	if folder != "" {
		query = query.Where(attachmentDirectory+" = ?", folder)
	}
	if before != 0 {
		query = query.Where("f.id < ?", before)
	}
	err := query.Order("f.id DESC").Limit(30).Scan(&files).Error
	return files, err
}

func (r *TopicResearchRepository) ResearchFile(ctx context.Context, userID, id uint) (model.TopicResearchFile, error) {
	var file model.TopicResearchFile
	err := r.accountFiles(ctx, userID).Select("f.*").Where("f.id = ?", id).Take(&file).Error
	return file, err
}

var ErrConversationRunning = errors.New("conversation has an active run")

// Conversation flags belong to the first question; every branch shares them.
func (r *TopicResearchRepository) SetConversationFlags(ctx context.Context, userID, rootID uint, starred, archived *bool) error {
	fields := map[string]any{}
	if starred != nil {
		fields["starred"] = *starred
	}
	if archived != nil {
		fields["archived"] = *archived
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var root model.TopicResearchRun
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").
			Where("id = ? AND user_id = ? AND COALESCE(reference_id,0) = 0", rootID, userID).Take(&root).Error; err != nil {
			return err
		}
		return tx.Model(&root).Updates(fields).Error
	})
}

func (r *TopicResearchRepository) DeleteConversation(ctx context.Context, userID, rootID uint) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var root model.TopicResearchRun
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,status").
			Where("id = ? AND user_id = ? AND COALESCE(reference_id,0) = 0", rootID, userID).Take(&root).Error; err != nil {
			return err
		}
		if root.Status == "running" {
			return ErrConversationRunning
		}
		ids := []uint{root.ID}
		for start := 0; start < len(ids); {
			end := min(start+256, len(ids))
			var children []model.TopicResearchRun
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,status").
				Where("user_id = ? AND reference_id IN ? AND id > reference_id", userID, ids[start:end]).Order("id").Find(&children).Error; err != nil {
				return err
			}
			for _, child := range children {
				if child.Status == "running" {
					return ErrConversationRunning
				}
				ids = append(ids, child.ID)
			}
			start = end
		}
		for start := 0; start < len(ids); start += 256 {
			if err := tx.Where("user_id = ? AND id IN ?", userID, ids[start:min(start+256, len(ids))]).Delete(&model.TopicResearchRun{}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}
