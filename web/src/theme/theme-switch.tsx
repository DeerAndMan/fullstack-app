import { Switch } from "antd";
import { useTheme } from "./antd-context";

export default function ThemeSwitch() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div>
      <Switch
        aria-label="深色模式"
        checked={theme === "dark"}
        onChange={toggleTheme}
        checkedChildren="🌙"
        unCheckedChildren="☀️"
      />
    </div>
  );
}
