package model

type TopicResearchSkillGroup struct {
	ID     uint   `gorm:"primaryKey" json:"id"`
	UserID uint   `gorm:"not null;uniqueIndex:idx_research_group_name" json:"-"`
	Name   string `gorm:"size:60;not null;uniqueIndex:idx_research_group_name" json:"name"`
}

type TopicResearchSkill struct {
	BaseModel
	UserID       uint    `gorm:"not null;index;uniqueIndex:idx_user_skill_seed" json:"-"`
	SeedKey      *string `gorm:"size:64;uniqueIndex:idx_user_skill_seed" json:"-"`
	Name         string  `gorm:"size:80;not null" json:"name"`
	Instructions string  `gorm:"type:text;not null" json:"instructions"`
	Markdown     bool    `gorm:"not null;default:false" json:"markdown,omitempty"`
	GroupID      uint    `gorm:"not null;default:0" json:"groupId"`
	SortOrder    int     `gorm:"not null;default:0" json:"-"`
}

type ResearchAttachmentInfo struct {
	ID   uint   `json:"id,omitempty"`
	Name string `json:"name"`
	Size int    `json:"size"`
}

type TopicResearchFile struct {
	DeepSeekFileID    string `gorm:"size:128;column:deep_seek_file_id"`
	DeepSeekExpiresAt int64  `gorm:"column:deep_seek_expires_at"`
	ID                uint   `gorm:"primaryKey"`
	UserID            uint   `gorm:"index:idx_research_file_run;not null"`
	RunID             uint   `gorm:"index:idx_research_file_run;not null"`
	Name              string `gorm:"size:255;not null"`
	ObjectKey         string `gorm:"size:180;not null"`
	Size              int    `gorm:"not null"`
	Digest            string `gorm:"size:64;not null"`
}

type TopicResearchRun struct {
	Starred          bool                     `gorm:"not null;default:false" json:"starred,omitempty"`
	Archived         bool                     `gorm:"not null;default:false" json:"archived,omitempty"`
	Attachments      []ResearchAttachmentInfo `gorm:"serializer:json;type:text" json:"attachments,omitempty"`
	AncestorFileRuns []uint                   `gorm:"serializer:json;type:text" json:"-"`
	FileContextBytes int                      `gorm:"default:0" json:"-"`
	FileContextCount int                      `gorm:"default:0" json:"-"`
	BaseModel
	UserID      uint   `gorm:"not null;index" json:"-"`
	Question    string `gorm:"size:255;not null" json:"question"`
	Model       string `gorm:"size:32;not null" json:"model"`
	Status      string `gorm:"size:20;not null" json:"status"`
	ReferenceID uint   `json:"referenceId,omitempty"`
	SkillText   string `gorm:"type:longtext;not null" json:"-"`
	ResultText  string `gorm:"type:longtext;not null" json:"-"`
	ErrorText   string `gorm:"size:255" json:"error,omitempty"`
}
