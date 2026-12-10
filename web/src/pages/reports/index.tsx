import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Input, Modal, Popover, Select, Skeleton, Tree } from "antd";
import type { DataNode } from "antd/es/tree";
import {
  FilePdfOutlined,
  ReadOutlined,
  RightOutlined,
  DownOutlined,
  InfoCircleOutlined,
  FolderFilled,
  FolderOpenOutlined,
  FolderOutlined,
  FolderAddOutlined,
  SearchOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useAuthStore } from "@/stores/auth";
import { researchError } from "../research/research-data";
import { categoryOf, createFolder, listReports, type ReportFolder } from "./data";
import { EditReport, ImportReports } from "./forms";
import { statuses } from "./detail";
import { PaperClipOutlined } from "@ant-design/icons";
import { ReportDrawer } from "./report-drawer";
import styles from "./reports.module.css";

const root: ReportFolder = { id: 0, parentId: 0, name: "研报库", path: "" };
function directoryTree(folders: ReportFolder[]) {
  const nodes = new Map<number, DataNode>();
  for (const folder of [root, ...folders])
    nodes.set(folder.id, {
      key: folder.id,
      title: folder.name,
      icon: <FolderOutlined />,
      children: [],
    });
  for (const folder of folders) nodes.get(folder.parentId)?.children?.push(nodes.get(folder.id)!);
  return [nodes.get(0)!];
}
function directoryOf(path: string) {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export default function ReportsPage() {
  const account = useAuthStore(s => s.user?.id);
  return <Library key={account} account={account} />;
}

function Library({ account }: { account?: number }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [form, setForm] = useState<"import" | "edit" | "folder">();
  const [name, setName] = useState("");
  const [tip, setTip] = useState<number>();
  const [expanded, setExpanded] = useState<React.Key[]>([0]);
  const client = useQueryClient();
  const key = ["bank-reports", account];
  const catalog = useQuery({
    queryKey: key,
    queryFn: listReports,
    refetchInterval: q =>
      q.state.data?.reports.some(
        r =>
          r.status === "pending" ||
          r.status === "processing" ||
          (q.state.data?.backupConfigured && r.storage === "s4" && !r.backedUp)
      )
        ? 4000
        : false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const reports = catalog.data?.reports ?? [];
  const folders = catalog.data?.folders ?? [];
  const requested = Number(params.get("id"));
  const current = reports.find(r => r.id === requested);
  const folder =
    (params.has("folder")
      ? folders.find(f => f.id === Number(params.get("folder")))
      : folders.find(f => f.path === directoryOf(current?.filePath ?? ""))) ?? root;
  const crumbs = [
    root,
    ...folders
      .filter(f => folder.path === f.path || folder.path.startsWith(f.path + "/"))
      .sort((a, b) => a.path.length - b.path.length),
  ];
  const categories = [...new Set(reports.map(categoryOf))].sort();
  const term = search.trim().toLowerCase();
  const children = folders.filter(
    f => f.parentId === folder.id && !filter && (!term || f.name.toLowerCase().includes(term))
  );
  const rows = reports.filter(r => {
    const dir = directoryOf(r.filePath);
    if (dir !== folder.path && !(term && (!folder.path || dir.startsWith(folder.path + "/")))) return false;
    return (
      (!filter || categoryOf(r) === filter) &&
      (!term ||
        [r.filePath, r.title, r.institution, r.summary, r.outlook, r.watch, categoryOf(r), r.published].some(
          s => s.toLowerCase().includes(term)
        ))
    );
  });
  const setFolder = (item: ReportFolder) => {
    setParams(item.id ? { folder: String(item.id) } : {});
    setSearch("");
    setFilter("");
    setDirectoryOpen(false);
    setTip(undefined);
    setExpanded(prev => [
      ...new Set([
        ...prev,
        0,
        item.id,
        ...folders.filter(f => item.path.startsWith(f.path + "/")).map(f => f.id),
      ]),
    ]);
  };
  const create = useMutation({
    mutationFn: () => createFolder(folder.id, name.trim()),
    onSuccess: async () => {
      await refresh();
      setExpanded(prev => [...new Set([...prev, folder.id])]);
      setForm(undefined);
    },
  });
  const open = (id: number, tab: string) => {
    setTip(undefined);
    setParams({ folder: String(folder.id), id: String(id), tab });
  };
  const closeDrawer = () => setParams(folder.id ? { folder: String(folder.id) } : {}, { replace: true });
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const tab = params.get("tab") === "analysis" ? "analysis" : "pdf";
  return (
    <main className={styles.library}>
      <header className={styles.header}>
        <div className={styles.intro}>
          <h1>研报资料库</h1>
          <p>外资投行研究报告与展望</p>
          <div className={styles.headerActions}>
            <Button
              icon={<UploadOutlined />}
              className={styles.importButton}
              disabled={!catalog.data?.driveConfigured}
              onClick={() => setForm("import")}
            >
              导入研报
            </Button>
            <Link to="/reports/attachments"><PaperClipOutlined /> 对话附件 <RightOutlined /></Link>
            <Link to="/research?library=1">
              <ReadOutlined /> 查询知识库 <RightOutlined />
            </Link>
          </div>
        </div>
        <div className={styles.archiveArt} aria-hidden="true">
          <div className={styles.backSheet} />
          <div className={styles.middleSheet} />
          <div className={styles.frontSheet}>
            <i />
            <b />
            <span />
          </div>
          <div className={styles.cover} />
        </div>
      </header>
      {catalog.data && !catalog.data.driveConfigured && (
        <Alert showIcon type="info" message="配置缤纷云 S4 后即可导入 PDF。" />
      )}
      {catalog.data?.driveConfigured && !catalog.data.backupConfigured && (
        <Alert showIcon type="info" message="R2 备份尚未配置，配置后会自动补传。" />
      )}
      {catalog.isError && (
        <Alert
          type="error"
          message={researchError(catalog.error, "无法读取研报库")}
          action={<Button onClick={() => void refresh()}>重试</Button>}
        />
      )}
      {requested > 0 && catalog.isSuccess && !current && (
        <Alert type="warning" message="找不到这份研报" closable onClose={closeDrawer} />
      )}
      {catalog.isPending ? (
        <Skeleton active />
      ) : (
        <div className={styles.workspace}>
          <aside className={styles.index}>
            <div className={styles.sideHeading}>
              <h2>文件目录</h2>
              <button
                className={styles.mobileDirectory}
                aria-expanded={directoryOpen}
                aria-controls="report-directories"
                onClick={() => setDirectoryOpen(!directoryOpen)}
              >
                <FolderOpenOutlined /> 文件目录 <DownOutlined />
              </button>
              <Button
                type="text"
                size="small"
                icon={<FolderAddOutlined />}
                aria-label="新建文件夹"
                title="新建文件夹"
                disabled={!catalog.isSuccess}
                onClick={() => {
                  setName("");
                  create.reset();
                  setForm("folder");
                }}
              >
                新建
              </Button>
            </div>
            <div id="report-directories" className={directoryOpen ? styles.treeOpen : styles.tree}>
              <Tree
                showIcon
                blockNode
                treeData={directoryTree(folders)}
                expandedKeys={expanded}
                onExpand={setExpanded}
                selectedKeys={[folder.id]}
                onSelect={(_, info) => setFolder(folders.find(f => f.id === info.node.key) ?? root)}
              />
            </div>
            <div className={styles.totals}>
              <ReadOutlined /> {reports.length} 份研报 <span>·</span> {folders.length} 个文件夹
            </div>
          </aside>
          <section className={styles.files} aria-label="研报文件列表">
            <div className={styles.fileHeader}>
              <nav className={styles.crumbs} aria-label="文件夹路径">
                {crumbs.map((f, i) => (
                  <span key={f.id}>
                    {i > 0 && <RightOutlined aria-hidden="true" />}
                    <button
                      onClick={() => setFolder(f)}
                      aria-current={folder.id === f.id ? "page" : undefined}
                    >
                      {f.name}
                    </button>
                  </span>
                ))}
              </nav>
              <div className={styles.toolbar}>
                <Input
                  aria-label="搜索研报"
                  prefix={<SearchOutlined />}
                  placeholder="搜索研报"
                  title="搜索当前目录及子目录中的研报"
                  allowClear
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
                <Select
                  aria-label="分类筛选"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "", label: "全部分类" },
                    ...categories.map(value => ({ value, label: value })),
                  ]}
                />
              </div>
            </div>
            {children.length + rows.length > 0 && (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>文件名称</th>
                      <th>分类</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {children.map(f => (
                      <tr key={"folder" + f.id}>
                        <td>
                          <button className={styles.fileName} onClick={() => setFolder(f)}>
                            <FolderFilled className={styles.folderIcon} />
                            {f.name}
                          </button>
                        </td>
                        <td>
                          <span className={styles.typeLabel}>文件夹</span>
                        </td>
                        <td />
                      </tr>
                    ))}
                    {rows.map(r => (
                      <tr key={r.id}>
                        <td>
                          <button
                            className={styles.fileName}
                            title={r.filePath || r.title}
                            onClick={() => open(r.id, "pdf")}
                          >
                            <FilePdfOutlined className={styles.pdfIcon} />
                            <span className={styles.nameText}>
                              {r.filePath.split("/").pop() || r.title + ".pdf"}
                              {(r.institution || r.published) && (
                                <small>{[r.institution, r.published].filter(Boolean).join(" · ")}</small>
                              )}
                            </span>
                          </button>
                          {term && directoryOf(r.filePath) !== folder.path && (
                            <small>{directoryOf(r.filePath)}</small>
                          )}
                        </td>
                        <td>
                          <span className={styles.category}>{categoryOf(r)}</span>
                        </td>
                        <td>
                          <div className={styles.rowActions}>
                            <Button type="link" size="small" onClick={() => open(r.id, "pdf")}>
                              查看原文
                            </Button>
                            <Popover
                              trigger="click"
                              placement="topRight"
                              open={tip === r.id}
                              onOpenChange={visible => setTip(visible ? r.id : undefined)}
                              title="AI 提炼"
                              content={
                                <div className={styles.tip}>
                                  <p>{r.summary || r.error || statuses[r.status]}</p>
                                  <Button type="link" size="small" onClick={() => open(r.id, "analysis")}>
                                    查看完整提炼 →
                                  </Button>
                                </div>
                              }
                            >
                              <Button
                                size="small"
                                type="text"
                                className={styles.hint}
                                aria-label="摘要提示"
                                title="摘要提示"
                                icon={<InfoCircleOutlined />}
                              />
                            </Popover>
                            <Button type="link" size="small" onClick={() => open(r.id, "analysis")}>
                              AI 提炼
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!children.length && !rows.length && (
              <div className={styles.blank}>
                <div className={styles.emptyIcon} aria-hidden="true">
                  {term || filter ? <SearchOutlined /> : <FolderOpenOutlined />}
                </div>
                <h3>{term || filter ? "没有匹配的研报" : "文件夹为空"}</h3>
                {term || filter ? (
                  <Button
                    type="link"
                    onClick={() => {
                      setSearch("");
                      setFilter("");
                    }}
                  >
                    清除筛选
                  </Button>
                ) : (
                  <p>可将 PDF 研报导入此目录，或新建子文件夹。</p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {current && (
        <ReportDrawer
          row={current}
          tab={tab}
          page={page}
          close={closeDrawer}
          onTab={next => {
            const p = new URLSearchParams(params);
            p.set("tab", next);
            setParams(p, { replace: true });
          }}
          edit={() => setForm("edit")}
          refresh={() => void refresh()}
        />
      )}
      {form === "import" && (
        <ImportReports
          folder={folder}
          categories={categories}
          close={() => setForm(undefined)}
          saved={() => {
            void refresh();
            setSearch("");
            setFilter("");
          }}
        />
      )}
      {form === "edit" && current && (
        <EditReport
          report={current}
          categories={categories}
          close={() => setForm(undefined)}
          saved={() => void refresh()}
        />
      )}
      {form === "folder" && (
        <Modal
          open
          title="新建文件夹"
          okText="创建"
          cancelText="取消"
          confirmLoading={create.isPending}
          okButtonProps={{ disabled: !name.trim() }}
          onOk={() => create.mutate()}
          onCancel={() => setForm(undefined)}
        >
          <label className={styles.folderLabel}>
            文件夹名称
            <Input
              autoFocus
              maxLength={255}
              value={name}
              onChange={e => setName(e.target.value)}
              onPressEnter={() => {
                if (name.trim() && !create.isPending) create.mutate();
              }}
            />
          </label>
          <p>创建位置：{folder.path || "研报库"}</p>
          {create.isError && <Alert type="error" message={researchError(create.error, "无法创建文件夹")} />}
        </Modal>
      )}
    </main>
  );
}
