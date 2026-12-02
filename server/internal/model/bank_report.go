package model

import "time"

// BankReport describes a PDF owned by one account. The original lives in private cloud storage.
type BankReport struct {
	ID                uint       `gorm:"primaryKey" json:"id"`
	UserID            uint       `gorm:"not null;uniqueIndex:idx_bank_report_file" json:"-"`
	Storage           string     `gorm:"size:16" json:"storage,omitempty"`
	BackedUp          bool       `gorm:"not null;default:false" json:"backedUp"`
	NextBackupAt      *time.Time `gorm:"index" json:"-"`
	Digest            string     `gorm:"size:64;not null;uniqueIndex:idx_bank_report_file" json:"-"`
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
