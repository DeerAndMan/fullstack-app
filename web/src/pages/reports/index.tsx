import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Empty, Input, Select, Skeleton, Tabs, Tag } from "antd";
import { useAuthStore } from "@/stores/auth";
import { researchError } from "../research/research-data";
import { categoryOf, listReports, reportPDF, retryReport, type BankReport } from "./data";
import { EditReport, ImportReports } from "./forms";
import styles from "./reports.module.css";

const statuses = { pending: "待提炼", processing: "提炼中", ready: "已提炼", failed: "提炼失败" };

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
      <Alert type="error" message={error} action={<Button onClick={() => setAttempt(attempt + 1)}>重试</Button>} />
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

function Detail({
  row,
  page,
  edit,
  refresh,
}: {
  row: BankReport;
  page: number;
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
      <h2>{row.title}</h2>
      <div className={styles.actions}>
        <Button size="small" onClick={edit}>
          编辑索引
        </Button>
        {row.status === "ready" && <Link to={`/research?library=1&report=${row.id}`}>在 AI查询中提问 →</Link>}
      </div>
      <Tabs
        defaultActiveKey={page > 0 ? "pdf" : "analysis"}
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

export default function ReportsPage() {
  const account = useAuthStore(s => s.user?.id);
  return <Library key={account} account={account} />;
}

function Library({ account }: { account?: number }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<"import" | "edit">();
  const client = useQueryClient();
  const key = ["bank-reports", account];
  const catalog = useQuery({
    queryKey: key,
    queryFn: listReports,
    refetchInterval: q =>
      q.state.data?.reports.some(r => r.status === "pending" || r.status === "processing" || (q.state.data?.backupConfigured && r.storage === "s4" && !r.backedUp)) ? 4000 : false,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: key });
  };
  const reports = catalog.data?.reports ?? [];
  const categories = [...new Set(reports.map(categoryOf))].sort();
  const term = search.trim().toLowerCase();
  const filtered = reports.filter(
    r =>
      (!filter || filter === categoryOf(r)) &&
      [r.title, r.institution, r.published, categoryOf(r), r.summary, r.outlook, r.watch].some(s =>
        s.toLowerCase().includes(term)
      )
  );
  const requested = Number(params.get("id"));
  const current = requested ? filtered.find(r => r.id === requested) : filtered[0];
  function clearSelection() {
    setParams({}, { replace: true });
  }
  const page = Math.max(0, Number(params.get("page")) || 0);
  return (
    <main className={styles.library}>
      <header className={styles.header}>
        <div>
          <h1>研报</h1>
          <p>外资投行研究报告与展望</p>
        </div>
        <div className={styles.actions}>
          <Link to="/research?library=1">查询知识库 →</Link>
          <Button type="primary" disabled={!catalog.data?.driveConfigured} onClick={() => setForm("import")}>
            导入研报
          </Button>
        </div>
      </header>
      {catalog.data && !catalog.data.driveConfigured && (
        <Alert
          type="info"
          showIcon
          message="等待配置缤纷云 S4"
          description="在后端配置 S4 桶名和访问密钥后即可导入 PDF。"
        />
      )}
      {catalog.data?.driveConfigured && !catalog.data.backupConfigured && (
        <Alert type="info" showIcon message="R2 备份尚未配置" description="研报可先存入 S4，配置备份桶后会自动补传。" />
      )}
      {catalog.isError && (
        <Alert
          type="error"
          message={researchError(catalog.error, "无法读取研报索引")}
          action={<Button onClick={refresh}>重新加载</Button>}
        />
      )}
      {catalog.isPending ? (
        <Skeleton active />
      ) : (
        <div className={styles.workspace}>
          <aside className={styles.index}>
            <h2>
              研报索引 <small>{reports.length}</small>
            </h2>
            <Input
              aria-label="搜索研报"
              placeholder="搜索标题、机构或观点"
              allowClear
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                clearSelection();
              }}
            />
            <Select
              aria-label="分类筛选"
              value={filter}
              onChange={v => {
                setFilter(v);
                clearSelection();
              }}
              options={[{ value: "", label: "全部分类" }, ...categories.map(value => ({ value, label: value }))]}
            />
            <div className={styles.list}>
              {filtered.map(row => (
                <button
                  type="button"
                  aria-current={current?.id === row.id}
                  key={row.id}
                  onClick={() => setParams({ id: String(row.id) })}
                >
                  <strong>{row.title}</strong>
                  <span>
                    {categoryOf(row)} · {row.published || statuses[row.status]}
                  </span>
                </button>
              ))}
            </div>
            {!filtered.length && <p>{reports.length ? "没有匹配的研报" : "尚未导入研报"}</p>}
          </aside>
          {current ? (
            <Detail
              key={current.id + ":" + page}
              row={current}
              page={page}
              edit={() => setForm("edit")}
              refresh={refresh}
            />
          ) : (
            <div className={styles.blank}>
              <Empty
                description={
                  requested
                    ? "当前索引中没有这份研报"
                    : reports.length
                      ? "请选择研报"
                      : "导入第一份 PDF，即可查看原文和 AI 提炼"
                }
              />
            </div>
          )}
        </div>
      )}
      {form === "import" && (
        <ImportReports
          categories={categories}
          close={() => setForm(undefined)}
          saved={id => {
            refresh();
            setSearch("");
            setFilter("");
            setParams({ id: String(id) });
          }}
        />
      )}
      {form === "edit" && current && (
        <EditReport
          report={current}
          categories={categories}
          close={() => setForm(undefined)}
          saved={() => {
            refresh();
            setSearch("");
            setFilter("");
          }}
        />
      )}
    </main>
  );
}
