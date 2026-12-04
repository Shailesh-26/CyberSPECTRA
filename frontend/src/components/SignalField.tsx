import { useEffect, useRef } from "react";

type Segment = { y: number; length: number };
type Column = { speed: number; segments: Segment[]; flash: number };

function readColors() {
  const style = getComputedStyle(document.documentElement);
  const bands = Array.from({ length: 8 }, (_, i) => style.getPropertyValue(`--band-${i + 1}`).trim() || "#888");
  return {
    bands,
    signal: style.getPropertyValue("--signal").trim() || "#f9bc60",
    dark: document.documentElement.dataset.theme === "dark",
  };
}

/**
 * Interactive background: columns of signal dashes stream downward like incoming records.
 * Near the pointer they brighten and lengthen; now and then a column flashes in the gap colour,
 * standing for missing evidence. Pauses when the tab is hidden; static when reduced motion is on.
 */
export function SignalField({ className = "", spacing = 18 }: { className?: string; spacing?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let colors = readColors();
    let width = 0;
    let height = 0;
    let dpr = 1;
    let columns: Column[] = [];
    const pointer = { x: -9999, y: -9999, active: false };
    let frame = 0;
    let last = performance.now();
    let nextFlash = last + 700;

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.ceil(width / spacing) + 1;
      columns = Array.from({ length: count }, () => ({
        speed: 10 + Math.random() * 34,
        flash: 0,
        segments: Array.from({ length: 3 + Math.floor(Math.random() * 4) }, () => ({
          y: Math.random() * height,
          length: 14 + Math.random() * 90,
        })),
      }));
    };

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, width, height);
      const base = colors.dark ? 0.16 : 0.13;
      columns.forEach((column, index) => {
        const x = index * spacing + spacing / 2;
        const band = colors.bands[Math.min(7, Math.floor((x / Math.max(width, 1)) * 8))];
        column.flash *= Math.pow(0.35, dt);
        for (const segment of column.segments) {
          segment.y += column.speed * dt;
          if (segment.y - segment.length > height) {
            segment.y = -Math.random() * 120;
            segment.length = 14 + Math.random() * 90;
          }
          const mid = segment.y - segment.length / 2;
          const distance = Math.hypot(x - pointer.x, mid - pointer.y);
          const near = pointer.active ? Math.max(0, 1 - distance / 190) : 0;
          const flashing = column.flash > 0.04;
          ctx.globalAlpha = flashing ? 0.25 + column.flash * 0.7 : base + near * 0.6;
          ctx.strokeStyle = flashing ? colors.signal : band;
          ctx.lineWidth = flashing ? 2.4 : 1.3 + near * 1.6;
          const stretch = near * 26;
          ctx.beginPath();
          ctx.moveTo(x, segment.y - segment.length - stretch);
          ctx.lineTo(x, segment.y + stretch);
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (now > nextFlash && columns.length) {
        columns[Math.floor(Math.random() * columns.length)].flash = 1;
        nextFlash = now + 600 + Math.random() * 1100;
      }
      draw(dt);
      frame = requestAnimationFrame(loop);
    };

    const onPointer = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.active = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= rect.width && pointer.y <= rect.height;
    };
    const onLeave = () => (pointer.active = false);
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden && !reduced) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };

    build();
    const resize = new ResizeObserver(() => {
      build();
      if (reduced) draw(0);
    });
    resize.observe(canvas);
    // Re-read colours whenever the theme changes.
    const themeWatch = new MutationObserver(() => {
      colors = readColors();
      if (reduced) draw(0);
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    if (reduced) draw(0);
    else frame = requestAnimationFrame(loop);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      themeWatch.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [spacing]);

  return <canvas ref={canvasRef} className={`pointer-events-none block h-full w-full ${className}`} aria-hidden />;
}
