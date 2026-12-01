package repository

import (
	"context"

	"fullstack-app/server/internal/model"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type MarketReviewRepository struct{ db *gorm.DB }

func NewMarketReviewRepository(db *gorm.DB) *MarketReviewRepository {
	return &MarketReviewRepository{db}
}

func (r *MarketReviewRepository) Publish(ctx context.Context, day *model.MarketReviewDay) error {
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(day).Error
}

func (r *MarketReviewRepository) Dates(ctx context.Context) (dates []string, err error) {
	dates = []string{}
	err = r.db.WithContext(ctx).Model(&model.MarketReviewDay{}).Distinct("date").Order("date DESC").Pluck("date", &dates).Error
	return
}

func (r *MarketReviewRepository) Day(ctx context.Context, date, batch string) (day model.MarketReviewDay, err error) {
	q := r.db.WithContext(ctx).Order("date DESC, id DESC")
	if date != "" {
		q = q.Where("date = ?", date)
	}
	if batch != "" {
		q = q.Where("batch = ?", batch)
	}
	err = q.Take(&day).Error
	return
}
