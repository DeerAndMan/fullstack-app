import dayjs from "dayjs";
import { theme } from "antd";

import { tradeListQuery } from "@/api/trade";
import { formatPercent } from "@/utils/number";
import { withTokenColors } from "../hotspots/panels";
import marketStyles from "../hotspots/hotspots.module.css";
import { Headlines } from "../hotspots/headlines";
import styles from "./home.module.css";

export const Home = () => {
  const { token } = theme.useToken();
  const { queryList } = tradeListQuery();
  const last = queryList.data?.data[queryList.data?.data.length - 1];

  return (
    <main className={marketStyles.page} style={withTokenColors(token)}>
      <p className={styles.summary}>
        <span>当日盈亏 <strong>{last?.dryk || "—"}</strong></span>
        <span>收益率 <strong>{last?.drhz ? formatPercent(last.drhz) : "—"}</strong></span>
        {last?.date && <time>{dayjs(last.date).format("YYYY-MM-DD HH:mm")}</time>}
      </p>
      <Headlines />
    </main>
  );
};

export default Home;
