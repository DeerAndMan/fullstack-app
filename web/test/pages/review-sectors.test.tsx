// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SectorCard } from "@/pages/hotspots/review-studies";
import { RequestGet } from "@/api/request-schema";

vi.mock("@/api/request-schema", () => ({RequestGet: vi.fn()}));

it("同时显示按每日涨跌幅归档的行业和保存了收盘价的行业", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({matches: false, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn()}));
  const sector = {code:"881163", name:"计算机应用", members:243, eligible:239, hits:[], strength:-0.4437};
  const archive = {base:"2026-11-02", unclassified:[], rows:[
    {...sector, strengthMethod:"dailyReturns"},
    {...sector, code:"881001", name:"含收盘价的行业", start:100, close:102, strength:2},
  ]};
  vi.mocked(RequestGet).mockImplementation(async (_, {schema}) => ({data:schema.parse(archive), message:"ok"}));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <SectorCard day={{date:"2026-11-30",batch:"batch"}}/>
    </QueryClientProvider>));
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      const rows = [...host.querySelectorAll("tbody tr")];
      expect(rows.find(row => row.textContent.includes("计算机应用"))?.textContent).toContain("—");
      expect(rows.find(row => row.textContent.includes("含收盘价的行业"))?.textContent).toContain("102.00");
    });
  } finally {
    act(() => root.unmount());
    host.remove();
    client.clear();
    vi.unstubAllGlobals();
  }
});
