import { useMemo } from "react";
import type { LineSeriesOption } from "echarts/charts";
import { formatNumber } from "@/utils/number";
import { useTheme } from "@/theme/antd-context";
import { seriesColors } from "./chart-theme";
import TradeChart, { timeAxis, type ChartOption } from "./trade-chart";

interface LinePoint {
  time: string;
  value: number;
  proportion: number;
}

export interface DualAxesProps {
  data: LinePoint[];
  closeNum: boolean;
}

export default function DualAxesChart({ data, closeNum }: DualAxesProps) {
  const { theme } = useTheme();
  const option = useMemo<ChartOption>(() => {
    function line(field: "value" | "proportion"): LineSeriesOption {
      const isRate = field === "proportion";
      const values = data.map(row => row[field]);
      let low = 0;
      let high = 0;
      values.forEach((value, index) => {
        if (value < values[low]) low = index;
        if (value >= values[high]) high = index;
      });
      const marked = new Set([low, high, values.length - 1]);
      const unit = isRate ? "%" : "";
      return {
        type: "line", name: isRate ? "当日收益率" : "当日盈亏", yAxisIndex: isRate ? 1 : 0,
        data: values, symbol: "circle", showAllSymbol: true,
        symbolSize: (_, point) => marked.has(point.dataIndex) ? 5 : 0,
        lineStyle: { width: isRate ? 2 : 2.5, type: isRate ? "dashed" : "solid" },
        areaStyle: isRate ? undefined : {
          origin: 0,
          color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [
            { offset: 0, color: seriesColors[theme][0] + "26" }, { offset: 1, color: seriesColors[theme][0] + "03" },
          ] },
        },
        tooltip: { valueFormatter: value => formatNumber(Number(value)) + unit },
        label: {
          show: isRate || !closeNum, fontSize: 11, position: isRate ? "top" : "bottom",
          formatter: point => marked.has(point.dataIndex) ? formatNumber(values[point.dataIndex]) + unit : "",
        },
        labelLayout: { hideOverlap: true },
      };
    }
    return {
      ...timeAxis(data.map(row => row.time), 0),
      yAxis: [{ type: "value", name: "盈亏" }, { type: "value", name: "收益率", axisLabel: { formatter: "{value}%" }, splitLine: { show: false } }],
      series: [line("value"), line("proportion")],
    };
  }, [data, closeNum, theme]);
  return <TradeChart name="账户盈亏与收益率" option={option} empty={!data.length} />;
}
