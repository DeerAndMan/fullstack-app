import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Drawer, Empty, Spin, Statistic, Table, Segmented } from "antd";
import { z } from "zod";
import { RequestGet } from "@/api/request-schema";
import styles from "./token-usage.module.css";

const count = z.number().int().nonnegative();
export const usageSchema = z.object({ input: count, output: count, total: count });
export const summarySchema = usageSchema.extend({ calls: count, missing: count });
const daySchema = summarySchema.extend({ day: z.string() });
const historySchema = z.object({ total: summarySchema, today: daySchema, days: z.array(daySchema) });
const format = (value: number) => value.toLocaleString("zh-CN");

function UsageStat({ title, value }: { title: string; value: z.infer<typeof summarySchema> }) {
  return (
    <div>
      <Statistic
        title={title}
        value={value.calls > 0 && value.calls === value.missing ? "待确认" : format(value.total)}
      />
      <small>
        输入 {format(value.input)}　输出 {format(value.output)}　调用 {format(value.calls)} 次
      </small>
      {value.missing > 0 && <p>{value.missing} 次调用的用量未知</p>}
    </div>
  );
}

export default function TokenUsage() {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState("");
  const stats = useQuery({
    queryKey: ["global-token-usage", provider],
    enabled: open,
    refetchInterval: open ? 30000 : false,
    queryFn: async ({ signal }) =>
      (await RequestGet("/api/v1/token-usage", { schema: historySchema, params: { provider }, signal })).data,
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Token 用量</Button>
      <Drawer title="全局 Token 用量" width="min(760px, 100vw)" open={open} onClose={() => setOpen(false)}>
        <Segmented
          aria-label="用量来源"
          value={provider}
          onChange={v => setProvider(String(v))}
          options={[
            { label: "全部", value: "" },
            { label: "DeepSeek 直连", value: "deepseek" },
            { label: "对话网关", value: "gateway" },
          ]}
        />
        {stats.isError ? (
          <Alert
            type="error"
            message="无法读取 Token 用量"
            action={<Button onClick={() => void stats.refetch()}>重试</Button>}
          />
        ) : stats.isPending ? (
          <Spin />
        ) : (
          <>
            <div className={styles.summary}>
              <UsageStat title="历史累计 Token" value={stats.data.total} />
              <UsageStat title={`今日 Token · ${stats.data.today.day}`} value={stats.data.today} />
            </div>
            <p>按实际调用的北京时间统计，包含重试。历史合计只计入有用量记录的调用。</p>
            <h3>每日消耗</h3>
            <Table
              size="small"
              rowKey="day"
              dataSource={stats.data.days}
              pagination={{ pageSize: 15, hideOnSinglePage: true, showSizeChanger: false }}
              scroll={{ x: 520 }}
              locale={{ emptyText: <Empty description="暂无调用记录" /> }}
              columns={[
                { title: "调用日期", dataIndex: "day" },
                { title: "输入", dataIndex: "input", align: "right", render: format },
                { title: "输出", dataIndex: "output", align: "right", render: format },
                {
                  title: "合计 Token",
                  align: "right",
                  render: (_, r) => (r.calls === r.missing ? "待确认" : format(r.total)),
                },
                { title: "调用次数", dataIndex: "calls", align: "right", render: format },
                { title: "用量未知次数", dataIndex: "missing", align: "right", render: format },
              ]}
            />
          </>
        )}
      </Drawer>
    </>
  );
}
