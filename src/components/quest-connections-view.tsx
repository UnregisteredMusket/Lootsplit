/**
 * Quest connections (docs/QUESTS.md "Connections"): the Connections section on a quest, its editor
 * for the DM, and the connections view that lays every quest out by arc with arrows from each
 * quest to the ones that come after it. A player's quests are the projection, so they see links
 * only between quests they know, and never the DM's notes on them.
 */
import { useMemo, useState } from "react";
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

/**
 * Every quest by arc, left to right, with an arrow from each quest to the ones that come after it.
 * Choosing a quest highlights everything that leads to it and follows from it; Open goes to it.
 */
export function QuestWebView({ quests, dm = false, onOpen }: { quests: Quest[]; dm?: boolean; onOpen: (id: string) => void }) {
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
  const pickedQuest = shown.find((q) => q.id === picked);
  const connectedCount = new Set(web.edges.flatMap((e) => [e.from, e.to])).size;
  return (
    <section className="quest-web-view" aria-label="Quest connections">
      <div className="quest-web-toolbar">
        <label className="quest-web-toggle">
          <input type="checkbox" checked={onlyConnected} onChange={(e) => setOnlyConnected(e.target.checked)} /> Only connected quests
        </label>
        <span className="quest-muted">
          {web.edges.length} {web.edges.length === 1 ? "connection" : "connections"} between {connectedCount} quests
        </span>
        {pickedQuest && (
          <Button variant="secondary" onClick={() => onOpen(pickedQuest.id)}>
            Open {pickedQuest.title}
          </Button>
        )}
      </div>
      {web.nodes.length === 0 ? (
        <p className="quest-empty">
          {dm
            ? "No connected quests yet. Add \"Comes after\" to a quest, or import a quest list with its prerequisites."
            : "No connected quests yet."}
        </p>
      ) : (
        <div className="quest-web-scroll">
          <div className="quest-web" style={{ width, height }}>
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
                  onClick={() => setPicked(picked === n.quest.id ? "" : n.quest.id)}
                  onDoubleClick={() => onOpen(n.quest.id)}
                >
                  <strong>{n.quest.title}</strong>
                  <small>{[stateLabel(n.quest, dm), n.quest.category].filter(Boolean).join(" · ")}</small>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <p className="quest-muted">Choose a quest to light up what leads to it and what follows; Open goes to it.</p>
    </section>
  );
}
