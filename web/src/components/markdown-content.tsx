import { memo } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import styles from "./markdown-content.module.css";

export const MarkdownContent = memo(function MarkdownContent({ text, className }: { text: string; className?: string }) {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false, gfm: true, breaks: true }), {
    ALLOWED_TAGS: [
      "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del",
      "a", "ul", "ol", "li", "blockquote", "pre", "code", "table", "thead", "tbody", "tr", "th", "td",
    ],
    ALLOWED_ATTR: ["href", "title", "start", "align"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  return <div className={[styles.markdown, className].filter(Boolean).join(" ")} dangerouslySetInnerHTML={{ __html: html }} />;
});
