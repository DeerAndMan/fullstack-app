// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ReviewLogs from "@/pages/hotspots/review-logs";

const { get } = vi.hoisted(() => ({get: vi.fn()}));
vi.mock("@/api/request-schema", () => ({RequestGet: get}));

it("按所选日期显示持久化步骤、超时接口和下一轮重试原因", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({matches: false, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn()}));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const client = new QueryClient();
  const date = "2026-11-30";
  const reason = "超过任务时限，中断时正在执行：BaoStock.query_hs300_stocks";
  const run = {id:"retry",kind:"close",provider:"public",state:"done",started:1796029541000,ended:1796029637000,retryReason:reason,
    deepSeek:{input:230,output:50,total:280,calls:2,missing:0}};
  const row = {id:"one",name:"生成 AI 建议",api:"POST https://api.deepseek.com/chat/completions",started:1796029634000,
    ended:1796029637000,state:"done",usage:{input:130,output:30,total:160}};
  get.mockImplementation(async (_, {params}) => ({data: params.run ?
    {rows: [row], total: 1, pageSize: 50} : [run, {...run,id:"first",state:"timeout",started:1796022341000,
      deepSeek:{input:1000,output:120,total:1120,calls:2,missing:1}}]}));
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><ReviewLogs date={date}/></QueryClientProvider>));
    expect(get).not.toHaveBeenCalled();
    await act(async () => host.querySelector("button")!.click());
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      expect(document.body.textContent).toContain(row.api);
    });
    expect(document.body.textContent).toContain("本轮重试原因");
    expect(document.body.textContent).toContain(reason);
    expect(document.body.textContent).toContain("3.0 秒");
    expect(document.body.textContent).toContain("输入 130 · 输出 30 · 合计 160 token");
    expect(document.body.textContent).toContain("本轮 DeepSeek 用量　2 次调用 · 输入 230 · 输出 50 · 合计 280 token");
    expect(document.body.textContent).toContain("当日收盘用量（含重试）　4 次调用 · 已知用量 · 输入 1,230 · 输出 170 · 合计 1,400 token（1 次尚无用量记录）");
    expect(get).toHaveBeenCalledWith("/api/v1/review/logs",expect.objectContaining({params:{date,run:"retry",page:1,filter:""}}));
  } finally {
    act(() => root.unmount());
    host.remove();
    client.clear();
    vi.unstubAllGlobals();
  }
});
