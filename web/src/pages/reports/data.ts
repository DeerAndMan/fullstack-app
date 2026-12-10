import { z } from "zod";
import request from "@/api/request";
import { RequestGet, RequestPost, RequestPut } from "@/api/request-schema";

const base = "/api/v1/reports";
const report = z.object({
  id: z.number(),
  title: z.string(),
  filePath: z.string().default(""),
  institution: z.string(),
  published: z.string(),
  category: z.string(),
  suggestedCategory: z.string(),
  storage: z.string().optional(),
  backedUp: z.boolean().optional(),
  pages: z.number(),
  createdAt: z.string(),
  status: z.enum(["pending", "processing", "ready", "failed"]),
  error: z.string().optional(),
  summary: z.string(),
  outlook: z.string(),
  watch: z.string(),
});
export type BankReport = z.infer<typeof report>;
export type Metadata = Pick<BankReport, "title" | "institution" | "published" | "category">;
export const categoryOf = (row: BankReport) => row.category || row.suggestedCategory || "未分类";
const folder = z.object({ id: z.number(), parentId: z.number(), name: z.string(), path: z.string() });
export type ReportFolder = z.infer<typeof folder>;
export const createFolder = (parentId: number, name: string) =>
  RequestPost(base + "/folders", { parentId, name }, { schema: folder });
const catalogSchema = z.object({
  folders: z.array(folder).default([]),
  reports: z.array(report),
  driveConfigured: z.boolean(),
  backupConfigured: z.boolean().optional(),
});
export async function listReports() {
  const response = await RequestGet(base, { schema: catalogSchema });
  return catalogSchema.parse(response.data);
}
export const editReport = (id: number, meta: Metadata) =>
  RequestPut(`${base}/${id}`, meta, { schema: report });
export const retryReport = (id: number) => RequestPost(`${base}/${id}/retry`, {}, { schema: report });
export async function uploadReport(file: File, category: string, folderId: number) {
  const form = new FormData();
  form.append("file", file);
  form.append("category", category);
  form.append("folderId", String(folderId));
  const res = await request.postForm(base, form);
  return report.parse(res.data);
}
export async function reportPDF(id: number, signal: AbortSignal) {
  const res = await request.get<Blob>(`${base}/${id}/pdf`, {
    responseType: "blob",
    signal,
    validateStatus: status => status < 500 || status === 502 || status === 503,
  });
  if (!res.data.type.startsWith("application/pdf")) {
    const body = await res.data.text();
    let reason = "";
    try {
      reason = JSON.parse(body).message;
    } catch {
      /* Unexpected proxy response. */
    }
    throw new Error(reason || "原文读取失败");
  }
  return res.data;
}

const attachmentBase = "/api/v1/topic-research/attachments";
const attachment = z.object({
  id: z.number(), runId: z.number(), name: z.string(), size: z.number(),
  question: z.string(), createdAt: z.string(), objectKey: z.string(),
});
export type ChatAttachment = z.infer<typeof attachment>;

export async function listAttachmentFolders() {
  return (await RequestGet("/api/v1/topic-research/attachment-folders", { schema: z.array(z.string()) })).data;
}

export async function listAttachments(before: number, folder: string) {
  const result = await RequestGet(attachmentBase, { params: { before, folder }, schema: attachment.array() });
  return result.data;
}

export async function readAttachmentEntry(id: number) {
  return (await RequestGet(`${attachmentBase}/${id}`, { schema: attachment })).data;
}

export async function readAttachment(id: number, signal: AbortSignal) {
  const result = await request.get<Blob>(`${attachmentBase}/${id}/content`, { responseType: "blob", signal });
  return result.data;
}
