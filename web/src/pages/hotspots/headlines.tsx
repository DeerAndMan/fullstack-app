import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Segmented, Skeleton } from "antd";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { marketFeedOptions, marketFeeds } from "./data";
import type { MarketRow } from "./data";
import { FeedPanel } from "./panels";
import { useFlashRefresh } from "./flash-refresh";
import { NewsList } from "./news-list";
import { useRememberedMarketSource } from "./source";
import styles from "./hotspots.module.css";

const sources = [
  { value: "flash-sina", label: "新浪财经", color: "blue" },
  { value: "flash-kaipanla", label: "开盘啦", color: "purple" },
  { value: "flash-eastmoney", label: "东方财富", color: "orange" },
  { value: "flash-ths", label: "同花顺", color: "cyan" },
] as const;

const tabs = [{ value: "all", label: "全部" }, ...sources] as const;

const routineIndexQuote = /^(?:香港|美国|日本|欧洲)?(?:A股|港股|美股|三大(?:股指|指数)|沪深(?:两市|三大指数)|沪指|上证(?:指数|综指)|深证成指|创业板指|科创50|沪深300|恒生(?:科技)?指数|纳斯达克(?:指数)?|道琼斯(?:指数)?|标普500(?:指数)?|日经225(?:指数)?)[^。；：]{0,16}(?:涨|跌|高开|低开|开盘|收盘|点位)/;
const routineEtfQuote = /^(?:部分)?(?:宽基|沪深300|中证(?:500|1000|2000)|上证50|科创50|创业板)\s*ETF[^。；：]{0,15}(?:放量|缩量|成交|涨|跌|开盘|收盘)/i;

function newestFirst(a: MarketRow, b: MarketRow) {
  return (b.date ?? "").localeCompare(a.date ?? "");
}

function visibleHeadlines(rows: MarketRow[], compact: boolean) {
  return rows.filter(row => !routineIndexQuote.test(row.name) && !routineEtfQuote.test(row.name))
    .sort(newestFirst).slice(0, compact ? 4 : 12);
}

export function Headlines({ compact = false }: { compact?: boolean }) {
  const [feed, setFeed] = useRememberedMarketSource("flashSource", tabs);
  const selectedSources = useMemo(() => sources.filter(source => feed === "all" || source.value === feed), [feed]);
  const requests = useMemo(() => selectedSources.map(source => marketFeedOptions(source.value)), [selectedSources]);
  const queries = useQueries({ queries: requests });
  const client = useQueryClient();
  const refetch = useCallback((options: { cancelRefetch: boolean }) => Promise.all(
    requests.map(({ queryKey }) => client.refetchQueries({ queryKey, exact: true }, options)),
  ), [client, requests]);
  const fetching = queries.some(query => query.isFetching);
  const { active, afterCutoff, countdown, toggle } = useFlashRefresh(feed, {
    refetch, fetchStatus: fetching ? "fetching" : "idle",
    dataUpdatedAt: Math.max(...queries.map(query => query.dataUpdatedAt)),
    errorUpdatedAt: Math.max(...queries.map(query => query.errorUpdatedAt)),
  });
  const countingDown = active && !fetching && typeof countdown === "number";
  let refreshStatus = "自动刷新已暂停";
  if (afterCutoff) refreshStatus = "北京时间 16:00 起停止自动刷新";
  else if (fetching) refreshStatus = "正在刷新…";
  else if (countingDown) refreshStatus = `${countdown} 秒后刷新 · 16:00 停止（北京时间）`;
  else if (active) refreshStatus = countdown === null ? "下次刷新将超过 16:00，已跳过" : "正在安排刷新…";

  const picker = <Segmented aria-label="快讯来源" size={compact ? "small" : "middle"}
    value={feed} onChange={setFeed} options={[...tabs]} />;
  const controls = (
    <div className={styles.refreshControls}>
      <span className={`${styles.muted} ${styles.refreshStatus}`} role={countingDown ? "timer" : "status"}>
        {refreshStatus}
      </span>
      <div className={styles.refreshActions}>
        <Button size="small" disabled={afterCutoff} onClick={toggle}>{active ? "暂停自动刷新" : "开启自动刷新"}</Button>
        <Button size="small" icon={<ReloadOutlined aria-hidden />} loading={fetching}
          onClick={() => void refetch({ cancelRefetch: false })}>刷新一次</Button>
      </div>
    </div>
  );
  const empty = <p className={styles.note}>近期暂无重点快讯。</p>;
  if (feed !== "all") {
    const query = queries[0];
    return <FeedPanel title="重点快讯" feed={feed} query={query} compact={compact} showRefresh={false}
      note={query.data?.message} extra={picker} controls={controls}>
      {rows => {
        const selected = visibleHeadlines(rows, compact);
        return selected.length ? <NewsList rows={selected} /> : empty;
      }}
    </FeedPanel>;
  }

  const rows = selectedSources.flatMap((source, i) => {
    const data = queries[i].data;
    if (!data || data.status === "unavailable") return [];
    return visibleHeadlines(data.rows, compact).map(row => ({
      ...row, code: `${source.value}:${row.code}`, feedSource: source,
    }));
  }).sort(newestFirst);
  const warnings = selectedSources.flatMap(({ label }, i) => {
    const { data, isError } = queries[i];
    if (data?.status === "unavailable" || (isError && !data)) return [`${label}暂不可用`];
    if (isError || data?.status === "stale") return [`${label}显示上次获取的数据`];
    return [];
  });
  const pending = queries.some(query => query.isPending);
  return <Card title="重点快讯" className={styles.panel} extra={picker} size={compact ? "small" : "default"}>
    {controls}
    {warnings.length > 0 && <Alert type="warning" showIcon message={warnings.join("；")} />}
    {rows.length > 0 ? <NewsList rows={rows} /> : pending
      ? <Skeleton active title={false} paragraph={{ rows: 4 }} />
      : queries.some(query => query.data && query.data.status !== "unavailable") && empty}
    <div className={styles.source}>
      {selectedSources.map(({ value, label }, i) => (
        <a key={value} href={queries[i].data?.sourceUrl ?? marketFeeds[value]} target="_blank" rel="noreferrer">{label}</a>
      ))}
    </div>
  </Card>;
}
