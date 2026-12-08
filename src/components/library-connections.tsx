/**
 * Library connections (docs/FEATURE-INVENTORY.md, 2026-12-08): how one Library entry connects to
 * the rest of the campaign, drawn like the quest connections map. The chosen entry sits in the
 * middle; the places, people, shops, quests, maps and properties it connects to sit around it, and
 * with "Two steps" theirs sit on an outer ring. Choosing an entry opens its summary; "Centre here"
 * moves the map to it and "Open entry" opens it in the Library. The records are the seat's own
 * (`libraryRecords` from its projected table), so a player sees only entries and links they may read.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { kindTone, libraryGraph, recordSummary, type LibraryRecord } from "@/lib/quire/library-records";

const W = 176;
const H = 56;
type View = { zoom: number; x: number; y: number };
const clampZoom = (z: number) => Math.min(2.5, Math.max(0.2, z));
export function LibraryConnections({
  records,
  focus,
  onFocus,
  onOpen,
}: {
  records: LibraryRecord[];
  focus: string;
  onFocus: (key: string) => void;
  onOpen: (key: string) => void;
}) {
  const [twoSteps, setTwoSteps] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState("");
  const graph = useMemo(() => libraryGraph(records, focus, { depth: twoSteps ? 2 : 1, hiddenKinds: hidden }), [records, focus, twoSteps, hidden]);
  const kinds = useMemo(() => {
    const all = libraryGraph(records, focus, { depth: twoSteps ? 2 : 1, limit: 400 });
    return [...new Set(all.nodes.filter((n) => n.ring > 0).map((n) => n.record.kind))].sort();
  }, [records, focus, twoSteps]);
  const xs = graph.nodes.map((n) => n.x);
  const ys = graph.nodes.map((n) => n.y);
  const minX = Math.min(0, ...xs) - W / 2 - 40;
  const minY = Math.min(0, ...ys) - H / 2 - 40;
  const width = Math.max(0, ...xs) + W / 2 + 40 - minX;
  const height = Math.max(0, ...ys) + H / 2 + 40 - minY;
  const at = new Map(graph.nodes.map((n) => [n.record.key, { x: n.x - minX, y: n.y - minY }]));
  const pickedNode = graph.nodes.find((n) => n.record.key === picked);
  const centreRecord = graph.nodes.find((n) => n.ring === 0)?.record;
  const lit = picked ? new Set([picked, ...graph.edges.flatMap((e) => (e.from === picked ? [e.to] : e.to === picked ? [e.from] : []))]) : undefined;
  useEffect(() => setPicked(""), [focus]);

  // --- Zoom and pan (as the quest connections map) ---
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const fitted = useRef("");
  const fit = () => {
    const el = viewport.current;
    if (!el) return;
    const zoom = clampZoom(Math.min((el.clientWidth - 24) / width, (el.clientHeight - 24) / height, 1));
    setView({ zoom, x: (el.clientWidth - width * zoom) / 2, y: (el.clientHeight - height * zoom) / 2 });
  };
  const shape = `${focus}|${graph.nodes.length}`;
  useLayoutEffect(() => {
    if (fitted.current !== shape) {
      fitted.current = shape;
      fit();
    }
  });
  const zoomAt = (factor: number, cx?: number, cy?: number) =>
    setView((v) => {
      const el = viewport.current;
      const px = cx ?? (el ? el.clientWidth / 2 : 0);
      const py = cy ?? (el ? el.clientHeight / 2 : 0);
      const zoom = clampZoom(v.zoom * factor);
      const k = zoom / v.zoom;
      return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; start: { x: number; y: number }; pinch?: number }>({ moved: false, start: { x: 0, y: 0 } });
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: false, start: { x: e.clientX, y: e.clientY } };
    else {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { ...gesture.current, moved: true, pinch: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && gesture.current.pinch) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const r = viewport.current!.getBoundingClientRect();
      zoomAt(d / gesture.current.pinch, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top);
      gesture.current.pinch = d;
      return;
    }
    if (!gesture.current.moved && Math.hypot(e.clientX - gesture.current.start.x, e.clientY - gesture.current.start.y) < 5) return;
    if (!gesture.current.moved) {
      gesture.current.moved = true;
      viewport.current?.setPointerCapture(e.pointerId);
    }
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current.pinch) gesture.current.pinch = undefined;
  };
  const tap = (key: string) => {
    if (gesture.current.moved) return;
    setPicked(picked === key ? "" : key);
  };

  return (
    <section className="quest-web-view library-web-view" aria-label="Library connections">
      <div className="quest-web-toolbar">
        <label className="quest-web-toggle">
          <input type="checkbox" checked={twoSteps} onChange={(e) => setTwoSteps(e.target.checked)} /> Two steps
        </label>
        {kinds.length > 1 && (
          <div className="library-web-kinds" role="group" aria-label="Show these kinds">
            {kinds.map((k) => (
              <label key={k} className={cn("library-web-kind", kindTone(k))}>
                <input
                  type="checkbox"
                  checked={!hidden.has(k)}
                  onChange={(e) => {
                    const next = new Set(hidden);
                    if (e.target.checked) next.delete(k);
                    else next.add(k);
                    setHidden(next);
                  }}
                />
                {k}
              </label>
            ))}
          </div>
        )}
        <span className="quest-muted" role="status">
          {centreRecord ? `${graph.size} ${graph.size === 1 ? "connection" : "connections"} for ${centreRecord.name}` : ""}
          {graph.more > 0 ? ` · ${graph.more} more not drawn; use the list or the filters` : ""}
        </span>
      </div>
      {!centreRecord ? (
        <p className="quest-empty">Choose an entry to see how it connects.</p>
      ) : (
        <div className={cn("quest-web-frame", pickedNode && "has-panel")}>
          <div
            ref={viewport}
            className="quest-web-viewport"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div className="quest-web" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
              <svg className="quest-web-lines" width={width} height={height} aria-hidden="true">
                {graph.edges.map((e) => {
                  const a = at.get(e.from);
                  const b = at.get(e.to);
                  if (!a || !b) return null;
                  const on = !lit || (lit.has(e.from) && lit.has(e.to));
                  return (
                    <g key={`${e.from}>${e.to}`} className={cn("library-web-edge", lit && on && "lit", !on && "dim")}>
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="quest-web-edge" />
                      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" className="library-web-label">
                        {e.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {graph.nodes.map((n) => {
                const p = at.get(n.record.key)!;
                return (
                  <button
                    key={n.record.key}
                    type="button"
                    className={cn("quest-web-node library-web-node", kindTone(n.record.kind), n.ring === 0 && "centre", picked === n.record.key && "picked", lit && !lit.has(n.record.key) && "dim")}
                    style={{ left: p.x - W / 2, top: p.y - H / 2, width: W, height: H }}
                    aria-pressed={picked === n.record.key}
                    onClick={() => tap(n.record.key)}
                    onDoubleClick={() => n.ring && onFocus(n.record.key)}
                  >
                    <strong>{n.record.name}</strong>
                    <small>{n.record.kind}</small>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="quest-web-zoom" role="group" aria-label="Zoom">
            <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.25)}>−</button>
            <span aria-live="polite">{Math.round(view.zoom * 100)}%</span>
            <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.25)}>+</button>
            <button type="button" onClick={fit}>Fit</button>
          </div>
          {pickedNode && (
            <aside className="quest-web-panel" aria-label={`About ${pickedNode.record.name}`}>
              <header>
                <span className={cn("library-web-dot", kindTone(pickedNode.record.kind))} aria-hidden="true" />
                <h3>{pickedNode.record.name}</h3>
                <button type="button" className="quest-web-close" aria-label="Close the entry panel" onClick={() => setPicked("")}>
                  <X size={16} aria-hidden="true" />
                </button>
              </header>
              <p className="quest-muted">{pickedNode.record.kind}</p>
              {pickedNode.record.description ? <p>{recordSummary(pickedNode.record)}</p> : <p className="quest-muted">No description yet.</p>}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => onOpen(pickedNode.record.key)}>Open entry</Button>
                {pickedNode.ring > 0 && (
                  <Button variant="secondary" onClick={() => onFocus(pickedNode.record.key)}>
                    Centre here
                  </Button>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
      <p className="quest-muted">Drag to move and scroll or pinch to zoom. Choose an entry for its summary; double-click (or Centre here) to see its own connections.</p>
    </section>
  );
}
