/**
 * Quest connections (docs/QUESTS.md "Connections"): the Connections section on a quest, its editor
 * for the DM, and the connections view that lays every quest out by arc with arrows from each
 * quest to the ones that come after it. A player's quests are the projection, so they see links
 * only between quests they know, and never the DM's notes on them.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button, Select, TextInput } from "@/components/ui";
import { cn } from "@/lib/cn";
import { MAX_QUEST_AFTER, type Quest, type QuestDraft } from "@/lib/quire/quests-schema";
import { questChain, questConnections, questWeb } from "@/lib/quire/quest-connections";
import { revealed } from "@/lib/quire/quest-view";

const stateLabel = (q: Quest, dm: boolean) =>
  q.archived
    ? "Archived"
    : q.status === "completed"
      ? "Done"
      : q.status === "failed"
        ? "Failed"
        : dm && !revealed(q)
          ? "Draft"
          : "Active";
const stateTone = (q: Quest, dm: boolean) => stateLabel(q, dm).toLowerCase();

/** "Comes after" and "Leads to" on a quest; nothing when it has no connections this seat can see. */
export function QuestConnections({ quests, quest, dm = false, onOpen }: { quests: Quest[]; quest: Quest; dm?: boolean; onOpen: (id: string) => void }) {
  const { before, after } = questConnections(quests, quest.id);
  if (!before.length && !after.length) return null;
  const list = (label: string, links: typeof before) =>
    links.length > 0 && (
      <div className="quest-connection-group">
        <h4>{label}</h4>
        <ul>
          {links.map(({ quest: q, note }) => (
            <li key={q.id}>
              <button type="button" className="quest-connection" onClick={() => onOpen(q.id)}>
                <span className={cn("quest-web-dot", stateTone(q, dm))} aria-hidden="true" />
                <span>
                  <strong>{q.title}</strong>
                  <small>
                    {[stateLabel(q, dm), q.category, q.arc].filter(Boolean).join(" · ")}
                    {dm && note ? ` · ${note}` : ""}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section aria-label="Connections" className="quest-connections">
      <h3 className="quest-heading">Connections</h3>
      {list("Comes after", before)}
      {list("Leads to", after)}
    </section>
  );
}

/** The DM's list of quests this one comes after, each with an optional DM-only note. */
export function ConnectionsEditor({
  quests,
  selfId,
  value,
  onChange,
}: {
  quests: Quest[];
  selfId?: string;
  value: NonNullable<QuestDraft["after"]>;
  onChange: (next: NonNullable<QuestDraft["after"]>) => void;
}) {
  const titles = new Map(quests.map((q) => [q.id, q.title]));
  // Linking to a quest that already comes after this one would make a loop; it isn't offered.
  const later = selfId ? questChain(quests, selfId, "after") : new Set<string>();
  const options = quests
    .filter((q) => q.id !== selfId && !later.has(q.id) && !value.some((a) => a.questId === q.id))
    .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <section aria-label="Comes after" className="quest-box">
      <h3 className="quest-heading">Comes after</h3>
      <p className="quest-muted">
        The quests that lead to this one. Players see a connection only when they know both quests; notes are for you only.
      </p>
      {value.length > 0 && (
        <ul className="quest-after-list">
          {value.map((a, i) => (
            <li key={a.questId}>
              <span className="quest-after-title">{titles.get(a.questId) ?? "A quest that no longer exists"}</span>
              <TextInput
                aria-label={`Note on ${titles.get(a.questId) ?? "this connection"}`}
                placeholder="Note, e.g. only if the kobolds were spared"
                maxLength={200}
                value={a.note ?? ""}
                onChange={(e) => onChange(value.map((x, j) => (j === i ? { questId: x.questId, ...(e.target.value ? { note: e.target.value } : {}) } : x)))}
              />
              <button type="button" className="quest-link" aria-label={`Remove ${titles.get(a.questId) ?? "connection"}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <X size={14} aria-hidden="true" /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < MAX_QUEST_AFTER && options.length > 0 && (
        <Select aria-label="Add a quest it comes after" value="" onChange={(e) => e.target.value && onChange([...value, { questId: e.target.value }])}>
          <option value="">Add a quest it comes after…</option>
          {options.map((q) => (
            <option key={q.id} value={q.id}>
              {q.title}
              {q.arc ? ` (${q.arc})` : ""}
            </option>
          ))}
        </Select>
      )}
    </section>
  );
}

const W = 184;
const H = 64;
const GAP_X = 56;
const GAP_Y = 14;
const TOP = 34;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
type View = { zoom: number; x: number; y: number };
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Every quest by arc, left to right, with an arrow from each quest to the ones that come after it.
 * Drag to move, scroll or pinch to zoom (or the − / + / Fit buttons). Choosing a quest lights up
 * everything that leads to it and follows from it and opens its panel; Open goes to the quest.
 */
export function QuestWebView({
  quests,
  dm = false,
  onOpen,
  renderDetail,
}: {
  quests: Quest[];
  dm?: boolean;
  onOpen: (id: string) => void;
  /** The quest's details for the panel (giver, summary, objectives), from the screen that knows the table. */
  renderDetail?: (quest: Quest) => ReactNode;
}) {
  const [onlyConnected, setOnlyConnected] = useState(true);
  const [picked, setPicked] = useState("");
  const shown = useMemo(() => quests.filter((q) => dm || !q.archived), [quests, dm]);
  const web = useMemo(() => questWeb(shown, { onlyConnected }), [shown, onlyConnected]);
  const lit = useMemo(() => {
    if (!picked) return undefined;
    return new Set([picked, ...questChain(shown, picked, "before"), ...questChain(shown, picked, "after")]);
  }, [picked, shown]);
  const pos = new Map(web.nodes.map((n) => [n.quest.id, { x: n.column * (W + GAP_X), y: TOP + n.row * (H + GAP_Y) }]));
  const width = Math.max(W, web.columns * (W + GAP_X) - GAP_X);
  const height = TOP + Math.max(1, web.rows) * (H + GAP_Y);
  const pickedQuest = shown.find((q) => q.id === picked && pos.has(q.id));
  const connectedCount = new Set(web.edges.flatMap((e) => [e.from, e.to])).size;

  // --- Zoom and pan ---
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ zoom: 1, x: 12, y: 12 });
  const fitted = useRef(false);
  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const zoom = clampZoom(Math.min((el.clientWidth - 24) / width, (el.clientHeight - 24) / height, 1));
    setView({ zoom, x: (el.clientWidth - width * zoom) / 2, y: 12 });
  }, [width, height]);
  useEffect(() => {
    // Fit once when the map first has quests, and again when the set of quests changes size.
    fitted.current = false;
  }, [web.nodes.length]);
  useLayoutEffect(() => {
    if (!fitted.current && web.nodes.length) {
      fitted.current = true;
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
  const centre = (id: string) => {
    const el = viewport.current;
    const p = pos.get(id);
    if (!el || !p) return;
    setView((v) => ({ ...v, x: el.clientWidth / 2 - (p.x + W / 2) * v.zoom, y: el.clientHeight / 3 - (p.y + H / 2) * v.zoom }));
  };
  // Wheel zoom needs a non-passive listener so the page doesn't scroll instead.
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
    // A press that moves less than 5 px is a tap, not a drag.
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
  // A drag that started on a card isn't a tap on it.
  const tap = (id: string) => {
    if (gesture.current.moved) return;
    setPicked(picked === id ? "" : id);
  };
  const choose = (id: string) => {
    setPicked(id);
    centre(id);
  };
  const connections = pickedQuest ? questConnections(shown, pickedQuest.id) : undefined;

  return (
    <section className="quest-web-view" aria-label="Quest connections">
      <div className="quest-web-toolbar">
        <label className="quest-web-toggle">
          <input type="checkbox" checked={onlyConnected} onChange={(e) => setOnlyConnected(e.target.checked)} /> Only connected quests
        </label>
        <span className="quest-muted">
          {web.edges.length} {web.edges.length === 1 ? "connection" : "connections"} between {connectedCount} quests
        </span>
      </div>
      {web.nodes.length === 0 ? (
        <p className="quest-empty">
          {dm
            ? "No connected quests yet. Add \"Comes after\" to a quest, or import a quest list with its prerequisites."
            : "No connected quests yet."}
        </p>
      ) : (
        <div className={cn("quest-web-frame", pickedQuest && "has-panel")}>
          <div
            ref={viewport}
            className="quest-web-viewport"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div className="quest-web" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
              {web.arcs.map((a) => (
                <div
                  key={a.arc || "none"}
                  className="quest-web-arc"
                  style={{ left: a.first * (W + GAP_X), width: (a.last - a.first + 1) * (W + GAP_X) - GAP_X }}
                >
                  {a.arc || "No arc"}
                </div>
              ))}
              <svg className="quest-web-lines" width={width} height={height} aria-hidden="true">
                <defs>
                  <marker id="quest-web-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
                  </marker>
                </defs>
                {web.edges.map((e) => {
                  const a = pos.get(e.from)!;
                  const b = pos.get(e.to)!;
                  const forward = b.x > a.x;
                  const x1 = forward ? a.x + W : a.x + W / 2;
                  const y1 = forward ? a.y + H / 2 : a.y + H;
                  const x2 = forward ? b.x : b.x + W / 2;
                  const y2 = forward ? b.y + H / 2 : b.y;
                  const bend = forward ? Math.max(24, (x2 - x1) / 2) : 0;
                  const d = forward
                    ? `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`
                    : `M${x1},${y1} C${x1 + 60},${y1 + 30} ${x2 + 60},${y2 - 30} ${x2},${y2}`;
                  const on = !lit || (lit.has(e.from) && lit.has(e.to));
                  return (
                    <path key={`${e.from}>${e.to}`} d={d} className={cn("quest-web-edge", lit && on && "lit", !on && "dim")} markerEnd="url(#quest-web-arrow)">
                      {dm && e.note ? <title>{e.note}</title> : null}
                    </path>
                  );
                })}
              </svg>
              {web.nodes.map((n) => {
                const p = pos.get(n.quest.id)!;
                return (
                  <button
                    key={n.quest.id}
                    type="button"
                    className={cn("quest-web-node", stateTone(n.quest, dm), picked === n.quest.id && "picked", lit && !lit.has(n.quest.id) && "dim")}
                    style={{ left: p.x, top: p.y, width: W, height: H }}
                    aria-pressed={picked === n.quest.id}
                    onClick={() => tap(n.quest.id)}
                    onDoubleClick={() => onOpen(n.quest.id)}
                  >
                    <strong>{n.quest.title}</strong>
                    <small>{[stateLabel(n.quest, dm), n.quest.category].filter(Boolean).join(" · ")}</small>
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
          {pickedQuest && connections && (
            <aside className="quest-web-panel" aria-label={`About ${pickedQuest.title}`}>
              <header>
                <span className={cn("quest-web-dot", stateTone(pickedQuest, dm))} aria-hidden="true" />
                <h3>{pickedQuest.title}</h3>
                <button type="button" className="quest-web-close" aria-label="Close the quest panel" onClick={() => setPicked("")}>
                  <X size={16} aria-hidden="true" />
                </button>
              </header>
              <p className="quest-muted">{[stateLabel(pickedQuest, dm), pickedQuest.category, pickedQuest.arc].filter(Boolean).join(" · ")}</p>
              {renderDetail?.(pickedQuest)}
              {(["before", "after"] as const).map((side) =>
                connections[side].length ? (
                  <div key={side} className="quest-connection-group">
                    <h4>{side === "before" ? "Comes after" : "Leads to"}</h4>
                    <ul>
                      {connections[side].map(({ quest: q, note }) => (
                        <li key={q.id}>
                          <button type="button" className="quest-connection" onClick={() => choose(q.id)}>
                            <span className={cn("quest-web-dot", stateTone(q, dm))} aria-hidden="true" />
                            <span>
                              <strong>{q.title}</strong>
                              {dm && note ? <small>{note}</small> : null}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
              <Button onClick={() => onOpen(pickedQuest.id)}>Open {pickedQuest.title}</Button>
            </aside>
          )}
        </div>
      )}
      <p className="quest-muted">Drag to move and scroll or pinch to zoom. Choose a quest to light up its chain and see its details.</p>
    </section>
  );
}
