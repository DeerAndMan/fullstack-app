import { theme } from "antd";

// 浅色主题
export const lightTheme = {
  token: {
    colorPrimary: "#405f93",
    borderRadius: 8,
    colorBgBase: "#f5f6f8",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorBgLayout: "#f5f6f8",
  },
  algorithm: theme.defaultAlgorithm,
};

// 暗色主题配置 - 暗黑系
export const darkTheme = {
  token: {
    colorPrimary: "#96b5e8",
    borderRadius: 8,
    colorBgBase: "#171a20",
    colorBgContainer: "#20242c",
    colorBgElevated: "#292e38",
    colorBgLayout: "#171a20",
    colorText: "#e5e8ee",
    colorBgMask: "rgba(0, 0, 0, 0.75)",
  },
  algorithm: theme.darkAlgorithm,
};
