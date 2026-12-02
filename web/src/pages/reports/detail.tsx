import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Skeleton, Tabs, Tag } from "antd";
import { useMutation } from "@tanstack/react-query";
import { researchError } from "../research/research-data";
import { categoryOf, reportPDF, retryReport, type BankReport } from "./data";
import styles from "./reports.module.css";

export const statuses = { pending: "待提炼", processing: "提炼中", ready: "已提炼", failed: "提炼失败" };
function Preview({ id, page }: { id: number; page: number }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let blobURL = "";
    setError("");
    setUrl("");
    reportPDF(id, abort.signal)
      .then(blob => {
        if (!abort.signal.aborted) {
          blobURL = URL.createObjectURL(blob);
          setUrl(blobURL);
        }
      })
      .catch(e => {
        if (!abort.signal.aborted) setError(researchError(e, "网盘原文读取失败"));
      });
    return () => {
      abort.abort();
      if (blobURL) URL.revokeObjectURL(blobURL);
    };
  }, [id, attempt]);
  if (error)
    return (
      <Alert
        type="error"
        message={error}
        action={<Button onClick={() => setAttempt(attempt + 1)}>重试</Button>}
      />
    );
  if (!url) return <Skeleton active />;
  return (
    <>
      <a href={url + "#page=" + page} target="_blank" rel="noreferrer">
        单独打开 PDF ↗
      </a>
      <iframe className={styles.preview} title="研报 PDF 原文" src={url + "#page=" + page} />
    </>
  );
}

export function Detail({
  row,
  page,
  tab,
  onTab,
  edit,
  refresh,
}: {
  row: BankReport;
  page: number;
  tab: string;
  onTab: (key: string) => void;
  edit: () => void;
  refresh: () => void;
}) {
  const retry = useMutation({ mutationFn: () => retryReport(row.id), onSuccess: refresh });
  return (
    <section className={styles.detail}>
      <div className={styles.meta}>
        <Tag>{categoryOf(row)}</Tag>
        {row.storage === "s4" && <span>{row.backedUp ? "R2 已备份" : "R2 待备份"}</span>}
        <span>{row.institution || "机构待补充"}</span>
        {row.published && <time>{row.published}</time>}
        {row.pages > 0 && <span>{row.pages} 页</span>}
      </div>

      <div className={styles.actions}>
        <Button size="small" onClick={edit}>
          编辑索引
        </Button>
        {row.status === "ready" && <Link to={`/research?library=1&report=${row.id}`}>在 AI查询中提问 →</Link>}
      </div>
      <Tabs
        activeKey={tab}
        onChange={onTab}
        items={[
          {
            key: "analysis",
            label: "AI 提炼",
            children:
              row.status === "ready" ? (
                <>
                  {(
                    [
                      ["核心观点", row.summary],
                      ["重点展望", row.outlook],
                      ["后续关注", row.watch],
                    ] as const
                  ).map(([title, body]) => (
                    <section className={styles.section} key={title}>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </section>
                  ))}
                </>
              ) : (
                <Alert
                  type={row.status === "failed" ? "warning" : "info"}
                  message={statuses[row.status]}
                  description={row.error || "完成后会自动更新，可以先查看原文。"}
                  action={
                    row.status === "failed" && (
                      <Button onClick={() => retry.mutate()} loading={retry.isPending}>
                        重新提炼
                      </Button>
                    )
                  }
                />
              ),
          },
          { key: "pdf", label: "网盘原文", children: <Preview id={row.id} page={page || 1} /> },
        ]}
      />
      {retry.isError && <Alert type="error" message={researchError(retry.error, "重试失败")} />}
    </section>
  );
}
