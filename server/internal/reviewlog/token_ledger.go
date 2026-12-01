// The server and close importer share this ledger on the persistent review volume.
package reviewlog

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"time"

	_ "github.com/glebarez/go-sqlite"
	"github.com/google/uuid"
)

const TokenLedgerPath = "../tmp/token-usage/ledger.sqlite"

var tokenLedger *sql.DB
var shanghai = time.FixedZone("Asia/Shanghai", 8*60*60)

// EnableTokenLedger is called once at process startup, before workers start.
func EnableTokenLedger(path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(10000)")
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS token_calls (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, day TEXT NOT NULL, input INTEGER, output INTEGER, total INTEGER
    );
    CREATE INDEX IF NOT EXISTS token_calls_day ON token_calls(day);`)
	if err != nil {
		db.Close()
		return err
	}
	tokenLedger = db
	return nil
}

type ledgerExec interface {
	Exec(string, ...any) (sql.Result, error)
}

func saveTokenCall(db ledgerExec, provider, id string, started int64, usage *TokenUsage) error {
	var input, output, total any
	if usage != nil {
		input, output, total = usage.Input, usage.Output, usage.Total
	}
	day := time.UnixMilli(started).In(shanghai).Format(time.DateOnly)
	_, err := db.Exec(`INSERT INTO token_calls(id,provider,day,input,output,total) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET input=excluded.input,output=excluded.output,total=excluded.total
      WHERE token_calls.total IS NULL AND excluded.total IS NOT NULL`, id, provider, day, input, output, total)
	return err
}

// Old task folders are named for the reviewed session. Meter them by the time of the request.
func ImportReviewUsage(root string) error {
	if tokenLedger == nil {
		return errors.New("Token 用量记录未启用")
	}
	if _, err := os.Stat(root); errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.Name() != "steps.jsonl" || !entry.Type().IsRegular() {
			return nil
		}
		calls := map[string]Event{}
		err = readEvents(path, func(e Event) {
			if e.State == "running" && e.API == DeepSeekChatAPI && e.ID != "" && e.At > 0 {
				calls[e.ID] = e
			} else if start, ok := calls[e.ID]; ok && e.Usage != nil {
				start.Usage = e.Usage
				calls[e.ID] = start
			}
		})
		if err != nil || len(calls) == 0 {
			return err
		}
		tx, err := tokenLedger.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		for _, e := range calls {
			if err := saveTokenCall(tx, "deepseek", e.ID, e.At, e.Usage); err != nil {
				return err
			}
		}
		return tx.Commit()
	})
}

type TokenDay struct {
	Day string `json:"day"`
	TokenSummary
}
type TokenHistory struct {
	Total TokenSummary `json:"total"`
	Today TokenDay     `json:"today"`
	Days  []TokenDay   `json:"days"`
}

func GlobalTokenUsage(ctx context.Context, provider string) (TokenHistory, error) {
	history := TokenHistory{Days: []TokenDay{}, Today: TokenDay{Day: time.Now().In(shanghai).Format(time.DateOnly)}}
	if tokenLedger == nil {
		return history, errors.New("Token 用量记录未启用")
	}
	rows, err := tokenLedger.QueryContext(ctx, `SELECT day,COUNT(*),COUNT(*)-COUNT(total),
       COALESCE(SUM(input),0),COALESCE(SUM(output),0),COALESCE(SUM(total),0)
       FROM token_calls WHERE (?='' OR provider=?) GROUP BY day ORDER BY day DESC`, provider, provider)
	if err != nil {
		return history, err
	}
	defer rows.Close()
	for rows.Next() {
		var d TokenDay
		if err := rows.Scan(&d.Day, &d.Calls, &d.Missing, &d.Input, &d.Output, &d.Total); err != nil {
			return history, err
		}
		if d.Day == history.Today.Day {
			history.Today = d
		}
		history.Days = append(history.Days, d)
		history.Total.Input += d.Input
		history.Total.Output += d.Output
		history.Total.Total += d.Total
		history.Total.Calls += d.Calls
		history.Total.Missing += d.Missing
	}
	return history, rows.Err()
}

func BeginGatewayTokens() func(*TokenUsage) {
	if tokenLedger == nil {
		return func(*TokenUsage) {}
	}
	id, started := uuid.NewString(), time.Now().UnixMilli()
	write := func(usage *TokenUsage) {
		if err := saveTokenCall(tokenLedger, "gateway", id, started, usage); err != nil {
			log.Printf("save gateway token usage: %v", err)
		}
	}
	write(nil)
	return write
}
