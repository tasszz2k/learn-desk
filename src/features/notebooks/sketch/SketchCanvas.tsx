import { useEffect, useRef, type PointerEvent } from 'react';
import { SKETCH_BASE_WIDTH, addPoint, strokePath, type SketchData, type SketchPoint, type SketchStroke } from './sketchModel';

interface SketchCanvasProps {
  data: SketchData;
  color: string;
  onStroke: (stroke: SketchStroke) => void;
}

// WebKit adds touchType to Touch; lib.dom does not declare it.
type WebKitTouch = Touch & { touchType?: 'direct' | 'stylus' };

function fillStroke(ctx: CanvasRenderingContext2D, stroke: SketchStroke) {
  const d = strokePath(stroke);
  if (!d) return;
  ctx.fillStyle = stroke.color;
  ctx.fill(new Path2D(d));
}

// Two stacked canvases: the base holds finished strokes and is redrawn
// only when they change; the live layer redraws just the stroke in
// progress each frame, so long sketches stay smooth at 120 Hz.
export default function SketchCanvas({ data, color, onStroke }: SketchCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const liveRef = useRef<HTMLCanvasElement | null>(null);
  const currentRef = useRef<SketchStroke | null>(null);
  const frameRef = useRef<number | null>(null);
  const dataRef = useRef(data);

  // Canvas pixels per logical unit, including devicePixelRatio.
  function scale(): number {
    const wrap = wrapRef.current;
    if (!wrap) return 1;
    return (wrap.clientWidth / dataRef.current.width) * (window.devicePixelRatio || 1);
  }

  function prepare(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
    const ctx = canvas?.getContext('2d') ?? null;
    if (!canvas || !ctx) return null;
    const s = scale();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    return ctx;
  }

  function drawBase() {
    const ctx = prepare(baseRef.current);
    if (!ctx) return;
    for (const stroke of dataRef.current.strokes) fillStroke(ctx, stroke);
  }

  function drawLive() {
    frameRef.current = null;
    const ctx = prepare(liveRef.current);
    if (ctx && currentRef.current) fillStroke(ctx, currentRef.current);
  }

  function resize() {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const dpr = window.devicePixelRatio || 1;
    for (const canvas of [baseRef.current, liveRef.current]) {
      if (!canvas) continue;
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(wrap.clientHeight * dpr));
    }
    drawBase();
    drawLive();
  }

  useEffect(() => {
    dataRef.current = data;
    drawBase();
    // Reads refs only; redraw when the finished strokes change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => resize());
    ro.observe(wrap);
    // Apple Pencil also fires touch events, and Safari would scroll the
    // page with them. Cancelling only stylus touches keeps finger scroll
    // and pinch native. The listener must be non-passive to cancel.
    const live = liveRef.current;
    const onTouchStart = (e: TouchEvent) => {
      const stylus = Array.from(e.changedTouches).some(t => (t as WebKitTouch).touchType === 'stylus');
      if (stylus) e.preventDefault();
    };
    live?.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => {
      ro.disconnect();
      live?.removeEventListener('touchstart', onTouchStart);
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toPoint(e: { clientX: number; clientY: number; pressure: number; pointerType: string }): SketchPoint {
    const rect = liveRef.current!.getBoundingClientRect();
    const k = dataRef.current.width / (rect.width || 1);
    // A pen reports 0 pressure on devices without a sensor; treat that like
    // a mouse so the line keeps its base width.
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k, p };
  }

  function schedule() {
    if (frameRef.current == null) frameRef.current = requestAnimationFrame(drawLive);
  }

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    // Fingers scroll (touch-action: pan-y); only pen and mouse draw.
    if (e.pointerType === 'touch' || e.button > 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    currentRef.current = { color, width: SKETCH_BASE_WIDTH, points: [toPoint(e)] };
    schedule();
  }

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    const current = currentRef.current;
    if (!current) return;
    // Coalesced events carry the samples between frames; without them a
    // fast pen stroke turns into straight segments.
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? [];
    let points = current.points;
    for (const s of samples.length > 0 ? samples : [e.nativeEvent]) {
      points = addPoint(points, toPoint(s));
    }
    currentRef.current = { ...current, points };
    schedule();
  }

  function endStroke(e: PointerEvent<HTMLCanvasElement>) {
    const current = currentRef.current;
    if (!current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    currentRef.current = null;
    // Paint the stroke into the base right away so it does not flicker
    // while the parent state update is in flight.
    const ctx = baseRef.current?.getContext('2d');
    if (ctx) fillStroke(ctx, current);
    drawLive();
    onStroke(current);
  }

  return (
    <div
      ref={wrapRef}
      data-sketch-surface=""
      className="relative w-full"
      style={{ aspectRatio: `${data.width} / ${data.height}` }}
    >
      <canvas ref={baseRef} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />
      <canvas
        ref={liveRef}
        aria-label="Sketch canvas. Draw with Apple Pencil or a mouse."
        className="absolute inset-0 size-full cursor-crosshair"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
      />
    </div>
  );
}
