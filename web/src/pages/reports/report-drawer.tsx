import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Drawer } from "antd";
import { DragOutlined } from "@ant-design/icons";
import { Detail } from "./detail";
import type { BankReport } from "./data";
import styles from "./reports.module.css";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function ReportDrawer({
  row,
  tab,
  page,
  close,
  onTab,
  edit,
  refresh,
}: {
  row: BankReport;
  tab: string;
  page: number;
  close: () => void;
  onTab: (key: string) => void;
  edit: () => void;
  refresh: () => void;
}) {
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [size, setSize] = useState(() => Math.max(540, window.innerWidth * 0.56));
  const [offset, setOffset] = useState(0);
  const drag = useRef<{ x: number; start: number; mode: "move" | "resize" } | null>(null);
  const [dragging, setDragging] = useState(false);
  const compact = viewport <= 600;
  const width = compact ? viewport : clamp(size, 360, viewport);
  const right = clamp(offset, 0, viewport - width);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  function adjust(mode: "move" | "resize", value: number) {
    if (mode === "move") setOffset(clamp(value, 0, viewport - width));
    else setSize(clamp(value, Math.min(viewport, 360), viewport - right));
  }
  function controls(mode: "move" | "resize") {
    const start = mode === "move" ? right : width;
    return {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, start, mode };
        setDragging(true);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const d = drag.current;
        if (d?.mode === mode) adjust(mode, d.start + d.x - e.clientX);
      },
      onLostPointerCapture() {
        drag.current = null;
        setDragging(false);
      },
      onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        adjust(mode, start + (e.key === "ArrowLeft" ? 32 : -32));
      },
    };
  }
  return (
    <Drawer
      open
      onClose={close}
      width={width}
      styles={{ wrapper: { right } }}
      className={dragging ? styles.dragging : undefined}
      title={<span className={styles.drawerTitle}>{row.title}</span>}
      extra={!compact && (
        <button
          className={styles.move}
          aria-label="拖动抽屉位置"
          title="拖动调整位置，也可使用左右方向键"
          {...controls("move")}
        >
          <DragOutlined />
        </button>
      )}
    >
      {!compact && <div
        className={styles.resize}
        role="separator"
        aria-label="调整抽屉宽度"
        aria-orientation="vertical"
        aria-valuenow={Math.round(width)}
        aria-valuemin={Math.min(viewport, 360)}
        aria-valuemax={Math.round(viewport - right)}
        tabIndex={0}
        {...controls("resize")}
      />}
      <Detail row={row} tab={tab} onTab={onTab} page={page} edit={edit} refresh={refresh} />
    </Drawer>
  );
}
