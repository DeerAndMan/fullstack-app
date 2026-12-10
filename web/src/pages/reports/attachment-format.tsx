import { FileExcelOutlined, FileImageOutlined, FilePdfOutlined, FilePptOutlined, FileTextOutlined, FileWordOutlined } from "@ant-design/icons";
import styles from "./attachments.module.css";

export function FileTypeIcon({ name }: { name: string }) {
  const ext = name.split(".").at(-1)?.toLowerCase();
  const [Icon, color]: [typeof FileWordOutlined, string] = ext === "doc" || ext === "docx" ? [FileWordOutlined, styles.word]
    : ext === "xls" || ext === "xlsx" || ext === "csv" ? [FileExcelOutlined, styles.sheet]
    : ext === "pptx" ? [FilePptOutlined, styles.slides]
    : ext === "pdf" ? [FilePdfOutlined, styles.pdf]
    : ext === "txt" || ext === "md" ? [FileTextOutlined, styles.text] : [FileImageOutlined, styles.image];
  return <span className={`${styles.icon} ${color}`} aria-hidden="true"><Icon /></span>;
}

export function fileDescription(file: { name: string; size: number }) {
  const size = file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`;
  return `${file.name.split(".").at(-1)?.toUpperCase()} · ${size}`;
}
