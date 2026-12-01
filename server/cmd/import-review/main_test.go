package main

import (
	"path/filepath"
	"testing"

	"fullstack-app/server/internal/repository"
	"github.com/DATA-DOG/go-sqlmock"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
)

func TestImportDayPublishesOnlyMarketTotals(t *testing.T) {
	sqlDB, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	db, err := gorm.Open(mysql.New(mysql.Config{Conn: sqlDB, SkipInitializeWithVersion: true}), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	repo := repository.NewMarketReviewRepository(db)
	path := filepath.Join("..", "..", "scripts", "review-samples", "2026-10-30.json.gz")
	mock.ExpectBegin()
	mock.ExpectExec("INSERT INTO `market_review_days`").
		WithArgs("2026-10-30", sqlmock.AnyArg(), "shsz-a.high250.ma50.v1", sqlmock.AnyArg(), sqlmock.AnyArg(), sqlmock.AnyArg(), sqlmock.AnyArg(),
			5223, 5217, 854, 5126, 32, 300, 300, 95).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectCommit()
	if err := importDay(repo, path); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
