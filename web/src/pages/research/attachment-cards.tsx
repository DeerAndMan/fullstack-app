import { CloseOutlined, EyeOutlined, PaperClipOutlined } from "@ant-design/icons";
import { FileTypeIcon, fileDescription } from "../reports/attachment-format";
import styles from "./research.module.css";

export default function AttachmentCards<T extends { name: string; size: number }>({
  label, files, preview, canPreview, remove,
}: {
  label: string;
  files: T[];
  preview: (file: T) => void;
  canPreview?: (file: T) => boolean;
  remove?: (index: number) => void;
}) {
  return <section className={styles.attachmentCards} aria-label={label}>
    <strong><PaperClipOutlined /> {label} · {files.length}</strong>
    <ul>{files.map((file, index) => <li key={index}>
      <button type="button" className={styles.fileCard} onClick={() => preview(file)}
        disabled={canPreview && !canPreview(file)} aria-label={`预览附件：${file.name}`}>
        <FileTypeIcon name={file.name} />
        <span className={styles.fileInfo}><b>{file.name}</b><small>{fileDescription(file)}</small></span>
        <span className={styles.fileAction}><EyeOutlined /> 预览</span>
      </button>
      {remove && <button type="button" className={styles.removeFile} aria-label={`移除附件：${file.name}`}
        onClick={() => remove(index)}><CloseOutlined /></button>}
    </li>)}</ul>
  </section>;
}
