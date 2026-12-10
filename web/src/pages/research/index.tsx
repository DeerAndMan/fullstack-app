import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Dropdown, Input, Modal, Select, Skeleton, theme } from "antd";
import { DeleteOutlined, FolderOutlined, MoreOutlined, PaperClipOutlined, StarFilled, StarOutlined } from "@ant-design/icons";
import { useAuthStore } from "@/stores/auth";
import { withTokenColors } from "../hotspots/panels";
import { updateTime } from "../hotspots/data";
import {
  changeConversation,
  listResearchRuns,
  listSkillCatalog,
  groupSkills,
  readResearchRun,
  startResearchRun,
  researchError,
} from "./research-data";
import type { ResearchRun } from "./research-data";
import AttachmentCards from "./attachment-cards";
import AttachmentPreview, { type PreviewFile } from "../reports/attachment-preview";
import Turn from "./turn";
import TokenUsage from "@/components/token-usage";
import styles from "./research.module.css";

const acceptedExtensions = [".doc", ".docx", ".pptx", ".xls", ".xlsx", ".csv", ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md"];

export default function ResearchPage() {
  const account = useAuthStore(s => s.user?.id);
  return <Chat key={account} account={account} />;
}

function Chat({ account }: { account?: number }) {
  const { token } = theme.useToken();
  const [params, setParams] = useSearchParams();
  const id = Number(params.get("run")) || 0;
  const [question, setQuestion] = useState(() => {
    const report = Number(params.get("report"));
    return params.get("library") && report > 0 ? `研报 #${report} 的重点展望和后续关注方向是什么？` : "";
  });
  const [selected, setSelected] = useState<string[]>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [draftFiles, setDraftFiles] = useState<{ run: number; files: File[] }>();
  const files = draftFiles?.run === id ? draftFiles.files : [];
  const [preview, setPreview] = useState<{ run: number; file: PreviewFile }>();
  const previewFile = preview?.run === id ? preview.file : undefined;
  const openPreview = (file: PreviewFile) => setPreview({ run: id, file });
  const [fileError, setFileError] = useState("");
  function addFiles(picked: File[]) {
    const next = [...files, ...picked];
    let error = "";
    if (next.length > 4 || next.reduce((sum, f) => sum + f.size, 0) > 12 * 1024 * 1024)
      error = "每轮最多 4 个附件，合计最多 12 MB。";
    else if (picked.some(f => !f.size || !acceptedExtensions.includes(f.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "")))
      error = "请选择非空的 Word、PPTX、Excel、CSV、PDF、图片、TXT 或 Markdown（.md）文件。";
    setFileError(error);
    if (!error) setDraftFiles({ run: id, files: next });
  }
  const [historyTab, setHistoryTab] = useState<"recent" | "starred" | "archived">("recent");
  const [deleteTarget, setDeleteTarget] = useState<ResearchRun>();
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<{ id: number; skillIds: string[] }>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const key = ["topic-research", account, "runs"];
  const runs = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => listResearchRuns(pageParam),
    initialPageParam: 0,
    getNextPageParam: last => (last.length === 20 ? last.at(-1)?.id : undefined),
    refetchInterval: q => (q.state.data?.pages.some(p => p.some(r => r.status === "running")) ? 10000 : false),
  });
  const skills = useQuery({ queryKey: ["topic-research", account, "skill-catalog"], queryFn: listSkillCatalog });
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = runs;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
  const records = runs.data?.pages.flat() ?? [];
  const direct = useQuery({
    queryKey: ["topic-research", account, "run", id],
    queryFn: () => readResearchRun(id),
    enabled: !!id,
  });
  const resumeLibrary = direct.data?.skills?.some(skill => skill.reportLibrary);
  const fromLibrary = Boolean(params.get("library")) || resumeLibrary;
  const defaults = skills.data?.skills.filter(skill => fromLibrary ? skill.reportLibrary : skill.defaultSelected);
  const selectedSkills = (editing?.skillIds ?? selected ?? defaults?.map(skill => skill.id) ?? [])
    .filter(id => !skills.data || skills.data.skills.some(skill => skill.id === id));
  const librarySelected = skills.data?.skills.some(skill => skill.reportLibrary && selectedSkills.includes(skill.id));
  const all = records.slice();
  if (id && direct.data && !all.some(r => r.id === id)) all.push(direct.data);
  const byId = new Map(all.map(r => [r.id, r]));
  const rootById = new Map<number, number>();
  const groups = new Map<number, ResearchRun[]>();
  for (const row of all.sort((a, b) => a.id - b.id)) {
    const root = rootById.get(row.referenceId ?? 0) ?? row.referenceId ?? row.id;
    rootById.set(row.id, root);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(row);
  }
  const path: ResearchRun[] = [];
  for (
    let row = byId.get(id);
    row;
    row = row.referenceId && row.referenceId < row.id ? byId.get(row.referenceId) : undefined
  )
    path.unshift(row);
  const current = byId.get(id);
  const busy = records.some(r => r.status === "running") || current?.status === "running";
  function choose(next: number) {
    setPreview(undefined);
    setDraftFiles(undefined);
    setFileError("");
    setSelected(undefined);
    setParams(next ? { run: String(next) } : {});
    setQuestion("");
    setEditing(undefined);
    setHistoryOpen(false);
  }
  const send = useMutation({
    mutationFn: startResearchRun,
    onSuccess: row => {
      if (row.attachments?.length) void client.invalidateQueries({queryKey: ["report-attachments", account]});
      client.setQueryData(["topic-research", account, "run", row.id], row);
      void client.invalidateQueries({ queryKey: key });
      choose(row.id);
      setSelected(selectedSkills);
    },
  });
  const manage = useMutation({
    mutationFn: changeConversation,
    onSuccess: async (_, change) => {
      if (change.action === "delete") {
        setDeleteTarget(undefined);
        if (rootById.get(id) === change.id) choose(0);
        for (const turn of groups.get(change.id) ?? []) {
          client.removeQueries({ queryKey: ["topic-research", account, "run", turn.id], exact: true });
        }
        client.removeQueries({queryKey: ["report-attachment", account]});
        void client.invalidateQueries({queryKey: ["report-attachments", account]});
      }
      await client.invalidateQueries({queryKey: key});
    },
  });
  function submit() {
    if ((question.trim() || files.length) && !skills.isPending && !send.isPending && !busy && (!id || current))
      send.mutate({ files, question: question.trim(), skillIds: selectedSkills, referenceId: editing?.id ?? (id || undefined) });
  }
  useEffect(() => {
    if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [id, path.length]);
  const grouped = [...groups.entries()]
    .sort((a, b) => b[1].at(-1)!.id - a[1].at(-1)!.id)
    .filter(([root]) => {
      const first = byId.get(root);
      if (!first) return false;
      if (historyTab === "archived") return first.archived;
      return !first.archived && (historyTab !== "starred" || first.starred);
    })
    .filter(([, turns]) => turns.some(t => t.question.toLowerCase().includes(filter.trim().toLowerCase())));
  return (
    <main className={styles.page} style={withTokenColors(token)}>
      <Modal
        open={!!previewFile}
        title={<span className={styles.previewTitle}>附件预览 · {previewFile?.name}</span>}
        centered
        width="min(1120px, calc(100vw - 24px))"
        footer={null}
        onCancel={() => setPreview(undefined)}
      >
        {previewFile && <div className={styles.previewBody}><AttachmentPreview file={previewFile} /></div>}
      </Modal>
      <Modal open={!!deleteTarget} title="删除这段对话？" okText="删除对话" cancelText="取消"
        okButtonProps={{danger: true}} confirmLoading={manage.isPending}
        onCancel={() => { if (!manage.isPending) setDeleteTarget(undefined); }}
        onOk={() => { if (deleteTarget) manage.mutate({id: deleteTarget.id, action: "delete"}); }}>
        <p>「{deleteTarget?.question}」及其全部追问将从历史记录中删除，关联的附件也将从附件库移除。</p>
        {manage.isError && <Alert type="error" message={researchError(manage.error, "删除失败，请重试")} />}
      </Modal>
      <header className={styles.pageHeader}>
        <h1>AI查询</h1>
        <TokenUsage/>
        <Link to="/research/skills" state={{ run: id }}>
          管理 Skill →
        </Link>
      </header>
      <div className={styles.workspace}>
        <aside className={styles.sidebar}>
          <header>
            <h2>历史对话</h2>
            <Button
              disabled={send.isPending}
              onClick={() => {
                choose(0);
                setHistoryTab("recent");
                setSelected(undefined);
              }}
            >
              ＋ 新对话
            </Button>
            <button aria-expanded={historyOpen} className={styles.mobileToggle} onClick={() => setHistoryOpen(!historyOpen)}>
              {historyOpen ? "收起" : "展开"}
            </button>
          </header>
          <div className={historyOpen ? styles.historyOpen : styles.historyBody}>
            <Input
              allowClear
              aria-label="搜索历史对话"
              placeholder="搜索问题或追问"
              value={filter}
              onChange={e => setFilter(e.target.value)}
            />
            <div className={styles.historyTabs} role="group" aria-label="历史对话筛选">
              {([["recent","最近"], ["starred","重点"], ["archived","已归档"]] as const).map(([value, label]) =>
                <button type="button" key={value} aria-pressed={historyTab === value}
                  onClick={() => setHistoryTab(value)}>{label}</button>)}
            </div>
            {manage.isError && !deleteTarget && <Alert type="error" message={researchError(manage.error, "对话操作失败，请重试")} />}
            {runs.isPending && <Skeleton active />}
            {runs.isError && (
              <Button onClick={() => void (isFetchNextPageError ? fetchNextPage() : runs.refetch())}>
                重新加载历史
              </Button>
            )}
            {!runs.isPending && !grouped.length && <p>{filter ? "没有匹配的对话" : historyTab === "archived" ? "暂无归档对话" : historyTab === "starred" ? "暂无重点对话" : "暂无历史对话"}</p>}
            {grouped.map(([root, turns]) => {
              const last = turns.at(-1)!;
              const first = turns[0];
              return (
                <div key={root} className={rootById.get(id) === root ? styles.activeSession : styles.session}>
                  <div className={styles.sessionTop}>
                  <button disabled={send.isPending} onClick={() => choose(last.id)}>
                    <strong>{first.starred && <StarFilled aria-label="重点对话" className={styles.star} />} {first.question}</strong>
                    <span>
                      {turns.length} 轮 · {updateTime(last.created_at)}
                      {last.status === "running" ? " · 研究中" : ""}
                    </span>
                  </button>
                  <Dropdown trigger={["click"]} menu={{items: [
                    { key: "star", icon: <StarOutlined />, label: first.starred ? "取消重点" : "标为重点",
                      onClick: () => manage.mutate({id: root, action: first.starred ? "unstar" : "star"}) },
                    { key: "archive", icon: <FolderOutlined />, label: first.archived ? "移回最近对话" : "归档对话",
                      onClick: () => manage.mutate({id: root, action: first.archived ? "restore" : "archive"}) },
                    { key: "delete", icon: <DeleteOutlined />, label: "删除对话", danger: true,
                      disabled: turns.some(turn => turn.status === "running"),
                      onClick: () => { manage.reset(); setDeleteTarget(first); } },
                  ]}}>
                    <button type="button" className={styles.sessionMenu} disabled={manage.isPending || send.isPending}
                      aria-label={`管理对话：${first.question}`}><MoreOutlined /></button>
                  </Dropdown>
                  </div>
                  {turns.length > 1 && (
                    <details>
                      <summary>查看各轮问题</summary>
                      {turns.map((row, i) => (
                        <button
                          disabled={send.isPending}
                          key={row.id}
                          aria-current={id === row.id}
                          onClick={() => choose(row.id)}
                        >
                          {i + 1}. {row.question}
                        </button>
                      ))}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
        <section className={styles.chat}>
          <div className={styles.timeline} ref={timeline}>
            {!id && (
              <div className={styles.welcome}>
                <h2>{librarySelected ? "想查哪份研报？" : "想研究哪个题材？"}</h2>
                <p>{librarySelected ? "可以按机构、年份或主题提问，也可以比较多份报告的展望。" : "从一个题材、公司或供应链环节开始，收到回答后可继续追问。"}</p>
              </div>
            )}
            {!!id &&
              !current &&
              (direct.isError ? (
                <Alert
                  type="error"
                  message="无法读取这段对话"
                  action={<Button onClick={() => void direct.refetch()}>重试</Button>}
                />
              ) : (
                <Skeleton active />
              ))}
            {path.map(row => (
              <Turn
                key={row.id}
                row={row}
                account={account}
                preview={openPreview}
                expanded={row.id === id}
                edit={run => {
                  setQuestion(run.question);
                  setDraftFiles(undefined);
                  setFileError("");
                  setEditing({ id: run.id, skillIds: (run.skills ?? []).map(skill => skill.id) });
                  document.getElementById("research-message")?.focus();
                }}
              />
            ))}
          </div>
          <form
            className={styles.composer}
            onSubmit={e => {
              e.preventDefault();
              submit();
            }}
          >
            {editing && (
              <div>
                从所选问题重新提问{" "}
                <button
                  type="button"
                  onClick={() => {
                    setEditing(undefined);
                    setQuestion("");
                  }}
                >
                  取消
                </button>
              </div>
            )}
            <textarea
              id="research-message"
              className={styles.questionEditor}
              aria-label="对话问题"
              aria-describedby="research-editor-hint"
              placeholder={id ? "继续追问这段对话…" : librarySelected ? "输入想查的机构或研报问题…" : "输入想研究的题材…"}
              rows={3}
              maxLength={120}
              value={question}
              onChange={e => setQuestion(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <input hidden ref={fileInput} type="file" multiple accept={acceptedExtensions.join(",")}
              onChange={e => {
                addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            {files.length > 0 && <AttachmentCards label="待发送附件" files={files} preview={openPreview}
              remove={send.isPending ? undefined : index => {
                setDraftFiles({ run: id, files: files.filter((_, i) => i !== index) });
                setFileError("");
              }} />}
            {fileError && <Alert type="warning" message={fileError} />}
            <div className={styles.editorMeta}>
              <Button icon={<PaperClipOutlined />} disabled={send.isPending} onClick={() => fileInput.current?.click()}
                title="Word、PPTX、Excel、CSV、PDF、图片、TXT、Markdown（.md） · 每轮最多 4 个，合计 12 MB">添加附件</Button>
              <span id="research-editor-hint" className={styles.editorHint}>拖动右下角调整大小 · Ctrl / ⌘ + Enter 发送</span>
              <span>{question.length} / 120</span>
            </div>
            <div className={styles.composeActions}>
              <Select
                mode="multiple"
                aria-label="本轮 Skill"
                placeholder="选择本轮 Skill（可选）"
                maxCount={8}
                maxTagCount="responsive"
                value={selectedSkills}
                optionFilterProp="label"
                onChange={skillIds => editing ? setEditing({ ...editing, skillIds }) : setSelected(skillIds)}
                options={groupSkills(skills.data).filter(group => group.skills.length).map(group => ({
                  label: group.name, options: group.skills.map(skill => ({ label: skill.name, value: skill.id })),
                }))}
              />
              <Button
                type="primary"
                htmlType="submit"
                loading={send.isPending}
                disabled={(!question.trim() && !files.length) || skills.isPending || busy || (!!id && !current)}
              >
                {busy ? "研究中" : "发送"}
              </Button>
            </div>
            {skills.isError && (
              <Alert
                type="warning"
                message="Skill 暂时无法加载"
                action={<Button onClick={() => void skills.refetch()}>重试</Button>}
              />
            )}
            {send.isError && <Alert type="error" message={researchError(send.error, "发送失败，请重试")} />}
          </form>
        </section>
      </div>
    </main>
  );
}
