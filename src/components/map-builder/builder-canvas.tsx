import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { hitItem, itemBounds, snapCorner, type BuildItem, type Layer, type MapBuild } from "@/lib/map-builder/document";
import { renderBuild, stampPixels } from "@/lib/map-builder/render";

export type Tool = "select" | "pan" | "paint" | "erase" | "area" | "room" | "path" | "wall" | "stamp" | "text";
export type View = { x: number; y: number; zoom: number };
type P = { x: number; y: number };

/** What a finished gesture made: the editor turns it into items. */
export type Gesture =
  | { kind: "stroke"; tool: "paint" | "erase" | "path" | "area" | "stamp"; points: number[] }
  | { kind: "box"; tool: "room"; a: P; b: P }
  | { kind: "line"; tool: "wall"; a: P; b: P }
  | { kind: "tap"; tool: "stamp" | "text" | "select"; at: P }
  | { kind: "move"; id: string; dx: number; dy: number };

/**
 * The map builder's drawing surface: the build drawn once into a cache at preview size and
 * shown through a pan-and-zoom view, with the stroke in progress, the grid and the selection on
 * top. One finger or the mouse uses the tool; two fingers (or the wheel, or the Pan tool, or a
 * middle-button drag) move and zoom the view.
 */
export function BuilderCanvas({
  build,
  tool,
  hidden,
  selected,
  snap,
  brush,
  onGesture,
  onSelect,
  view,
  setView,
}: {
  build: MapBuild;
  tool: Tool;
  hidden: ReadonlySet<Layer>;
  selected: string | null;
  snap: boolean;
  /** Brush width in build pixels (paint, erase, path), for the cursor ring and preview. */
  brush: number;
  onGesture: (g: Gesture) => void;
  onSelect: (id: string | null) => void;
  view: View;
  setView: (v: View | ((v: View) => View)) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    cache = useRef<{ canvas: HTMLCanvasElement; scale: number } | null>(null),
    [size, setSize] = useState({ w: 0, h: 0 }),
    [version, setVersion] = useState(0),
    pointers = useRef(new Map<number, P>()),
    drag = useRef<
      | { kind: "draw"; points: number[]; start: P }
      | { kind: "pan"; from: P; view: View }
      | { kind: "pinch"; d: number; mid: P; view: View }
      | { kind: "move"; id: string; from: P; dx: number; dy: number }
      | null
    >(null),
    [live, setLive] = useState<{ points?: number[]; a?: P; b?: P; move?: { id: string; dx: number; dy: number } } | null>(null),
    [hover, setHover] = useState<P | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  // Fit the map in view the first time there is room.
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !size.w || !size.h) return;
    fitted.current = true;
    const zoom = Math.min(size.w / build.width, size.h / build.height) * 0.92;
    setView({ zoom, x: (size.w - build.width * zoom) / 2, y: (size.h - build.height * zoom) / 2 });
  }, [size, build.width, build.height, setView]);

  // The cached picture, redrawn when the build or the hidden layers change.
  useEffect(() => {
    let cancelled = false;
    const id = requestAnimationFrame(() => {
      if (cancelled) return;
      const scale = Math.min(1.5, 3000 / Math.max(build.width, build.height)),
        c = cache.current?.canvas ?? document.createElement("canvas");
      c.width = Math.round(build.width * scale);
      c.height = Math.round(build.height * scale);
      renderBuild(c.getContext("2d")!, build, { scale, editor: true, hidden });
      cache.current = { canvas: c, scale };
      setVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [build, hidden]);

  // Draw the view.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "rgb(24, 22, 20)";
    g.fillRect(0, 0, size.w, size.h);
    const { x, y, zoom } = view;
    if (cache.current) {
      g.imageSmoothingQuality = "high";
      g.drawImage(cache.current.canvas, x, y, build.width * zoom, build.height * zoom);
    }
    g.strokeStyle = "rgba(255, 255, 255, 0.25)";
    g.lineWidth = 1;
    g.strokeRect(x - 0.5, y - 0.5, build.width * zoom + 1, build.height * zoom + 1);
    // The squares, light, whenever they are big enough to see.
    if (build.cell && build.cell * zoom >= 10) {
      g.strokeStyle = "rgba(255, 255, 255, 0.16)";
      g.beginPath();
      for (let cx = 0; cx <= build.width; cx += build.cell) {
        g.moveTo(x + cx * zoom, y);
        g.lineTo(x + cx * zoom, y + build.height * zoom);
      }
      for (let cy = 0; cy <= build.height; cy += build.cell) {
        g.moveTo(x, y + cy * zoom);
        g.lineTo(x + build.width * zoom, y + cy * zoom);
      }
      g.stroke();
    }
    const S = (p: P) => ({ x: x + p.x * zoom, y: y + p.y * zoom });
    // Selection.
    const sel = selected ? build.items.find((i) => i.id === selected) : undefined;
    if (sel) {
      const b = itemBounds(sel, sel.t === "stamp" ? stampPixels(build, sel.s) : 70),
        d = live?.move?.id === sel.id ? live.move : { dx: 0, dy: 0 },
        a = S({ x: b.x0 + d.dx, y: b.y0 + d.dy }),
        z = S({ x: b.x1 + d.dx, y: b.y1 + d.dy });
      g.setLineDash([6, 4]);
      g.strokeStyle = "rgb(120, 200, 255)";
      g.lineWidth = 2;
      g.strokeRect(a.x - 4, a.y - 4, z.x - a.x + 8, z.y - a.y + 8);
      g.setLineDash([]);
    }
    // The gesture in progress.
    if (live?.points && live.points.length >= 2) {
      g.save();
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      for (let i = 0; i < live.points.length; i += 2) {
        const p = S({ x: live.points[i], y: live.points[i + 1] });
        if (i) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
      }
      if (tool === "area") {
        g.closePath();
        g.fillStyle = "rgba(120, 200, 255, 0.18)";
        g.fill();
        g.setLineDash([6, 4]);
        g.strokeStyle = "rgb(120, 200, 255)";
        g.lineWidth = 2;
      } else {
        g.strokeStyle = tool === "erase" ? "rgba(255, 80, 80, 0.5)" : "rgba(120, 200, 255, 0.5)";
        g.lineWidth = tool === "stamp" ? 2 : Math.max(2, brush * zoom);
      }
      g.stroke();
      g.restore();
    }
    if (live?.a && live.b) {
      const a = S(live.a),
        b = S(live.b);
      g.strokeStyle = "rgb(120, 200, 255)";
      g.lineWidth = tool === "wall" ? Math.max(3, (build.cell ?? 40) * 0.16 * zoom) : 2;
      g.setLineDash(tool === "room" ? [6, 4] : []);
      if (tool === "room") g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      else {
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
      g.setLineDash([]);
    }
    // Brush ring and snap point under the pointer.
    if (hover && (tool === "paint" || tool === "erase" || tool === "path")) {
      const p = S(hover);
      g.strokeStyle = "rgba(255, 255, 255, 0.7)";
      g.lineWidth = 1;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(2, (brush * zoom) / 2), 0, Math.PI * 2);
      g.stroke();
    } else if (hover && (tool === "wall" || tool === "room") && snap) {
      const p = S(snapCorner(build, hover.x, hover.y));
      g.fillStyle = "rgb(120, 200, 255)";
      g.beginPath();
      g.arc(p.x, p.y, 4, 0, Math.PI * 2);
      g.fill();
    }
  }, [size, view, version, build, selected, live, hover, tool, brush, snap]);

  const toBuild = (e: { clientX: number; clientY: number }): P => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.zoom, y: (e.clientY - r.top - view.y) / view.zoom };
  };
  const local = (e: { clientX: number; clientY: number }): P => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const snapped = (p: P) => (snap ? snapCorner(build, p.x, p.y) : { x: Math.round(p.x), y: Math.round(p.y) });

  function down(e: ReactPointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      // Two fingers: the view, not the tool. Drop whatever the first finger began.
      const [a, b] = [...pointers.current.values()];
      drag.current = { kind: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view };
      setLive(null);
      return;
    }
    if (pointers.current.size > 2) return;
    const p = toBuild(e);
    if (tool === "pan" || e.button === 1 || (e.button === 0 && e.altKey)) {
      drag.current = { kind: "pan", from: local(e), view };
      return;
    }
    if (tool === "select") {
      const hit = hitItem(build, p.x, p.y, 6 / view.zoom, 70, ["ground", "paths", "objects", "walls", "labels"].filter((l) => !hidden.has(l as Layer)) as Layer[]);
      // Big ground shapes are picked only when nothing else is there; select a room's floor by its middle.
      onSelect(hit?.id ?? null);
      if (hit) drag.current = { kind: "move", id: hit.id, from: p, dx: 0, dy: 0 };
      else drag.current = { kind: "pan", from: local(e), view };
      return;
    }
    if (tool === "room" || tool === "wall") {
      const a = snapped(p);
      drag.current = { kind: "draw", points: [a.x, a.y], start: a };
      setLive({ a, b: a });
      return;
    }
    if (tool === "stamp" || tool === "text") {
      drag.current = { kind: "draw", points: [p.x, p.y], start: p };
      if (tool === "stamp") setLive({ points: [p.x, p.y] });
      return;
    }
    drag.current = { kind: "draw", points: [p.x, p.y], start: p };
    setLive({ points: [p.x, p.y] });
  }
  function move(e: ReactPointerEvent) {
    const p = toBuild(e);
    setHover(p);
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, local(e));
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()],
        dist = Math.hypot(a.x - b.x, a.y - b.y),
        mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        zoom = Math.min(8, Math.max(0.05, d.view.zoom * (dist / (d.d || 1)))),
        // Keep the build point under the starting midpoint under the fingers' midpoint.
        bx = (d.mid.x - d.view.x) / d.view.zoom,
        by = (d.mid.y - d.view.y) / d.view.zoom;
      setView({ zoom, x: mid.x - bx * zoom, y: mid.y - by * zoom });
      return;
    }
    if (d.kind === "pan") {
      const l = local(e);
      setView({ ...d.view, x: d.view.x + l.x - d.from.x, y: d.view.y + l.y - d.from.y });
      return;
    }
    if (d.kind === "move") {
      let dx = p.x - d.from.x,
        dy = p.y - d.from.y;
      if (snap && build.cell) {
        dx = Math.round(dx / (build.cell / 2)) * (build.cell / 2);
        dy = Math.round(dy / (build.cell / 2)) * (build.cell / 2);
      }
      d.dx = dx;
      d.dy = dy;
      setLive({ move: { id: d.id, dx, dy } });
      return;
    }
    if (d.kind === "draw") {
      if (tool === "room" || tool === "wall") {
        let b = snapped(p);
        // Walls run straight along the grid unless Shift is held.
        if (tool === "wall" && snap && !e.shiftKey) {
          if (Math.abs(b.x - d.start.x) > Math.abs(b.y - d.start.y)) b = { x: b.x, y: d.start.y };
          else b = { x: d.start.x, y: b.y };
        }
        d.points = [d.start.x, d.start.y, b.x, b.y];
        setLive({ a: d.start, b });
        return;
      }
      if (tool === "text") return;
      const lx = d.points[d.points.length - 2],
        ly = d.points[d.points.length - 1],
        spacing = tool === "stamp" ? Math.max(8, brush * 0.8) : 2 / view.zoom;
      if (Math.hypot(p.x - lx, p.y - ly) >= spacing) {
        d.points.push(Math.round(p.x), Math.round(p.y));
        setLive({ points: [...d.points] });
      }
    }
  }
  function up(e: ReactPointerEvent) {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size) {
      // One finger lifted from a pinch: carry on panning with the other.
      if (d?.kind === "pinch") {
        const [rest] = [...pointers.current.values()];
        drag.current = { kind: "pan", from: rest, view };
      }
      return;
    }
    drag.current = null;
    setLive(null);
    if (!d) return;
    if (d.kind === "move") {
      if (d.dx || d.dy) onGesture({ kind: "move", id: d.id, dx: d.dx, dy: d.dy });
      return;
    }
    if (d.kind !== "draw") return;
    if (tool === "room" || tool === "wall") {
      if (d.points.length < 4) return;
      const a = { x: d.points[0], y: d.points[1] },
        b = { x: d.points[2], y: d.points[3] };
      if (a.x === b.x && a.y === b.y) return;
      onGesture(tool === "room" ? { kind: "box", tool, a, b } : { kind: "line", tool, a, b });
      return;
    }
    if (tool === "text") return onGesture({ kind: "tap", tool, at: d.start });
    if (tool === "stamp" && d.points.length <= 2) return onGesture({ kind: "tap", tool, at: d.start });
    if (tool === "paint" || tool === "erase" || tool === "path" || tool === "area" || tool === "stamp")
      onGesture({ kind: "stroke", tool, points: d.points });
  }

  return (
    <div
      ref={box}
      className="map-builder-canvas"
      style={{ touchAction: "none", cursor: tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onWheel={(e) => {
        const l = local(e),
          k = e.deltaY > 0 ? 0.9 : 1.1;
        setView((v) => {
          const zoom = Math.min(8, Math.max(0.05, v.zoom * k)),
            bx = (l.x - v.x) / v.zoom,
            by = (l.y - v.y) / v.zoom;
          return { zoom, x: l.x - bx * zoom, y: l.y - by * zoom };
        });
      }}
      role="application"
      aria-label="Map builder canvas: draw with the chosen tool; two fingers or the mouse wheel move and zoom"
      data-tool={tool}
    >
      <canvas ref={canvas} style={{ width: "100%", height: "100%", display: "block" }} />
    </div>
  );
}

/** The item's change from a Select drag. */
export const isGround = (item: BuildItem) => item.t === "paint" || item.t === "area";
