import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Drawer, Empty, Pagination, Spin, Table, Tag } from "antd";
import { z } from "zod";
import { RequestGet } from "@/api/request-schema";
import styles from "./review.module.css";

const tokenCount = z.number().int().nonnegative();
const usageSchema = z.object({input:tokenCount, output:tokenCount, total:tokenCount});
const summarySchema = usageSchema.extend({calls:tokenCount, missing:tokenCount});
type Usage = z.infer<typeof usageSchema>;
type TokenSummary = z.infer<typeof summarySchema>;

function tokenText(usage: Usage) {
  return `输入 ${usage.input.toLocaleString("zh-CN")} · 输出 ${usage.output.toLocaleString("zh-CN")} · 合计 ${usage.total.toLocaleString("zh-CN")} token`;
}

function UsageTotal({title, summary}: {title:string; summary:TokenSummary}) {
  const {calls,missing} = summary;
  return <p><strong>{title}</strong>　{calls} 次调用 · {calls > 0 && missing === calls ? "用量未知" :
    (missing ? "已知用量 · " : "") + tokenText(summary)}
    {missing > 0 && `（${missing} 次尚无用量记录）`}</p>;
}

const runSchema = z.object({
  id: z.string(), kind: z.string(), provider: z.string(), state: z.string(),
  started: z.number(), ended: z.number().optional(), elapsedMs: z.number().optional(), lastSeen: z.number().optional(),
  deepSeek: summarySchema.optional(), reason: z.string().optional(), retryReason: z.string().optional(),
});
const stepSchema = z.object({
  usage: usageSchema.optional(), id: z.string(), name: z.string(), api: z.string(), state: z.string(), started: z.number(),
  ended: z.number().optional(), elapsedMs: z.number().optional(), reason: z.string().optional(),
});
const pageSchema = z.object({rows: z.array(stepSchema), total: z.number(), pageSize: z.number()});
type Run = z.infer<typeof runSchema>;
const kinds: Record<string,string> = {warm:"定时预热", close:"定时收盘", manual:"手动更新", advice:"单独生成 AI 建议"};
const sources: Record<string,string> = {public:"公开行情", baostock:"BaoStock", deepseek:"DeepSeek"};
const states: Record<string,string> = {running:"进行中", done:"完成", failed:"失败", partial:"部分完成",
  unpublished:"行情待发布", timeout:"超时", interrupted:"中断", skipped:"已跳过"};
const shanghai = new Intl.DateTimeFormat("zh-CN", {timeZone:"Asia/Shanghai",hour12:false,
  hour:"2-digit",minute:"2-digit",second:"2-digit",fractionalSecondDigits:3});
function clock(ms?: number) { return ms == null ? "—" : shanghai.format(ms); }
function duration(start: number, end?: number, elapsedMs?: number) {
  if (end == null) return "—";
  const ms = elapsedMs ?? Math.max(0,end-start);
  if (ms < 1000) return ms + " 毫秒";
  const seconds = Math.floor(ms/1000);
  if (seconds < 60) return (ms/1000).toFixed(1) + " 秒";
  return (seconds >= 3600 ? Math.floor(seconds/3600) + " 小时 " : "") +
    Math.floor(seconds%3600/60) + " 分 " + seconds%60 + " 秒";
}
function status(state: string) {
  const color = state === "done" ? "green" : state === "running" ? "blue" :
    ["failed","timeout","interrupted"].includes(state) ? "red" : "default";
  return <Tag color={color}>{states[state] ?? state}</Tag>;
}

function RunDetails({date, run}: {date: string; run: Run}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const steps = useQuery({
    queryKey:["review-log-steps",date,run.id,page,filter,run.state],
    queryFn: async ({signal}) => (await RequestGet("/api/v1/review/logs", {
      params:{date,run:run.id,page,...(filter === "slow" ? {order:"duration"} : {filter})},schema:pageSchema,signal,
    })).data,
    refetchInterval: run.state === "running" ? 3000 : false,
  });
  return <>
    <p>{status(run.state)} {sources[run.provider] ?? run.provider} · 开始 {clock(run.started)} · 结束 {clock(run.ended)} ·
      总耗时 {duration(run.started,run.ended ?? (run.state === "running" ? Date.now() : undefined),run.elapsedMs)}</p>
    {run.deepSeek && <UsageTotal title="本轮 DeepSeek 用量" summary={run.deepSeek}/>}
    {run.lastSeen && <p>最后心跳 {clock(run.lastSeen)}</p>}
    {run.retryReason && <Alert showIcon type="warning" message={"本轮重试原因 · " + run.retryReason}/>}
    {run.reason && <p>{run.reason}</p>}
    <label>步骤筛选　<select value={filter} onChange={e => {setFilter(e.target.value);setPage(1);}}>
      <option value="">全部步骤</option><option value="slow">耗时最长优先</option><option value="running">进行中</option><option value="errors">失败或中断</option>
    </select></label>
    {steps.isError ? <Alert type="error" message="无法读取步骤日志" action={<Button onClick={() => void steps.refetch()}>重试</Button>}/> :
      <Table size="small" loading={steps.isPending} pagination={false} scroll={{x:830}}
        rowKey="id" dataSource={steps.data?.rows} locale={{emptyText:"暂无匹配的步骤"}}
        columns={[
          {title:"步骤 / 接口",width:300,render:(_,r) => <div className={styles.logStep}>{r.name}
            {r.api.length > 120 ? <details><summary>{r.api.slice(0,70)}…</summary><small>{r.api}</small></details> : r.api && <small>{r.api}</small>}{r.reason && <small>{r.reason}</small>}
            {r.usage ? <small>{tokenText(r.usage)}</small> :
              r.api === "POST https://api.deepseek.com/chat/completions" && <small>{r.state === "running" ? "等待 DeepSeek 返回用量" : "DeepSeek 用量未知"}</small>}</div>},
          {title:"状态",width:84,render:(_,r) => status(r.state)},
          {title:"开始",width:112,render:(_,r) => clock(r.started)},
          {title:"结束",width:112,render:(_,r) => clock(r.ended)},
          {title:"耗时",width:125,render:(_,r) => duration(r.started,r.ended ?? (r.state === "running" ? Date.now() : undefined),r.elapsedMs)},
        ]}/>}
    {steps.data && <Pagination size="small" current={page} total={steps.data.total} pageSize={steps.data.pageSize}
      onChange={setPage} showSizeChanger={false} hideOnSinglePage/>}
  </>;
}

function DatedLogs({date}: {date: string}) {
  const [chosen,setChosen] = useState("");
  const runs = useQuery({
    queryKey:["review-log-runs",date], enabled:!!date,
    queryFn: async ({signal}) => (await RequestGet("/api/v1/review/logs", {
      params:{date},schema:z.array(runSchema),signal,
    })).data,
    refetchInterval: q => q.state.data?.some(r => r.state === "running") ? 3000 : 20_000,
  });
  if (!date) return null;
  if (runs.isPending) return <Spin/>;
  if (runs.isError) return <Alert type="error" message="无法读取任务日志" action={<Button onClick={() => void runs.refetch()}>重试</Button>}/>;
  const current = runs.data.find(r => r.id === chosen) ?? runs.data[0];
  if (!current) return <Empty description="该日期暂无已记录的任务"/>;
  const closes = runs.data.filter(r => r.kind === "close" && r.state !== "skipped");
  const latest = closes[0];
  const closeUsage = {input:0, output:0, total:0, calls:0, missing:0};
  for (const {deepSeek} of closes) {
    if (!deepSeek) continue;
    closeUsage.input += deepSeek.input;
    closeUsage.output += deepSeek.output;
    closeUsage.total += deepSeek.total;
    closeUsage.calls += deepSeek.calls;
    closeUsage.missing += deepSeek.missing;
  }
  return <div className={styles.logBody}>
    {closes.length > 1 && <p>从首次收盘尝试到最近一轮（含重试间隔）　
      {duration(closes[closes.length-1].started,latest.ended ?? (latest.state === "running" ? Date.now() : undefined))}</p>}
    {closes.length > 1 && closes.every(r => r.deepSeek) && <UsageTotal title="当日收盘用量（含重试）" summary={closeUsage}/>}
    <label>任务记录　<select value={current.id} onChange={e => setChosen(e.target.value)}>
      {runs.data.map(r => <option key={r.id} value={r.id}>{clock(r.started)} · {kinds[r.kind]} · {states[r.state]}</option>)}
    </select></label>
    <RunDetails key={current.id} run={current} date={date}/>
  </div>;
}

export default function ReviewLogs({date}: {date?: string}) {
  const [selected,setSelected] = useState<string>();
  return <>
    <Button disabled={!date} onClick={() => setSelected(date)}>任务日志</Button>
    <Drawer title="逐日复盘任务日志" width="min(960px, 100vw)" open={selected !== undefined} onClose={() => setSelected(undefined)}>
      {selected !== undefined && <>
        <label>日志日期（北京时间）　<input type="date" value={selected} onChange={e => setSelected(e.target.value)}/></label>
        <DatedLogs key={selected} date={selected}/>
      </>}
    </Drawer>
  </>;
}
