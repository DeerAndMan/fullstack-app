import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import styles from "./chart.module.css";

type Bounds = { left: number; right: number };
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

export function usePlotRange(count: number) {
  const [range, setRange] = useState<[number, number]>();
  const end = clamp(range?.[1] ?? count, Math.min(2, count), count);
  const start = clamp(range?.[0] ?? 0, 0, Math.max(0, end - 2));
  const length = end - start;
  return {
    start, end,
    actions: {
      onReset: () => setRange(undefined),
      onSelect: (a: number, b: number) => {
        const first = Math.min(end - 2, start + Math.floor(a * length));
        if (length > 2) setRange([first, Math.max(first + 2, start + Math.ceil(b * length))]);
      },
      onWheel: (at: number, inward: boolean) => {
        const next = clamp(inward ? Math.floor(length * .8) : Math.ceil(length * 1.25), Math.min(2, count), count);
        if (next === length) return false;
        const first = clamp(Math.round(start + (length - next) * at), 0, count - next);
        setRange([first, first + next]);
        return true;
      },
    },
  };
}

export function ZoomSurface({ children, onSelect, onReset, onWheel, bounds, accepts }: {
  children: ReactNode;
  onSelect: (from: number, to: number) => void;
  onReset: () => void;
  onWheel?: (at: number, inward: boolean) => boolean;
  bounds?: (element: HTMLDivElement) => Bounds;
  accepts?: (x: number, y: number) => boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const origin = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const [box, setBox] = useState<Bounds>();
  function extent(el: HTMLDivElement) {
    return bounds?.(el) ?? (el.querySelector("[data-zoom-span]") ?? el).getBoundingClientRect();
  }
  useEffect(() => {
    const el = host.current;
    if (!el || !onWheel) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey || event.shiftKey) return;
      const { left, right } = extent(el);
      if (event.clientX < left || event.clientX > right || right <= left) return;
      if (onWheel((event.clientX - left) / (right - left), event.deltaY < 0)) event.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [onWheel, bounds]);

  function finish(event: PointerEvent<HTMLDivElement>) {
    const x = origin.current;
    origin.current = null;
    setBox(undefined);
    if (x === null || Math.abs(event.clientX - x) < 5) return;
    const { left, right } = extent(event.currentTarget);
    if (right <= left) return;
    const fraction = (n: number) => clamp((n - left) / (right - left), 0, 1);
    suppressClick.current = true;
    onSelect(fraction(Math.min(x, event.clientX)), fraction(Math.max(x, event.clientX)));
  }
  return <>
    <div ref={host} className={styles.zoomSurface}
      onPointerDownCapture={e => {
        suppressClick.current = false;
        if (e.pointerType !== "mouse" || e.button !== 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const span = extent(e.currentTarget);
        if (e.clientX < span.left || e.clientX > span.right || accepts?.(e.clientX - rect.left, e.clientY - rect.top) === false) return;
        origin.current = e.clientX;
      }}
      onPointerMoveCapture={e => {
        const x = origin.current;
        if (x === null || !(e.buttons & 1) || Math.abs(e.clientX - x) < 5) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect = e.currentTarget.getBoundingClientRect();
        const span = extent(e.currentTarget);
        const end = clamp(e.clientX, span.left, span.right);
        setBox({ left: Math.min(x, end) - rect.left, right: rect.right - Math.max(x, end) });
      }}
      onPointerUpCapture={finish}
      onLostPointerCapture={e => {
        if (e.target === e.currentTarget) { origin.current = null; setBox(undefined); }
      }}
      onPointerCancel={() => { origin.current = null; setBox(undefined); }}
      onClickCapture={e => {
        if (suppressClick.current && e.detail > 0) { e.preventDefault(); e.stopPropagation(); }
        suppressClick.current = false;
      }}>
      {children}
      {box && <div aria-hidden="true" className={styles.zoomBox} style={box} />}
    </div>
    <div className={styles.zoomTools}>
      <span>滚轮缩放 · 横向拖框选区</span>
      {onWheel && <div className={styles.touchZoom}>
        <button type="button" onClick={() => onWheel(0.5, true)}>放大</button>
        <button type="button" onClick={() => onWheel(0.5, false)}>缩小</button>
      </div>}
      <button type="button" onClick={onReset}>恢复全图</button>
    </div>
  </>;
}
