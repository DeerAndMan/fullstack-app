import { useMemo } from "react";
import { Button, Card, Col, DatePicker, Empty, Row, Segmented, Space, Spin, Statistic, Table, Tag } from "antd";
import { seriesColors } from "@/components/chart/chart-theme";
import styles from "@/components/chart/chart.module.css";
import TradeChart, { timeAxis, type ChartOption } from "@/components/chart/trade-chart";
import type { LineSeriesOption } from "echarts/charts";
import dayjs from "dayjs";

import { groupByOptions, tradeStatsQuery } from "@/api/trade";
import { useTheme } from "@/theme/antd-context";
import { formatNumber, formatPercent, minus, plus, round, times, toPercent } from "@/utils/number";

import type { ColumnsType } from "antd/es/table";
import type { RangePickerProps } from "antd/es/date-picker";
import type { GroupByType } from "@/api/trade";
import type { PeriodStats } from "@/types/schema";

const { RangePicker } = DatePicker;

const PROFIT_COLORS = {
  light: { up: "#bb5052", down: "#357a65" },
  dark: { up: "#e78b89", down: "#79bea4" },
} as const;

/** 趋势图上的单个数据点 */
type TrendPoint = {
  period: string;
  区间盈亏: number;
  累计盈亏: number;
  收益率: number;
  累计收益率: number;
};

/** 两条累计线的字段名 */
type CumField = "累计盈亏" | "累计收益率";

/** 单条累计线在当前区间内的极值信息 */
type Extreme = {
  maxIndex: number;
  minIndex: number;
  maxValue: number;
  minValue: number;
  maxPeriod: string;
  minPeriod: string;
};

/**
 * 汇总统计视图：按 周度/月度(按天)/半年度/年度/整体 粒度聚合，
 * 日期区间可自定义，展示整体指标卡片、趋势图与分期明细。
 */
export default function StatsTab() {
  const { statsQuery, rangeQuery, stateOperations, operations } = tradeStatsQuery();
  const { groupBy, setGroupBy, dateRange, setDateRange, bounds } = stateOperations;
  const { theme: mode } = useTheme();

  const palette = PROFIT_COLORS[mode];
  const [rateColor, profitColorLine, cumulativeRateColor] = seriesColors[mode];
  // 图表数值标签用中性高对比色，不再跟柱子同色（红字压红柱会糊成一片）
  const labelFill = mode === "dark" ? "#c9d3e1" : "#47586c";

  const profitColor = (value: number) =>
    value > 0 ? palette.up : value < 0 ? palette.down : undefined;

  const list = statsQuery.data?.data.list ?? [];
  const overall = statsQuery.data?.data.overall ?? null;
  // 日期范围未就绪前也视为加载中，避免闪现「暂无数据」
  const loading = statsQuery.isLoading || rangeQuery.isLoading || !dateRange;

  const pickerChange = (val: RangePickerProps["value"]) => {
    if (val instanceof Array && val[0] && val[1]) {
      setDateRange([dayjs(val[0]), dayjs(val[1])]);
    }
  };

  // 趋势图数据：「区间盈亏」柱 + 三条折线（按日期正序，时间轴从左往右）：
  //   当期收益率、累计盈亏、累计收益率。
  // 两条累计线都从查询区间的起点起算，所以选月度看到的就是本月累计，
  // 周度 / 半年度 / 年度 / 整体同理，跟着查询区间走。
  // 累计盈亏按金额直接相加；累计收益率按日收益率复利连乘，口径与后端 overall 一致。
  const trendData = useMemo<TrendPoint[]>(() => {
    let cumProfit = 0;
    let nav = 1;

    return list.map(p => {
      cumProfit = plus(cumProfit, p.totalProfit);
      nav = times(nav, plus(1, p.profitRate));

      return {
        period: p.periodLabel,
        区间盈亏: round(p.totalProfit),
        累计盈亏: round(cumProfit),
        收益率: toPercent(p.profitRate),
        累计收益率: toPercent(minus(nav, 1)),
      };
    });
  }, [list]);

  // 两条累计线的极值：在当前查询区间内分别取「累计盈亏」「累计收益率」的最高 / 最低点。
  // 同一份结果既用于图上打标，也用于趋势卡片右上角的摘要文字。
  // 粒度或日期区间变化时 trendData 会重算，极值自然跟着当前区间走。
  const trendExtremes = useMemo(() => {
    if (!trendData.length) return null;

    const pick = (field: CumField): Extreme => {
      let maxIndex = 0;
      let minIndex = 0;

      trendData.forEach((d, i) => {
        if (d[field] > trendData[maxIndex][field]) maxIndex = i;
        if (d[field] < trendData[minIndex][field]) minIndex = i;
      });

      return {
        maxIndex,
        minIndex,
        maxValue: trendData[maxIndex][field],
        minValue: trendData[minIndex][field],
        maxPeriod: trendData[maxIndex].period,
        minPeriod: trendData[minIndex].period,
      };
    };

    return { 累计盈亏: pick("累计盈亏"), 累计收益率: pick("累计收益率") };
  }, [trendData]);

  // 明细表反序：最新日期排最上面，和图表的时间轴方向刻意区分开
  const tableData = useMemo(() => [...list].reverse(), [list]);

  const trendConfig = useMemo<ChartOption>(() => {
    function cumulative(field: CumField, color: string, axis: number): LineSeriesOption {
      const extreme = trendExtremes?.[field];
      const unit = axis ? "%" : "";
      return {
        type: "line", name: field, yAxisIndex: axis, color, symbol: "circle", showAllSymbol: true,
        symbolSize: (_, point) => point.dataIndex === extreme?.maxIndex || point.dataIndex === extreme?.minIndex ? 5 : 0,
        data: trendData.map(point => point[field]),
        tooltip: { valueFormatter: value => formatNumber(Number(value)) + unit },
        label: {
          show: true, fontSize: 11,
          formatter: point => {
            if (point.dataIndex === extreme?.maxIndex) return "最高 " + formatNumber(extreme.maxValue) + unit;
            if (point.dataIndex === extreme?.minIndex) return "最低 " + formatNumber(extreme.minValue) + unit;
            return "";
          },
        },
        labelLayout: { hideOverlap: true },
      };
    }
    return {
      ...timeAxis(trendData.map(point => point.period), trendData.length > 24 ? 70 : undefined),
      yAxis: [
        { type: "value", name: "盈亏金额" },
        { type: "value", name: "收益率", axisLabel: { formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        {
          type: "bar", name: "区间盈亏", color: palette.up, barMaxWidth: 26,
          itemStyle: { opacity: 0.76 },
          data: trendData.map(point => ({
            value: point.区间盈亏, itemStyle: { color: point.区间盈亏 >= 0 ? palette.up : palette.down, borderRadius: point.区间盈亏 >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3] },
          })),
          label: { show: true, position: "top", fontSize: 10, color: labelFill, formatter: p => formatNumber(Number(p.value)) },
          labelLayout: { hideOverlap: true },
        },
        cumulative("累计盈亏", profitColorLine, 0),
        {
          type: "line", name: "收益率", yAxisIndex: 1, color: rateColor,
          data: trendData.map(point => point.收益率), showSymbol: trendData.length === 1,
          tooltip: { valueFormatter: value => formatNumber(Number(value)) + "%" },
        },
        cumulative("累计收益率", cumulativeRateColor, 1),
      ],
    };
  }, [trendData, trendExtremes, palette, labelFill, rateColor, profitColorLine, cumulativeRateColor]);

  const columns: ColumnsType<PeriodStats> = [
    { title: "周期", dataIndex: "periodLabel", key: "periodLabel", fixed: "left", width: 130 },
    {
      title: "区间",
      key: "range",
      width: 190,
      render: (_, r) => `${r.startDate} ~ ${r.endDate}`,
    },
    { title: "交易日", dataIndex: "tradingDays", key: "tradingDays", width: 80 },
    {
      title: "区间盈亏",
      dataIndex: "totalProfit",
      key: "totalProfit",
      width: 120,
      render: (v: number) => <span style={{ color: profitColor(v) }}>{formatNumber(v)}</span>,
    },
    {
      title: "收益率",
      dataIndex: "profitRate",
      key: "profitRate",
      width: 100,
      render: (v: number) => <span style={{ color: profitColor(v) }}>{formatPercent(v)}</span>,
    },
    {
      title: "日均盈亏",
      dataIndex: "avgDailyProfit",
      key: "avgDailyProfit",
      width: 110,
      render: (v: number) => <span style={{ color: profitColor(v) }}>{formatNumber(v)}</span>,
    },
    {
      title: "胜率",
      dataIndex: "winRate",
      key: "winRate",
      width: 140,
      render: (v: number, r) => (
        <Space size={4}>
          <span>{formatPercent(v)}</span>
          <Tag color="red">{r.positiveDays}</Tag>
          <Tag color="green">{r.negativeDays}</Tag>
        </Space>
      ),
    },
    {
      title: "最大单日盈利",
      dataIndex: "maxDailyProfit",
      key: "maxDailyProfit",
      width: 120,
      render: (v: number) => <span style={{ color: profitColor(v) }}>{formatNumber(v)}</span>,
    },
    {
      title: "最大单日亏损",
      dataIndex: "minDailyProfit",
      key: "minDailyProfit",
      width: 120,
      render: (v: number) => <span style={{ color: profitColor(v) }}>{formatNumber(v)}</span>,
    },
    {
      title: "最大回撤",
      dataIndex: "maxDrawdown",
      key: "maxDrawdown",
      width: 150,
      render: (v: number, r) => (
        <span>
          {formatPercent(v)}
          {r.maxDrawdownDate ? <span className="text-gray-400 ml-1">({r.maxDrawdownDate})</span> : null}
        </span>
      ),
    },
    {
      title: "年化波动率",
      dataIndex: "volatility",
      key: "volatility",
      width: 110,
      render: (v: number) => formatPercent(v),
    },
    {
      title: "期末资产",
      dataIndex: "endAssets",
      key: "endAssets",
      width: 130,
      render: (v: number) => formatNumber(v),
    },
  ];

  return (
    <>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <Space wrap size="middle" className="trade-filters">
          <span className="text-gray-500">汇总粒度</span>
          <Segmented<GroupByType>
            options={groupByOptions}
            value={groupBy}
            onChange={val => setGroupBy(val)}
          />
        </Space>

        <Space wrap size="middle" className="trade-filters">
          <span className="text-gray-500">汇总日期</span>
          <RangePicker
            classNames={{ popup: { root: "trade-calendar" } }}
            value={dateRange ?? undefined}
            // 可选范围夹在真实数据边界内，避免选到没有快照的空区间
            minDate={bounds?.min}
            maxDate={bounds?.max ?? dayjs()}
            format="YYYY-MM-DD"
            allowClear={false}
            onChange={pickerChange}
          />
          {bounds ? (
            <span className="text-xs text-gray-400">
              数据范围 {bounds.min.format("YYYY-MM-DD")} ~ {bounds.max.format("YYYY-MM-DD")}
            </span>
          ) : null}
          <Button type="primary" onClick={operations.refresh} loading={statsQuery.isFetching}>
            查询
          </Button>
          <Button onClick={() => operations.sync({})} loading={operations.syncing}>
            同步快照
          </Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        {overall ? (
          <>
            {/* 整体汇总指标 */}
            <Row gutter={[16, 16]} className="mb-4">
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic
                    title="累计盈亏"
                    value={formatNumber(overall.totalProfit)}
                    valueStyle={{ color: profitColor(overall.totalProfit) }}
                  />
                </Card>
              </Col>
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic
                    title="累计收益率"
                    value={formatPercent(overall.profitRate)}
                    valueStyle={{ color: profitColor(overall.profitRate) }}
                  />
                </Card>
              </Col>
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic title="胜率" value={toPercent(overall.winRate)} suffix="%" />
                  <div className="text-xs text-gray-400 mt-1">
                    {overall.positiveDays} 盈 / {overall.negativeDays} 亏 / {overall.flatDays} 平
                  </div>
                </Card>
              </Col>
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic title="最大回撤" value={toPercent(overall.maxDrawdown)} suffix="%" />
                  <div className="text-xs text-gray-400 mt-1">
                    {overall.maxDrawdownDate || "—"}
                  </div>
                </Card>
              </Col>
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic title="年化波动率" value={toPercent(overall.volatility)} suffix="%" />
                </Card>
              </Col>
              <Col xs={12} sm={8} lg={4}>
                <Card size="small">
                  <Statistic title="交易日数" value={overall.tradingDays} suffix="天" />
                  <div className="text-xs text-gray-400 mt-1">
                    日均 {formatNumber(overall.avgDailyProfit)}
                  </div>
                </Card>
              </Col>
            </Row>

            <div className="mb-4">
              <TradeChart name="分期盈亏与累计收益趋势" option={trendConfig} empty={!trendData.length}>
                {trendExtremes && <div className={styles.extremes}>
                  {(["累计盈亏", "累计收益率"] as const).map(field => {
                    const range = trendExtremes[field];
                    const unit = field === "累计收益率" ? "%" : "";
                    return (
                      <div key={field}>
                        <strong>{field}</strong>
                        <span>最高 {formatNumber(range.maxValue)}{unit}（{range.maxPeriod}）</span>
                        <span>最低 {formatNumber(range.minValue)}{unit}（{range.minPeriod}）</span>
                      </div>
                    );
                  })}
                </div>}
              </TradeChart>
            </div>

            {/* 分期明细 */}
            <Table<PeriodStats>
              rowKey="periodLabel"
              size="small"
              columns={columns}
              dataSource={tableData}
              scroll={{ x: 1400 }}
              pagination={{ pageSize: 20, showSizeChanger: true, showTotal: t => `共 ${t} 期` }}
            />
          </>
        ) : (
          !loading && (
            <Empty description="该区间暂无汇总数据，可点击「同步快照」生成日终数据" />
          )
        )}
      </Spin>
    </>
  );
}
