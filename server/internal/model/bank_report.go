package model

import "time"

// BankReport describes a PDF owned by one account. The original lives in private cloud storage.
type BankReport struct {
	ID                uint       `gorm:"primaryKey" json:"id"`
	UserID            uint       `gorm:"not null;index:idx_report_owner_digest" json:"-"`
	EntryID           *uint      `gorm:"uniqueIndex" json:"-"`
	FilePath          string     `gorm:"size:1024" json:"filePath"`
	Storage           string     `gorm:"size:16" json:"storage,omitempty"`
	BackedUp          bool       `gorm:"not null;default:false" json:"backedUp"`
	NextBackupAt      *time.Time `gorm:"index" json:"-"`
	Digest            string     `gorm:"size:64;not null;index:idx_report_owner_digest" json:"-"`
	Title             string     `gorm:"size:255;not null" json:"title"`
	Institution       string     `gorm:"size:100" json:"institution"`
	Category          string     `gorm:"size:60" json:"category"`
	SuggestedCategory string     `gorm:"size:60" json:"suggestedCategory"`
	Published         string     `gorm:"size:10" json:"published"`
	Status            string     `gorm:"size:16;index" json:"status"`
	ErrorText         string     `gorm:"size:255" json:"error,omitempty"`
	Claim             string     `gorm:"size:36" json:"-"`
	StartedAt         *time.Time `json:"-"`
	Pages             int        `json:"pages"`
	Extract           string     `gorm:"type:longtext" json:"-"`
	Summary           string     `gorm:"type:text" json:"summary"`
	Outlook           string     `gorm:"type:text" json:"outlook"`
	Watch             string     `gorm:"type:text" json:"watch"`
	CreatedAt         time.Time  `json:"createdAt"`
}

// BankReportEntry reserves a file or directory name within an owner's folder.
// ParentID zero is the owner's root. Paths are relative to that root.
type BankReportEntry struct {
	ID       uint   `gorm:"primaryKey" json:"id"`
	UserID   uint   `gorm:"not null;uniqueIndex:idx_report_sibling" json:"-"`
	ParentID uint   `gorm:"not null;uniqueIndex:idx_report_sibling" json:"parentId"`
	Name     string `gorm:"size:255;not null;uniqueIndex:idx_report_sibling" json:"name"`
	Path     string `gorm:"size:1024;not null" json:"path"`
	IsFolder bool   `gorm:"not null" json:"-"`
}
