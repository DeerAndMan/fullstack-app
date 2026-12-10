import { useMemo } from "react";
import type { LineSeriesOption } from "echarts/charts";
import type { EnergyItem } from "@/types/schema";
import { formatPercent } from "@/utils/number";
import styles from "./chart.module.css";
import TradeChart, { timeAxis, type ChartOption } from "./trade-chart";

interface LineDataItem {
  time: string;
  value: number;
  type: string;
  total: EnergyItem;
}

export interface LineProps {
  data: LineDataItem[];
}

export default function LineChart({ data }: LineProps) {
  const option = useMemo<ChartOption>(() => {
    const groups = new Map<string, LineDataItem[]>();
    for (const row of data) {
      const group = groups.get(row.type);
      if (group) group.push(row);
      else groups.set(row.type, [row]);
    }
    const axes = timeAxis([...new Set(data.map(row => row.time))], 0);
    return {
      ...axes,
      yAxis: { type: "value", name: "持仓盈亏" },
      series: Array.from(groups, ([name, rows]): LineSeriesOption => ({
        type: "line", name, symbol: "circle", showSymbol: rows.length === 1, symbolSize: 5,
        data: rows.map(row => [row.time, row.value]),
        lineStyle: { width: 2.3, type: rows[rows.length - 1].value < 0 ? "dashed" : "solid" },
      })),
      tooltip: {
        trigger: "axis", confine: true, enterable: false, appendTo: "body",
        className: styles.stockTooltip,
        padding: [4, 7],
        position: (point, _params, tooltip, _rect, size) => {
          const content = tooltip instanceof HTMLElement ? tooltip.firstElementChild : null;
          if (content instanceof HTMLElement) {
            // 按明细原始宽度缩放，保留窄屏上的完整名称与数值。
            const available = Math.min(document.documentElement.clientWidth, size.viewSize[0]) - 18;
            content.style.zoom = String(Math.min(1, available / Math.max(content.offsetWidth, 1)));
          }
          return [point[0] + 12, point[1] + 12];
        },
        extraCssText: "white-space:nowrap;border-radius:8px;box-shadow:0 4px 16px #15213620;font-variant-numeric:tabular-nums",
        formatter: params => {
          const points = Array.isArray(params) ? params : [params];
          const content = document.createElement("div");
          content.className = styles.stockContent;
          const time = document.createElement("time");
          time.textContent = points[0]?.name ?? "";
          const list = document.createElement("ul");
          content.append(time, list);
          for (const point of points) {
            const row = groups.get(point.seriesName ?? "")?.[point.dataIndex];
            if (!row) continue;
            const { Zxjg, Zqsl, Zxsz, Drykbl, Gfssmmce } = row.total;
            const item = document.createElement("li");
            const name = document.createElement("strong");
            name.textContent = row.type;
            const dot = document.createElement("i");
            if (typeof point.color === "string") dot.style.backgroundColor = point.color;
            item.append(dot, name, ` 盈亏 ${row.value}（${formatPercent(Drykbl)}）· ${Zxjg} × ${Zqsl}股 = ${Zxsz} · 变动 ${Gfssmmce || 0}`);
            list.append(item);
          }
          return content;
        },
      },
    };
  }, [data]);
  return <TradeChart name="持仓盈亏走势" option={option} empty={!data.length} />;
}
