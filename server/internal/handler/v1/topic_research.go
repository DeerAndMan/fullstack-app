package v1

import (
	"context"
	"errors"
	"log"
	"strconv"
	"time"

	"fullstack-app/server/internal/middleware"
	"fullstack-app/server/internal/repository"
	"fullstack-app/server/internal/reviewlog"
	"fullstack-app/server/internal/service"
	"fullstack-app/server/pkg/errcode"
	"fullstack-app/server/pkg/response"

	"github.com/cloudwego/hertz/pkg/app"
)

type TopicResearchHandler struct {
	research *service.TopicResearchService
}

func NewTopicResearchHandler(research *service.TopicResearchService) *TopicResearchHandler {
	return &TopicResearchHandler{research: research}
}

func researchResponse(ctx context.Context, c *app.RequestContext, body any, err error) {
	if err == nil {
		response.OK(ctx, c, body)
		return
	}
	var apiError *errcode.Error
	if errors.As(err, &apiError) {
		response.Fail(ctx, c, apiError)
		return
	}
	response.Fail(ctx, c, errcode.ErrInternal)
}

func (h *TopicResearchHandler) Skills(ctx context.Context, c *app.RequestContext) {
	data, err := h.research.Skills(ctx, middleware.GetUserID(c))
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) SaveSkill(ctx context.Context, c *app.RequestContext) {
	var req service.ResearchSkillRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	data, err := h.research.SaveSkill(ctx, middleware.GetUserID(c), req)
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) OrderSkills(ctx context.Context, c *app.RequestContext) {
	var req struct {
		IDs  []uint                     `json:"ids"`
		Move *repository.SkillGroupMove `json:"move"`
	}
	if err := c.BindAndValidate(&req); err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	researchResponse(ctx, c, true, h.research.OrderSkills(ctx, middleware.GetUserID(c), req.IDs, req.Move))
}

func (h *TopicResearchHandler) SkillCatalog(ctx context.Context, c *app.RequestContext) {
	userID := middleware.GetUserID(c)
	skills, err := h.research.Skills(ctx, userID)
	if err != nil {
		researchResponse(ctx, c, nil, err)
		return
	}
	groups, err := h.research.SkillGroups(ctx, userID)
	researchResponse(ctx, c, map[string]any{"skills": skills, "groups": groups}, err)
}

func (h *TopicResearchHandler) SaveSkillGroup(ctx context.Context, c *app.RequestContext) {
	var req struct {
		ID   uint   `json:"id"`
		Name string `json:"name"`
	}
	if c.BindAndValidate(&req) != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	group, err := h.research.SaveSkillGroup(ctx, middleware.GetUserID(c), req.ID, req.Name)
	researchResponse(ctx, c, group, err)
}

func (h *TopicResearchHandler) DeleteSkillGroup(ctx context.Context, c *app.RequestContext) {
	id, err := strconv.ParseUint(c.Param("id"), 10, strconv.IntSize)
	if err != nil || id == 0 {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	researchResponse(ctx, c, true, h.research.DeleteSkillGroup(ctx, middleware.GetUserID(c), uint(id)))
}

func (h *TopicResearchHandler) Runs(ctx context.Context, c *app.RequestContext) {
	beforeID, err := strconv.ParseUint(c.DefaultQuery("before", "0"), 10, strconv.IntSize)
	if err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	data, err := h.research.Runs(ctx, middleware.GetUserID(c), uint(beforeID))
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) Run(ctx context.Context, c *app.RequestContext) {
	id, err := strconv.ParseUint(c.Param("id"), 10, strconv.IntSize)
	if err != nil || id == 0 {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	data, err := h.research.Run(ctx, middleware.GetUserID(c), uint(id))
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) Start(ctx context.Context, c *app.RequestContext) {
	var req service.ResearchRunRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	data, err := h.research.Start(ctx, middleware.GetUserID(c), req)
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) ReviewAdvice(ctx context.Context, c *app.RequestContext) {
	var input struct{ Date, Batch string }
	if c.BindJSON(&input) != nil || len(input.Batch) != 64 {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	if _, err := time.Parse(time.DateOnly, input.Date); err != nil {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	journal, logErr := reviewlog.Start(reviewLogRoot, input.Date, "advice", "deepseek")
	if logErr == nil {
		ctx = journal.Context(ctx)
	} else {
		log.Printf("无法创建复盘建议日志：%v", logErr)
	}
	data, err := h.research.GenerateReviewAdvice(ctx, input.Date, input.Batch)
	if journal != nil {
		state, reason := "done", "已读取或生成当日建议"
		if err != nil {
			state, reason = "failed", err.Error()
		}
		if e := journal.Finish(state, reason); e != nil {
			log.Printf("无法保存复盘建议日志：%v", e)
		}
	}
	researchResponse(ctx, c, data, err)
}

func (h *TopicResearchHandler) RotationAnalysis(ctx context.Context, c *app.RequestContext) {
	var input struct{ Through, Kind string }
	if c.BindJSON(&input) != nil || (input.Kind != "concept" && input.Kind != "industry") {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	journal, err := reviewlog.Start(reviewLogRoot, input.Through, "rotation", "deepseek")
	if err != nil {
		if _, e := time.Parse(time.DateOnly, input.Through); e != nil {
			response.Fail(ctx, c, errcode.ErrBadRequest)
		} else {
			response.Fail(ctx, c, errcode.ErrInternal)
		}
		return
	}
	result, err := h.research.AnalyzeRotation(journal.Context(ctx), input.Through, input.Kind)
	state, reason := "done", ""
	if err != nil {
		state, reason = "failed", err.Error()
	}
	if e := journal.Finish(state, reason); e != nil {
		log.Printf("无法保存轮动解读日志：%v", e)
	}
	if errors.Is(err, service.ErrMarketQuery) {
		response.Fail(ctx, c, errcode.ErrBadRequest)
		return
	}
	if c.Query("details") == "1" {
		researchResponse(ctx, c, result, err)
		return
	}
	researchResponse(ctx, c, result.Analysis, err)
}

func (h *TopicResearchHandler) SetConversationFlags(ctx context.Context, c *app.RequestContext) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	var req struct {
		Starred  *bool `json:"starred"`
		Archived *bool `json:"archived"`
	}
	if err != nil || id == 0 || c.BindJSON(&req) != nil {
		researchResponse(ctx, c, nil, errcode.ErrBadRequest)
		return
	}
	reportResponse(ctx, c, true, h.research.SetConversationFlags(ctx, middleware.GetUserID(c), uint(id), req.Starred, req.Archived))
}

func (h *TopicResearchHandler) DeleteConversation(ctx context.Context, c *app.RequestContext) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil || id == 0 {
		researchResponse(ctx, c, nil, errcode.ErrBadRequest)
		return
	}
	reportResponse(ctx, c, true, h.research.DeleteConversation(ctx, middleware.GetUserID(c), uint(id)))
}
