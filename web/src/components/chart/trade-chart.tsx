import { useEffect, useRef, useState, type ReactNode } from "react";
import { Empty } from "antd";
import { init, registerTheme, use, type ComposeOption, type EChartsType } from "echarts/core";
import { BarChart, LineChart, type BarSeriesOption, type LineSeriesOption } from "echarts/charts";
import {
  DataZoomComponent, GridComponent, LegendComponent, TooltipComponent,
  type DataZoomComponentOption, type GridComponentOption, type LegendComponentOption, type TooltipComponentOption,
} from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import { useTheme } from "@/theme/antd-context";

import { ZoomSurface } from "./range-zoom";
import { tradeChartTheme } from "./chart-theme";
import styles from "./chart.module.css";

registerTheme("trade-light", tradeChartTheme("light"));
registerTheme("trade-dark", tradeChartTheme("dark"));

use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, DataZoomComponent, LabelLayout, CanvasRenderer]);

export type ChartOption = ComposeOption<
  LineSeriesOption | BarSeriesOption | GridComponentOption | LegendComponentOption | TooltipComponentOption | DataZoomComponentOption
>;

export function timeAxis(labels: string[], start?: number): ChartOption {
  const zoom = start !== undefined;
  const timestamps = labels.length > 0 && labels.every(label => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(label));
  const singleDay = timestamps && labels.every(label => label.slice(0, 10) === labels[0].slice(0, 10));
  const seconds = timestamps && labels.some((label, i) => i > 0 && label.slice(0, 16) === labels[i - 1].slice(0, 16));
  return {
    animation: false,
    backgroundColor: "transparent",
    legend: { type: "scroll", top: 0, left: 0, right: 4, itemWidth: 18, itemHeight: 8, itemGap: 16 },
    tooltip: { trigger: "axis", confine: true },
    grid: { top: 58, bottom: zoom ? 48 : 12, left: 6, right: 6, outerBoundsMode: "same" },
    xAxis: { type: "category", data: labels, axisLabel: {
      hideOverlap: true,
      formatter: label => timestamps ? label.slice(singleDay ? 11 : 5, seconds ? 19 : 16) : label,
    } },
    dataZoom: [
      { type: "inside", start, end: 100, zoomOnMouseWheel: true, moveOnMouseMove: false },
      { type: "slider", show: zoom, start, end: 100, height: 20, bottom: 4, left: 12, right: 12, moveHandleSize: 0, brushSelect: false },
    ],
  };
}

export default function TradeChart({ name, option, empty, children }: { name: string; option: ChartOption; empty: boolean; children?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<EChartsType>();
  const { theme } = useTheme();

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let instance: EChartsType | undefined;
    const resize = () => {
      if (!element.clientWidth || !element.clientHeight) return;
      if (instance) instance.resize();
      else {
        instance = init(element);
        setChart(instance);
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance?.dispose();
    };
  }, [empty]);

  useEffect(() => {
    if (chart && !chart.isDisposed()) chart.setOption(option, { replaceMerge: ["series", "dataZoom"] });
  }, [chart, option]);

  useEffect(() => {
    if (chart && !chart.isDisposed()) chart.setTheme(theme === "dark" ? "trade-dark" : "trade-light");
  }, [chart, theme]);

  return (
    <section className={styles.panel}>
      <h3>{name}</h3>
      {empty ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={name + "暂无数据"} /> :
        <ZoomSurface accepts={(x, y) => chart?.containPixel({ gridIndex: 0 }, [x, y]) === true}
          onSelect={(from, to) => {
            if (!chart || chart.isDisposed()) return;
            const index = (fraction: number) => Math.round(Number(chart.convertFromPixel({ xAxisIndex: 0 }, fraction * chart.getWidth())));
            const startValue = Math.max(0, index(from));
            const endValue = index(to);
            if (endValue > startValue) chart.dispatchAction({ type: "dataZoom", startValue, endValue });
          }}
          onReset={() => chart?.dispatchAction({ type: "dataZoom", start: 0, end: 100 })}>
          <div ref={host} role="img" aria-label={name} className={styles.plot} />
        </ZoomSurface>}
      {children}
    </section>
  );
}
