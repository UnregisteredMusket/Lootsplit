/**
 * Quest connections (docs/QUESTS.md "Connections"): which quests come before and after a quest,
 * and the layout of the connections view. Pure helpers over the quests this seat already has (a
 * player's quests are the projection: links only between quests they know, without the DM's notes).
 */
import type { Quest } from "./quests-schema.ts";

export type QuestLink = { quest: Quest; note?: string };

/** The quests a quest comes after and the ones that come after it (links to missing quests are skipped). */
export function questConnections(quests: readonly Quest[], id: string) {
  const byId = new Map(quests.map((q) => [q.id, q]));
  const self = byId.get(id);
  const before: QuestLink[] = (self?.after ?? []).flatMap((a) => {
    const quest = byId.get(a.questId);
    return quest ? [{ quest, ...(a.note ? { note: a.note } : {}) }] : [];
  });
  const after: QuestLink[] = quests.flatMap((q) => {
    const link = q.after?.find((a) => a.questId === id);
    return link && q.id !== id ? [{ quest: q, ...(link.note ? { note: link.note } : {}) }] : [];
  });
  return { before, after };
}

/** Every quest reachable backwards (`before`) or forwards (`after`) from a quest, without itself. */
export function questChain(quests: readonly Quest[], id: string, direction: "before" | "after") {
  const edges = new Map<string, string[]>();
  const ids = new Set(quests.map((q) => q.id));
  for (const q of quests)
    for (const a of q.after ?? []) {
      if (!ids.has(a.questId)) continue;
      const [from, to] = direction === "before" ? [q.id, a.questId] : [a.questId, q.id];
      edges.set(from, [...(edges.get(from) ?? []), to]);
    }
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    for (const next of edges.get(queue.shift()!) ?? [])
      if (!seen.has(next) && next !== id) {
        seen.add(next);
        queue.push(next);
      }
  }
  return seen;
}

export const NO_ARC = "";

export type WebNode = { quest: Quest; arc: string; column: number; row: number };
export type WebEdge = { from: string; to: string; note?: string };
export type QuestWeb = {
  nodes: WebNode[];
  edges: WebEdge[];
  /** Arcs left to right with the columns each one spans. */
  arcs: { arc: string; first: number; last: number }[];
  columns: number;
  rows: number;
};

/**
 * Lays quests out for the connections view: one block of columns per arc, in the order arcs first
 * appear (oldest quest first, so an imported index keeps its order). Inside an arc, a quest that
 * comes after another quest of the same arc moves one column right. Rows are ordered to keep
 * connected quests level with each other (a few barycentre sweeps).
 */
export function questWeb(input: readonly Quest[], options: { onlyConnected?: boolean } = {}): QuestWeb {
  const ids = new Set(input.map((q) => q.id));
  const edges: WebEdge[] = input.flatMap((q) =>
    (q.after ?? [])
      .filter((a) => ids.has(a.questId) && a.questId !== q.id)
      .map((a) => ({ from: a.questId, to: q.id, ...(a.note ? { note: a.note } : {}) })),
  );
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  const quests = [...input]
    .filter((q) => !options.onlyConnected || linked.has(q.id))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const shown = new Set(quests.map((q) => q.id));
  const visibleEdges = edges.filter((e) => shown.has(e.from) && shown.has(e.to));
  const arcOf = (q: Quest) => q.arc?.trim() || NO_ARC;
  const arcOrder: string[] = [];
  for (const q of quests) if (arcOf(q) !== NO_ARC && !arcOrder.includes(arcOf(q))) arcOrder.push(arcOf(q));
  if (quests.some((q) => arcOf(q) === NO_ARC)) arcOrder.push(NO_ARC);
  const byId = new Map(quests.map((q) => [q.id, q]));
  // Column inside the arc: the longest chain of same-arc predecessors (cycles are cut).
  const local = new Map<string, number>();
  const depth = (id: string, path: Set<string>): number => {
    if (local.has(id)) return local.get(id)!;
    if (path.has(id)) return 0;
    path.add(id);
    const q = byId.get(id)!;
    let d = 0;
    for (const e of visibleEdges)
      if (e.to === id && arcOf(byId.get(e.from)!) === arcOf(q)) d = Math.max(d, depth(e.from, path) + 1);
    path.delete(id);
    local.set(id, d);
    return d;
  };
  for (const q of quests) depth(q.id, new Set());
  const arcs: QuestWeb["arcs"] = [];
  let next = 0;
  for (const arc of arcOrder) {
    const width = Math.max(0, ...quests.filter((q) => arcOf(q) === arc).map((q) => local.get(q.id)!)) + 1;
    arcs.push({ arc, first: next, last: next + width - 1 });
    next += width;
  }
  const columnOf = new Map(
    quests.map((q) => [q.id, arcs.find((a) => a.arc === arcOf(q))!.first + local.get(q.id)!]),
  );
  // Rows: start in document order, then sweep by the average row of linked quests.
  const columns: string[][] = Array.from({ length: next }, () => []);
  for (const q of quests) columns[columnOf.get(q.id)!]!.push(q.id);
  const rowOf = new Map<string, number>();
  const place = () => columns.forEach((c) => c.forEach((id, i) => rowOf.set(id, i)));
  place();
  const neighbours = (id: string, side: "from" | "to") =>
    visibleEdges.filter((e) => (side === "from" ? e.to === id : e.from === id)).map((e) => (side === "from" ? e.from : e.to));
  for (let sweep = 0; sweep < 8; sweep++) {
    const side = sweep % 2 === 0 ? "from" : "to";
    for (const column of columns) {
      const weight = (id: string) => {
        const n = neighbours(id, side);
        return n.length ? n.reduce((s, x) => s + rowOf.get(x)!, 0) / n.length : rowOf.get(id)!;
      };
      const weights = new Map(column.map((id) => [id, weight(id)]));
      column.sort((a, b) => weights.get(a)! - weights.get(b)! || rowOf.get(a)! - rowOf.get(b)!);
    }
    place();
  }
  return {
    nodes: quests.map((q) => ({ quest: q, arc: arcOf(q), column: columnOf.get(q.id)!, row: rowOf.get(q.id)! })),
    edges: visibleEdges,
    arcs,
    columns: next,
    rows: Math.max(0, ...columns.map((c) => c.length)),
  };
}
