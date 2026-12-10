import { useEffect, useRef, useState } from "react";
import { Alert, Button, Spin } from "antd";
import type { ViewerClient } from "@zrimo/viewer";
import { MarkdownContent } from "@/components/markdown-content";
import { readAttachment } from "./data";
import styles from "./reports.module.css";

const translations = {
  previous: "上一页", next: "下一页", page: "页", of: "/", zoomIn: "放大", zoomOut: "缩小",
  fitWidth: "适合宽度", fitPage: "适合页面", search: "搜索", searchPlaceholder: "搜索文件内容",
  matches: "处匹配", thumbnails: "缩略图", fullscreen: "全屏", exitFullscreen: "退出全屏",
  download: "下载原件", sheets: "工作表", selectedRange: "选区", loading: "正在加载…",
  close: "关闭", noMatches: "没有匹配结果",
};

export type PreviewFile = File | { id: number; name: string };

export default function AttachmentPreview({ file }: { file: PreviewFile }) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [download, setDownload] = useState("");
  const markdown = file.name.toLowerCase().endsWith(".md");
  const textFile = markdown || file.name.toLowerCase().endsWith(".txt");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let client: ViewerClient | undefined;
    let objectUrl = "";
    setText(undefined);
    setError("");
    setBusy(true);
    setDownload("");
    async function load() {
      const blob = "id" in file ? await readAttachment(file.id, signal) : file;
      if (signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setDownload(objectUrl);
      if (textFile) {
        const value = await blob.text();
        if (!signal.aborted) setText(value);
      } else {
        const [{ ViewerClient }] = await Promise.all([import("@zrimo/viewer"), import("@zrimo/viewer/styles.css")]);
        if (signal.aborted || !container.current) return;
        client = ViewerClient.create({ assetBaseUrl: new URL(import.meta.env.BASE_URL + import.meta.env.ZRIMO_ASSETS, window.location.origin) });
        const viewer = client.createViewer({ container: container.current, translations, ui: true, fit: "width" });
        await viewer.load(blob, { fileName: file.name, signal });
      }
    }
    void load().catch(() => {
      if (!signal.aborted) setError(objectUrl ? "无法预览此文件，可下载原件查看。" : "读取附件失败，请重试。");
    }).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => {
      controller.abort();
      void client?.destroy();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, attempt, textFile]);
  return <>
    {busy && <Spin aria-label="正在加载附件" />}
    {error && <Alert type="warning" showIcon message={error} action={<Button onClick={() => setAttempt(attempt + 1)}>重试</Button>} />}
    {download && (error || text !== undefined) && <a href={download} download={file.name}>下载原件</a>}
    {text !== undefined && (markdown ? <MarkdownContent text={text} /> : <pre className={styles.attachmentText}>{text}</pre>)}
    <div ref={container} hidden={!!error || textFile} className={styles.attachmentViewer} />
  </>;
}
