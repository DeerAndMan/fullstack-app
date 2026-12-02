export const seriesColors = {
  light: ["#3868a7", "#ae652a", "#785aa3", "#297e85", "#a85570", "#667841"],
  dark: ["#8bb8f2", "#edac73", "#c2a2ed", "#7fc8ce", "#e89bb4", "#abc38a"],
};

export function tradeChartTheme(mode: keyof typeof seriesColors) {
  const dark = mode === "dark";
  const text = dark ? "#e3e9f2" : "#29374b";
  const muted = dark ? "#b2bdcd" : "#56677e";
  const rule = dark ? "#3b4553" : "#e0e6ee";
  const surface = dark ? "#252c36" : "#ffffff";
  const [blue] = seriesColors[mode];
  const axis = {
    axisTick: { show: false },
    axisLabel: { color: muted, fontSize: 11, margin: 10, hideOverlap: true },
    nameTextStyle: { color: muted, fontSize: 11 },
  };
  return {
    darkMode: dark,
    backgroundColor: "transparent",
    color: seriesColors[mode],
    textStyle: { color: text, fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif' },
    categoryAxis: { ...axis, axisLine: { onZero: false, lineStyle: { color: rule } } },
    valueAxis: {
      ...axis, axisLine: { show: false }, splitNumber: 4,
      splitLine: { lineStyle: { color: rule, type: "dashed" } },
    },
    legend: {
      textStyle: { color: text, fontSize: 12 }, inactiveColor: muted,
      pageTextStyle: { color: muted }, pageIconColor: blue,
    },
    axisPointer: { lineStyle: { color: muted, width: 1, type: "dashed" } },
    tooltip: {
      backgroundColor: surface, borderColor: rule, borderWidth: 1, padding: [8, 12],
      textStyle: { color: text, fontSize: 12 },
      extraCssText: "border-radius:8px;box-shadow:0 4px 16px #15213620;font-variant-numeric:tabular-nums",
    },
    dataZoom: {
      borderColor: rule, backgroundColor: dark ? "#202630" : "#f6f8fb",
      fillerColor: dark ? "#8bb8f220" : "#3868a715",
      handleStyle: { color: surface, borderColor: blue },
      dataBackground: { lineStyle: { color: muted }, areaStyle: { color: rule } },
      selectedDataBackground: { lineStyle: { color: blue }, areaStyle: { color: blue, opacity: 0.18 } },
    },
  };
}
