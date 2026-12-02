package v1

import (
	"context"
	"errors"
	"io"
	"strconv"

	"fullstack-app/server/internal/middleware"
	"fullstack-app/server/internal/service"
	"fullstack-app/server/pkg/errcode"
	"github.com/cloudwego/hertz/pkg/app"
	"gorm.io/gorm"
)

func (h *TopicResearchHandler) RunReportWorker(ctx context.Context) { h.research.RunReportWorker(ctx) }

func reportResponse(ctx context.Context, c *app.RequestContext, data any, err error) {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = errcode.ErrNotFound
	}
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) BankReports(ctx context.Context, c *app.RequestContext) {
	rows, err := h.research.BankReports(ctx, middleware.GetUserID(c))
	if err != nil {
		reportResponse(ctx, c, nil, err)
		return
	}
	folders, err := h.research.ReportFolders(ctx, middleware.GetUserID(c))
	reportResponse(ctx, c, map[string]any{"reports": rows, "folders": folders, "driveConfigured": h.research.ReportDriveConfigured(), "backupConfigured": h.research.ReportBackupConfigured()}, err)
}

func (h *TopicResearchHandler) ImportBankReport(ctx context.Context, c *app.RequestContext) {
	file, err := c.FormFile("file")
	if err != nil || file.Size > service.MaxBankReportBytes {
		reportResponse(ctx, c, nil, errcode.New(400, "请选择 19 MiB 以内的 PDF 文件。", 400))
		return
	}
	f, err := file.Open()
	if err != nil {
		reportResponse(ctx, c, nil, err)
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, service.MaxBankReportBytes+1))
	if err != nil {
		reportResponse(ctx, c, nil, err)
		return
	}
	var parent uint64
	if raw := string(c.FormValue("folderId")); raw != "" {
		parent, err = strconv.ParseUint(raw, 10, 32)
		if err != nil {
			reportResponse(ctx, c, nil, errcode.ErrBadRequest)
			return
		}
	}
	row, err := h.research.ImportBankReport(ctx, middleware.GetUserID(c), uint(parent), file.Filename, data, string(c.FormValue("category")))
	reportResponse(ctx, c, row, err)
}

func (h *TopicResearchHandler) BankReportPDF(ctx context.Context, c *app.RequestContext) {
	id, _ := strconv.ParseUint(c.Param("id"), 10, 32)
	data, err := h.research.BankReportPDF(ctx, middleware.GetUserID(c), uint(id))
	if err != nil {
		reportResponse(ctx, c, nil, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", "inline; filename=report.pdf")
	c.Data(200, "application/pdf", data)
}

func (h *TopicResearchHandler) EditBankReport(ctx context.Context, c *app.RequestContext) {
	id, _ := strconv.ParseUint(c.Param("id"), 10, 32)
	var meta service.BankReportMetadata
	if err := c.BindAndValidate(&meta); err != nil {
		reportResponse(ctx, c, nil, errcode.ErrBadRequest)
		return
	}
	row, err := h.research.EditBankReport(ctx, middleware.GetUserID(c), uint(id), meta)
	reportResponse(ctx, c, row, err)
}

func (h *TopicResearchHandler) RetryBankReport(ctx context.Context, c *app.RequestContext) {
	id, _ := strconv.ParseUint(c.Param("id"), 10, 32)
	row, err := h.research.RetryBankReport(ctx, middleware.GetUserID(c), uint(id))
	reportResponse(ctx, c, row, err)
}

func (h *TopicResearchHandler) CreateReportFolder(ctx context.Context, c *app.RequestContext) {
	var input struct {
		ParentID uint   `json:"parentId"`
		Name     string `json:"name"`
	}
	if err := c.BindAndValidate(&input); err != nil {
		reportResponse(ctx, c, nil, errcode.ErrBadRequest)
		return
	}
	folder, err := h.research.CreateReportFolder(ctx, middleware.GetUserID(c), input.ParentID, input.Name)
	reportResponse(ctx, c, folder, err)
}
