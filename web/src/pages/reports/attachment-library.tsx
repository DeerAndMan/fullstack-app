import { Alert, Button, Empty, Skeleton } from "antd";
import { FolderOpenOutlined, EyeOutlined, MessageOutlined } from "@ant-design/icons";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAuthStore } from "@/stores/auth";
import AttachmentPreview from "./attachment-preview";
import { FileTypeIcon, fileDescription } from "./attachment-format";
import { listAttachmentFolders, listAttachments, readAttachmentEntry } from "./data";
import styles from "./attachments.module.css";

const library = "/reports/attachments";
const folderUrl = (path: string) => path ? `${library}?folder=${encodeURIComponent(path)}` : library;

function Breadcrumbs({ folder, file }: { folder: string; file?: string }) {
  const parts = folder.split("/").filter(Boolean);
  return <nav aria-label="面包屑" className={styles.crumbs}>
    <Link to="/reports">研报资料库</Link><span>/</span><Link to={library}>对话附件</Link>
    {parts.map((part, index) => {
      const path = parts.slice(0, index + 1).join("/") + "/";
      return <span className={styles.segment} key={path}>/ <Link to={folderUrl(path)}>{part}</Link></span>;
    })}
    {file && <span className={styles.objectName}>/ {file}</span>}
  </nav>;
}

export default function AttachmentLibrary() {
  const { id } = useParams();
  const account = useAuthStore(s => s.user?.id);
  return <main className={styles.page}>
    {id ? <FilePage key={id} id={Number(id)} account={account} /> : <FileGroups account={account} />}
  </main>;
}

function FilePage({ id, account }: { id: number; account?: number }) {
  const query = useQuery({
    queryKey: ["report-attachment", account, id], queryFn: () => readAttachmentEntry(id),
    enabled: Number.isSafeInteger(id) && id > 0,
  });
  if (!Number.isSafeInteger(id) || id <= 0) return <Alert type="error" message="无效的附件编号" />;
  if (query.isPending) return <Skeleton active />;
  if (query.isError) return <Alert type="error" message="附件不存在或无法读取" action={<Button onClick={() => void query.refetch()}>重试</Button>} />;
  const file = query.data;
  const split = file.objectKey.lastIndexOf("/") + 1;
  return <>
    <Breadcrumbs folder={file.objectKey.slice(0, split)} file={file.objectKey.slice(split)} />
    <header className={styles.fileHeader}>
      <FileTypeIcon name={file.name} />
      <div><h1>{file.name}</h1><small>{fileDescription(file)}</small></div>
      <Link className={styles.source} to={`/research?run=${file.runId}`}><MessageOutlined /> 来源对话</Link>
    </header>
    <section className={styles.paper} aria-label="文件内容"><AttachmentPreview file={file} /></section>
  </>;
}

function FileGroups({ account }: { account?: number }) {
  const [params] = useSearchParams();
  const folder = params.get("folder") ?? "";
  const folders = useQuery({ queryKey: ["report-attachments", account, "folders"], queryFn: listAttachmentFolders });
  const hasFiles = folders.data?.includes(folder) ?? false;
  const list = useInfiniteQuery({
    queryKey: ["report-attachments", account, "files", folder], initialPageParam: 0, enabled: hasFiles,
    queryFn: ({ pageParam }) => listAttachments(pageParam, folder),
    getNextPageParam: page => page.length === 30 ? page.at(-1)?.id : undefined,
  });
  const children = new Set<string>();
  for (const path of folders.data ?? []) {
    if (!path.startsWith(folder)) continue;
    const next = path.slice(folder.length).split("/")[0];
    if (next) children.add(next);
  }
  const files = list.data?.pages.flat() ?? [];
  return <>
    <Breadcrumbs folder={folder} />
    <header className={styles.pageHeading}><h1>{folder.split("/").filter(Boolean).at(-1) || "对话附件"}</h1></header>
    {(folders.isPending || (hasFiles && list.isPending)) && <Skeleton active />}
    {folders.isError && <Alert type="error" message="读取目录失败" action={<Button onClick={() => void folders.refetch()}>重试</Button>} />}
    {hasFiles && list.isError && <Alert type="error" message="读取附件失败" action={
      <Button onClick={() => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}>重试</Button>
    } />}
    {folders.isSuccess && !children.size && !hasFiles && <Empty description="此目录没有附件" />}
    {(children.size > 0 || files.length > 0) && <section className={styles.group} aria-label="目录内容">
      <ul className={styles.rows}>{Array.from(children, name => <li key={name}>
        <Link className={styles.row} to={folderUrl(folder + name + "/")}>
          <span className={styles.icon}><FolderOpenOutlined /></span><strong>{name}/</strong>
        </Link>
      </li>)}{files.map(file => <li key={file.id}>
        <Link className={styles.row} to={`${library}/${file.id}`} aria-label={`预览附件：${file.name}`}>
          <FileTypeIcon name={file.name} />
          <div className={styles.identity}><strong>{file.name}</strong>
            <code>{file.objectKey.slice(folder.length)}</code><small>{fileDescription(file)}</small></div>
          <span className={styles.previewAction}><EyeOutlined /> 预览</span>
        </Link>
      </li>)}</ul>
    </section>}
    {hasFiles && list.hasNextPage && !list.isFetchNextPageError && <Button className={styles.more} loading={list.isFetchingNextPage}
      onClick={() => void list.fetchNextPage()}>加载更多</Button>}
  </>;
}
