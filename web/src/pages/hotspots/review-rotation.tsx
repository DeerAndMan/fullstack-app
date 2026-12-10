import { ZoomSurface, usePlotRange } from "@/components/chart/range-zoom";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Drawer, Empty, Select, Spin, Table } from "antd";
import { z } from "zod";
import { RequestGet, RequestPost } from "@/api/request-schema";
import styles from "./review-rotation.module.css";

const boardSchema = z.object({
  code: z.string(),
  name: z.string(),
  change: z.number(),
  strength: z.number().optional(),
  rank: z.number().optional(),
});
const daySchema = z.object({
  date: z.string(),
  boards: z.array(boardSchema).nullable(),
  review: z
    .object({ url: z.string(), topics: z.array(z.object({ code: z.string(), name: z.string(), count: z.number() })) })
    .optional(),
});
const themeSchema = z.object({
  code: z.string(),
  label: z.string(),
  dates: z.array(z.string()),
  weakDates: z.array(z.string()).optional(),
});
type Theme = z.infer<typeof themeSchema>;
const insightSchema = z.object({
  snapshot: z.string(),
  pending: z.number().optional(),
  daily: z
    .array(
      z.object({
        date: z.string(),
        text: z.string(),
        strong: z.array(z.string()),
        weak: z.array(z.string()),
        groups: z.array(z.object({ name: z.string(), codes: z.array(z.string()) })).optional(),
      })
    )
    .optional(),
  themes: z.array(themeSchema).optional(),
  analysis: z.string().optional(),
});
const reportSchema = insightSchema.extend({ days: z.array(daySchema) });
const stocksSchema = z.object({
  members: z.number(),
  traded: z.number(),
  rows: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      price: z.number(),
      change: z.number(),
      limitUp: z.boolean(),
    })
  ),
});
type Board = z.infer<typeof boardSchema>;
type Day = z.infer<typeof daySchema>;
type Kind = "industry" | "concept";
type Pick = { date: string; board: Board };
const priceBands = ["爆发", "活跃", "下跌"];
const priceThresholds = ["≥ 3%", "0 至 < 3%", "< 0%"];
const pct = (change: number) => (change > 0 ? "+" : "") + change.toFixed(2) + "%";

function monthlyRanks(days: Day[]) {
  const frequency = new Map<string, { code: string; name: string; top: number; burst: number }>();
  for (const day of days) {
    day.boards?.forEach((b, i) => {
      const row = frequency.get(b.code) ?? { code: b.code, name: b.name, top: 0, burst: 0 };
      if (i < 3) row.top++;
      if (b.change >= 3) row.burst++;
      frequency.set(b.code, row);
    });
  }
  return [...frequency.values()].sort((a, b) => b.top - a.top || b.burst - a.burst || a.code.localeCompare(b.code));
}

function bandRows(boards: Board[], tracked: string, themes: Theme[], concept: boolean) {
  if (concept) {
    const trackedCodes = new Set([...themes.map(t => t.code), tracked]);
    const groups: Board[][] = [[], [], []];
    for (const b of boards) {
      if (!trackedCodes.has(b.code) || b.rank === undefined) continue;
      const band = b.rank <= Math.ceil(boards.length * 0.2) ? 0 : b.rank > Math.floor(boards.length * 0.8) ? 2 : 1;
      groups[band].push(b);
    }
    return groups.map(rows => rows.sort((a, b) => a.rank! - b.rank! || a.code.localeCompare(b.code)));
  }
  const groups = [
    boards.filter(b => b.change >= 3),
    boards.filter(b => b.change >= 0 && b.change < 3),
    boards.filter(b => b.change < 0).sort((a, b) => a.change - b.change || a.code.localeCompare(b.code)),
  ];
  return groups.map(group => {
    const visible = group.slice(0, 3);
    const pinned = [...themes.map(t => t.code), tracked];
    for (const code of pinned) {
      const board = group.find(b => b.code === code);
      if (board && !visible.includes(board)) visible.push(board);
    }
    return visible;
  });
}

function RotationChart({
  days: allDays,
  tracked,
  themes,
  sessionDates,
  concept,
  open,
}: {
  days: Day[];
  tracked: string;
  themes: Theme[];
  sessionDates: string[];
  concept: boolean;
  open: (pick: Pick) => void;
}) {
  const zoom = usePlotRange(allDays.length);
  const days = allDays.slice(zoom.start, zoom.end);
  const bands = concept ? ["强势区", "中段", "弱势区"] : priceBands;
  const thresholds = concept ? ["前 20%", "中间 60%", "后 20%"] : priceThresholds;
  // Keep the following two sessions visible when leadership fades, including across week boundaries.
  const follows = (theme: Theme, date: string) => {
    const index = sessionDates.indexOf(date);
    return sessionDates
      .slice(Math.max(0, index - 2), index + 1)
      .some(d => theme.dates.includes(d) || theme.weakDates?.includes(d));
  };
  const drawn = days.map(d => themes.filter(theme => follows(theme, d.date)));
  const columns = days.map((d, i) =>
    bandRows(concept && !d.review ? [] : (d.boards ?? []), tracked, drawn[i], concept)
  );
  const width = columns.length * 180;
  const heights = bands.map((_, k) => 30 + 42 * Math.max(3, ...columns.map(col => col[k].length)));
  const position = (band: number, row: number) => heights.slice(0, band).reduce((a, b) => a + b, 0) + row * 42 + 36;
  const accents = ["#bc2836", "#a8540c", "#236dab", "#7b48a0", "#14756c", "#575c97", "#88446b", "#4b6835"];
  const colors = new Map(themes.map((theme, i) => [theme.code, accents[i % accents.length]]));
  const paths = columns.flatMap((groups, col) => {
    if (!col) return [];
    const previous = new Map(
      columns[col - 1].flatMap((band, k) => band.map((b, i) => [b.code, position(k, i)] as const))
    );
    return groups.flatMap((band, k) =>
      band.flatMap((b, i) => {
        const onTrack = drawn[col].some(t => t.code === b.code) && drawn[col - 1].some(t => t.code === b.code);
        const from = previous.get(b.code);
        if (from === undefined) return [];
        const x = col * 180,
          to = position(k, i);
        return [
          <path
            key={col + b.code}
            d={`M ${x - 14} ${from} C ${x + 2} ${from}, ${x - 2} ${to}, ${x + 14} ${to}`}
            stroke={onTrack ? colors.get(b.code) : tracked === b.code ? "#14756c" : "#829b9a"}
            strokeWidth={tracked === b.code ? 3 : 1.5}
            fill="none"
          />,
        ];
      })
    );
  });
  return (
    <ZoomSurface {...zoom.actions}><div className={styles.scroll}>
      <div className={styles.chart} style={{ minWidth: 72 + days.length * 145 }}>
        <div className={styles.axis}>
          <span>交易日</span>
          {bands.map((v, i) => (
            <div key={v} style={{ height: heights[i] }}>
              <b>{v}</b>
              <small>{thresholds[i]}</small>
            </div>
          ))}
        </div>
        <div className={styles.plot} data-zoom-span="">
          <div className={styles.dates}>
            {days.map(d => (
              <div key={d.date}>
                <small>
                  {new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" }).format(new Date(d.date))}
                </small>
                <b>{d.date.slice(5)}</b>
              </div>
            ))}
          </div>
          <div className={styles.lanes}>
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${width} ${heights.reduce((a, b) => a + b, 0)}`}
              preserveAspectRatio="none"
            >
              {paths}
            </svg>
            {columns.map((groups, col) => (
              <div key={days[col].date} className={styles.column}>
                {groups.map((rows, k) => (
                  <div key={k} className={styles.lane} style={{ height: heights[k] }}>
                    {rows.map(b => {
                      const date = days[col].date;
                      const theme = drawn[col].find(t => t.code === b.code);
                      const selected = theme?.dates.includes(date)
                        ? "强"
                        : theme?.weakDates?.includes(date)
                          ? "弱"
                          : "";
                      return (
                        <button
                          key={b.code}
                          className={b.code === tracked ? styles.tracked : undefined}
                          style={
                            theme
                              ? {
                                  borderColor: colors.get(b.code),
                                  backgroundColor: selected ? colors.get(b.code) : "white",
                                  color: selected ? "white" : colors.get(b.code),
                                }
                              : undefined
                          }
                          title={[
                            b.name,
                            selected && "AI 判" + selected,
                            b.rank && "强度第" + b.rank + "名",
                            pct(b.change),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          aria-label={[date, b.name, selected && "AI 判" + selected, pct(b.change)]
                            .filter(Boolean)
                            .join(" ")}
                          onClick={() => open({ date: days[col].date, board: b })}
                        >
                          <span>{b.name}</span>
                          <small>
                            {concept ? [selected, "#" + b.rank].filter(Boolean).join(" · ") : pct(b.change)}
                          </small>
                        </button>
                      );
                    })}
                    {!rows.length && (
                      <small className={styles.gap}>
                        {days[col].boards && (!concept || days[col].review) ? "—" : "资料缺失"}
                      </small>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div></ZoomSurface>
  );
}

function SourceLinks({ day }: { day: Day }) {
  return (
    <span className={styles.sources}>
      {day.review && (
        <a href={day.review.url} target="_blank" rel="noreferrer">
          开盘啦涨停复盘
        </a>
      )}
      {!!day.boards?.length && (
        <a
          href={`https://api.zizizaizai.com/v3/market/plates/17/rank?date1=${day.date}&limit=2000`}
          target="_blank"
          rel="noreferrer"
        >
          自在量化题材强度榜
        </a>
      )}
    </span>
  );
}

function StockLeaders({ pick, kind, day }: { pick: Pick; kind: Kind; day: Day }) {
  const hot = day.review?.topics.find(t => t.code === pick.board.code);
  const query = useQuery({
    queryKey: ["rotation-leaders", kind, pick.date, pick.board.code],
    retry: false,
    queryFn: async ({ signal }) =>
      (
        await RequestGet("/api/v1/review/rotation/stocks", {
          params: { kind, date: pick.date, code: pick.board.code },
          schema: stocksSchema,
          signal,
          timeout: 110000,
        })
      ).data,
  });
  return (
    <>
      <p>
        {pick.date} 收盘 · 板块涨跌幅 <strong>{pct(pick.board.change)}</strong>
      </p>
      {kind === "concept" && (
        <p>
          题材强度 {pick.board.strength?.toLocaleString()} 分，排名 {pick.board.rank} / {day.boards?.length}。
          {hot && `开盘啦「${hot.name}」当日收录 ${hot.count} 只。`} <SourceLinks day={day} />
        </p>
      )}
      {query.isPending ? (
        <Spin />
      ) : query.isError ? (
        <Alert
          type="error"
          message="当天成份或收盘行情暂时无法读取"
          action={<Button onClick={() => void query.refetch()}>重试</Button>}
        />
      ) : (
        <>
          <p>
            当日成份 {query.data.members} 只，有有效成交行情的 {query.data.traded} 只。按收盘涨幅降序取前
            20，同幅按代码排列。
          </p>
          <Table
            size="small"
            rowKey="code"
            pagination={false}
            dataSource={query.data.rows}
            locale={{ emptyText: "当日成份中没有有效成交行情" }}
            columns={[
              { title: "排名", width: 52, render: (_, __, i) => i + 1 },
              {
                title: "股票",
                render: (_, r) => (
                  <>
                    <b>{r.name}</b>
                    <small className={styles.code}>{r.code}</small>
                  </>
                ),
              },
              { title: "收盘价", align: "right", render: (_, r) => r.price.toFixed(2) },
              {
                title: "涨跌幅",
                align: "right",
                render: (_, r) => (
                  <span className={r.change < 0 ? styles.negative : styles.positive}>
                    {pct(r.change)}
                    {r.limitUp ? " · 涨停" : ""}
                  </span>
                ),
              },
            ]}
          />
        </>
      )}
    </>
  );
}

function MonthView({ kind, through }: { kind: Kind; through: string }) {
  const cache = useQueryClient();
  const key = ["review-rotation-professional", kind, through];
  const q = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      (
        await RequestGet("/api/v1/review/rotation", {
          schema: reportSchema,
          params: { kind, through },
          signal,
          timeout: 160000,
        })
      ).data,
    retry: false,
  });
  const analysis = useMutation({
    mutationFn: async () =>
      (
        await RequestPost(
          "/api/v1/review/rotation/analysis",
          { kind, through },
          {
            schema: z.string(),
            timeout: 200000,
          }
        )
      ).data,
    onSettled: () => cache.invalidateQueries({ queryKey: key }),
  });
  const [wholeMonth, setWholeMonth] = useState(false);
  const [offset, setOffset] = useState<number>();
  const [week, setWeek] = useState("");
  const [tracked, setTracked] = useState("");
  const [pick, setPick] = useState<Pick>();
  if (q.isPending)
    return (
      <p role="status">
        <Spin size="small" />
        　正在读取各交易日行情，首次查询会保存历史快照。遇到数据源限流时自动等待重试。
      </p>
    );
  if (q.isError)
    return (
      <Alert
        type="error"
        message="月度交易日或板块行情暂时无法读取"
        action={<Button onClick={() => void q.refetch()}>重试</Button>}
      />
    );
  const days = q.data.days;
  if (!days.length) return <Empty description="所选期间暂无已收盘交易日" />;
  const covered = days.filter(d => d.boards?.length && (kind === "industry" || d.review)).length;
  const ranks = monthlyRanks(days);
  const insight = q.data;
  const themes = insight.themes ?? [];
  const trackedRanks = [...themes]
    .filter(t => t.dates.length > 0)
    .sort((a, b) => b.dates.length - a.dates.length || a.code.localeCompare(b.code))
    .slice(0, 6)
    .flatMap(theme => ranks.filter(r => r.code === theme.code));
  const summaryRanks = kind === "concept" ? trackedRanks : ranks.filter(r => r.top > 0).slice(0, 3);
  const lastStart = Math.max(0, days.length - 5);
  const start = Math.min(offset ?? lastStart, lastStart);
  const weeks = new Map<string, Day[]>();
  for (const day of days) {
    const monday = new Date(day.date);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    const sessions = weeks.get(key) ?? [];
    sessions.push(day);
    weeks.set(key, sessions);
  }
  const visible = wholeMonth ? days : (weeks.get(week) ?? days.slice(start, start + 5));
  const text = insight.analysis;
  return (
    <>
      <div className={styles.summary}>
        <div>
          <small>{kind === "concept" ? "双源覆盖" : "行情覆盖"}</small>
          <strong>
            {covered} / {days.length} 日
          </strong>
        </div>
        {summaryRanks.map(r => (
          <button key={r.code} onClick={() => setTracked(r.code)}>
            <small>
              {kind === "concept"
                ? `AI 主线 · 入选 ${themes.find(t => t.code === r.code)?.dates.length} 日`
                : `涨幅前三 · ${r.top} 日`}
            </small>
            <strong>{r.name}</strong>
          </button>
        ))}
      </div>
      <div className={styles.controls}>
        <Select
          aria-label="跟踪板块"
          showSearch
          allowClear
          optionFilterProp="label"
          placeholder={kind === "concept" ? "查找其他概念" : "查找行业"}
          value={tracked || undefined}
          onChange={v => setTracked(v ?? "")}
          style={{ width: 220 }}
          options={ranks.map(r => ({ value: r.code, label: r.name + " · " + r.code }))}
        />
        <div>
          <select
            aria-label="选择交易周"
            value={wholeMonth ? "" : week}
            onChange={e => {
              setWholeMonth(false);
              setWeek(e.target.value);
            }}
          >
            <option value="">五日滚动</option>
            {[...weeks].map(([key, ds]) => (
              <option key={key} value={key}>
                {ds[0].date.slice(5)} 至 {ds.at(-1)!.date.slice(5)}
              </option>
            ))}
          </select>
          <Button onClick={() => setWholeMonth(!wholeMonth)}>{wholeMonth ? "五日视图" : "整月视图"}</Button>
          <Button disabled={!!week || wholeMonth || start === 0} onClick={() => setOffset(Math.max(0, start - 5))}>
            上一组
          </Button>
          <span>
            {visible[0].date.slice(5)} — {visible.at(-1)!.date.slice(5)}
          </span>
          <Button
            disabled={!!week || wholeMonth || start === lastStart}
            onClick={() => setOffset(Math.min(lastStart, start + 5))}
          >
            下一组
          </Button>
        </div>
      </div>
      {covered < days.length && (
        <Alert
          type="warning"
          message={`${days.length - covered} 个交易日缺少已核验的复盘资料`}
          action={<Button onClick={() => void q.refetch()}>重新读取</Button>}
        />
      )}
      <RotationChart
        key={`${kind}:${visible[0]?.date}:${visible.at(-1)?.date}`}
        concept={kind === "concept"}
        sessionDates={days.map(d => d.date)}
        days={visible}
        themes={themes}
        tracked={tracked}
        open={p => {
          setPick(p);
          setTracked(p.board.code);
        }}
      />
      <p className={styles.note}>
        {kind === "concept"
          ? "按当日题材强度排名分区。实色节点标出 AI 判定的强、弱概念，# 为强度排名。描边跟踪随后两个交易日，点击可看来源与当天强股。"
          : "各区取当日涨幅或跌幅最大的三个行业。缺行情时断线，点击可看当天强股。"}
      </p>
      <div className={styles.analysis}>
        <b>{kind === "concept" ? "AI 概念主线复盘" : "AI 行业月度解读"}</b>
        {text && <p>{text}</p>}
        {kind === "concept" ? (
          <>
            {!!insight.pending && <span>{insight.pending} 个交易日待筛选</span>}
            {(!text || !!insight.pending) && <small>当日筛选随收盘复盘归档。</small>}
            {!!insight.pending && (
              <Button loading={analysis.isPending} onClick={() => analysis.mutate()}>
                补齐缺失日期
              </Button>
            )}
          </>
        ) : (
          !text && (
            <Button loading={analysis.isPending} disabled={!covered} onClick={() => analysis.mutate()}>
              生成 DeepSeek 解读
            </Button>
          )
        )}
        {analysis.isError && <Alert type="error" message="解读暂未生成，可重试" />}
      </div>
      {kind === "concept" && !!insight.daily?.length && (
        <div className={styles.daily}>
          {visible.map(day => {
            const review = insight.daily?.find(r => r.date === day.date);
            if (!review) return null;
            const names = (codes: string[]) =>
              codes
                .map(code => day.boards?.find(b => b.code === code)?.name)
                .filter(Boolean)
                .join("、") || "无";
            const directions = (codes: string[]) => {
              const remaining = new Set(codes);
              const labels: string[] = [];
              for (const group of review.groups ?? []) {
                const related = group.codes.filter(code => remaining.has(code));
                if (related.length < 2) continue;
                labels.push(group.name + "（" + related.length + "）");
                related.forEach(code => remaining.delete(code));
              }
              if (remaining.size) labels.push(names([...remaining]));
              return labels.join("、") || "无";
            };
            return (
              <details key={day.date}>
                <summary>
                  <b>{day.date.slice(5)}</b>　强 · {directions(review.strong)}　 弱 · {directions(review.weak)}
                </summary>
                <p>{review.text}</p>
                <p>
                  强势概念　{names(review.strong)}
                  <br />
                  弱势概念　{names(review.weak)}
                </p>
                {review.groups?.map(g => (
                  <p key={g.codes.join("-")}>
                    <b>{g.name}</b>　{names(g.codes)}
                  </p>
                ))}
                <SourceLinks day={day} />
              </details>
            );
          })}
        </div>
      )}
      <Drawer
        open={!!pick}
        onClose={() => setPick(undefined)}
        title={pick?.board.name + " · 当日强股"}
        width="min(520px, 100vw)"
      >
        {pick && <StockLeaders pick={pick} kind={kind} day={days.find(d => d.date === pick.date)!} />}
      </Drawer>
    </>
  );
}
export default function ReviewRotation({ date }: { date: string }) {
  const [month, setMonth] = useState(date.slice(0, 7));
  const [kind, setKind] = useState<Kind>("concept");
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const through = last < date ? last : date;
  return (
    <Card className={styles.card} title={kind === "concept" ? "月度概念轮动" : "月度行业轮动"}>
      <div className={styles.controls}>
        <div>
          <label>
            复盘月份　
            <input
              type="month"
              value={month}
              max={date.slice(0, 7)}
              onChange={e => {
                const value = e.target.value;
                if (/^\d{4}-\d{2}$/.test(value) && value <= date.slice(0, 7)) setMonth(value);
              }}
            />
          </label>
          <div role="group" aria-label="板块分类">
            {(["concept", "industry"] as const).map(k => (
              <Button
                key={k}
                aria-pressed={kind === k}
                type={kind === k ? "primary" : "default"}
                onClick={() => setKind(k)}
              >
                {k === "industry" ? "行业" : "概念"}
              </Button>
            ))}
          </div>
        </div>
        <small>
          {kind === "concept" ? "开盘啦 · 自在量化" : "自在量化"} · 截至 {through}
        </small>
      </div>
      <MonthView key={kind + through} kind={kind} through={through} />
    </Card>
  );
}
