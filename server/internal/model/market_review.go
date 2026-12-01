package model

// Each revision is immutable. Batch is the SHA-256 of the calculation artifact.
type MarketReviewDay struct {
	ID           uint64 `gorm:"primaryKey" json:"-"`
	Date         string `gorm:"size:10;index" json:"date"`
	Previous     string `gorm:"size:10" json:"previous"`
	Rule         string `gorm:"size:64" json:"rule"`
	Batch        string `gorm:"size:64;uniqueIndex" json:"batch"`
	Release      string `gorm:"size:10" json:"release"`
	Source       string `gorm:"size:200" json:"source"`
	WindowStart  string `gorm:"size:10" json:"windowStart"`
	Total        int    `json:"total"`
	Traded       int    `json:"traded"`
	Up           int    `json:"up"`
	HighEligible int    `json:"highEligible"`
	Highs        int    `json:"highs"`
	CSI          int    `json:"csi"`
	Eligible     int    `json:"eligible"`
	Above        int    `json:"above"`
}
