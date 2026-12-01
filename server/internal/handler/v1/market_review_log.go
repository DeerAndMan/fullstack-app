package v1

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"time"

	"fullstack-app/server/internal/reviewlog"
	"fullstack-app/server/pkg/errcode"
	"fullstack-app/server/pkg/response"
	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

var reviewLogRoot = filepath.Join("..", "tmp", "review-logs")

func (h *MarketReviewHandler) Logs(ctx context.Context, c *app.RequestContext) {
	date, id := c.Query("date"), c.Query("run")
	if _, err := time.Parse(time.DateOnly, date); err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	if id == "" {
		list, err := reviewlog.List(reviewLogRoot, date)
		if err == nil {
			for i := range list {
				if err = list[i].LoadUsage(reviewLogRoot); err != nil {
					break
				}
			}
		}
		writeMarketResult(ctx, c, list, err)
		return
	}
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	filter := c.Query("filter")
	if uuid.Validate(id) != nil || err != nil || page < 1 || page > 1000000 || (filter != "" && filter != "errors" && filter != "running") {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	a, err := reviewlog.Read(reviewLogRoot, date, id)
	if errors.Is(err, os.ErrNotExist) {
		response.Fail(ctx, c, errcode.ErrNotFound)
		return
	}
	if err != nil {
		response.Fail(ctx, c, errcode.ErrInternal)
		return
	}
	rows, err := reviewlog.Steps(reviewLogRoot, a, filter)
	if err != nil {
		response.Fail(ctx, c, errcode.ErrInternal)
		return
	}
	if c.Query("order") == "duration" {
		now := time.Now().UnixMilli()
		elapsed := func(s reviewlog.Step) int64 {
			if s.State == "running" {
				return max(0, now-s.Started)
			}
			return s.ElapsedMS
		}
		sort.SliceStable(rows, func(i, j int) bool { return elapsed(rows[i]) > elapsed(rows[j]) })
	}
	const size = 50
	start := min((page-1)*size, len(rows))
	response.OK(ctx, c, map[string]any{"rows": rows[start:min(start+size, len(rows))], "total": len(rows), "pageSize": size})
}

func (h *MarketReviewHandler) TokenUsage(ctx context.Context, c *app.RequestContext) {
	provider := c.Query("provider")
	if provider != "" && provider != "deepseek" && provider != "gateway" {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	data, err := reviewlog.GlobalTokenUsage(ctx, provider)
	writeMarketResult(ctx, c, data, err)
}
