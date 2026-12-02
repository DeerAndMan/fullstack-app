import { z } from "zod";
import request from "@/api/request";
import { RequestGet, RequestPost, RequestPut } from "@/api/request-schema";

const base = "/api/v1/reports";
const report = z.object({
  id: z.number(),
  title: z.string(),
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
export const listReports = async () =>
  (await RequestGet(base, { schema: z.object({ reports: z.array(report), driveConfigured: z.boolean(), backupConfigured: z.boolean().optional() }) })).data;
export const editReport = (id: number, meta: Metadata) => RequestPut(`${base}/${id}`, meta, { schema: report });
export const retryReport = (id: number) => RequestPost(`${base}/${id}/retry`, {}, { schema: report });
export async function uploadReport(file: File, category: string) {
  const form = new FormData();
  form.append("file", file);
  form.append("category", category);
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
