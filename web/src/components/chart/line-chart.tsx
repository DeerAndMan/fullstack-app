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
        trigger: "axis", confine: true, enterable: true,
        extraCssText: "max-width:90%;max-height:65%;overflow:auto;white-space:normal;border-radius:8px;box-shadow:0 4px 16px #15213620;font-variant-numeric:tabular-nums",
        formatter: params => {
          const points = Array.isArray(params) ? params : [params];
          const content = document.createElement("div");
          const heading = document.createElement("strong");
          heading.textContent = points[0]?.name ?? "";
          content.append(heading);
          for (const point of points) {
            const row = groups.get(point.seriesName ?? "")?.[point.dataIndex];
            if (!row) continue;
            const { Zxjg, Zqsl, Zxsz, Drykbl, Gfssmmce } = row.total;
            const item = document.createElement("div");
            item.className = styles.stockRow;
            const header = document.createElement("div");
            header.className = styles.stockHeader;
            const name = document.createElement("strong");
            name.className = styles.stockName;
            const dot = document.createElement("i");
            if (typeof point.color === "string") dot.style.backgroundColor = point.color;
            name.append(dot, row.type);
            header.append(name, "盈亏 " + row.value + "（" + formatPercent(Drykbl) + "）");
            const detail = document.createElement("div");
            detail.className = styles.stockMeta;
            detail.textContent = "现价 " + Zxjg + " × " + Zqsl + " 股 = " + Zxsz + " · 股份变动 " + (Gfssmmce || 0);
            item.append(header, detail);
            content.append(item);
          }
          return content;
        },
      },
    };
  }, [data]);
  return <TradeChart name="持仓盈亏走势" option={option} empty={!data.length} />;
}
