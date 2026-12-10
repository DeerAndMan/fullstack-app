package v1

import (
	handlerv1 "fullstack-app/server/internal/handler/v1"

	"github.com/cloudwego/hertz/pkg/route"
)

func registerTopicResearchRoutes(protected *route.RouterGroup, handler *handlerv1.TopicResearchHandler) {
	reports := protected.Group("/reports")
	reports.GET("", handler.BankReports)
	reports.POST("", handler.ImportBankReport)
	reports.POST("/folders", handler.CreateReportFolder)
	reports.PUT("/:id", handler.EditBankReport)
	reports.GET("/:id/pdf", handler.BankReportPDF)
	reports.POST("/:id/retry", handler.RetryBankReport)
	research := protected.Group("/topic-research")
	research.GET("/attachment-folders", handler.ResearchFileFolders)
	research.GET("/attachments", handler.ResearchFiles)
	research.GET("/attachments/:id", handler.ResearchFileEntry)
	research.GET("/attachments/:id/content", handler.ResearchFileContent)
	research.GET("/skill-catalog", handler.SkillCatalog)
	research.POST("/skill-groups", handler.SaveSkillGroup)
	research.DELETE("/skill-groups/:id", handler.DeleteSkillGroup)
	research.GET("/skills", handler.Skills)
	research.PUT("/skills/order", handler.OrderSkills)
	research.POST("/skills", handler.SaveSkill)
	research.PUT("/conversations/:id", handler.SetConversationFlags)
	research.DELETE("/conversations/:id", handler.DeleteConversation)
	research.GET("/runs", handler.Runs)
	research.GET("/runs/:id", handler.Run)
	research.POST("/runs", handler.Start)
}
