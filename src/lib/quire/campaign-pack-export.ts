/**
 * Export a whole campaign as resource packs (owner, 2026-12-08: "export campaign data in its
 * entirety … in a way that's able to be imported as a campaign resource pack").
 *
 * Every record of the DM's table becomes a resource-pack entry another campaign can import:
 * places as `location` entries (same region/city/town/area tree), shops as `shop` and NPCs as `npc`
 * entries under their place, catalog goods as `item` entries, and everything else (characters,
 * party funds, quests, journal entries, sessions, the activity ledger, maps, encounters, factions,
 * properties, ships, settings…) as `reference` entries written out as readable text. Nothing is
 * left out: any part of the table without its own section is written under "Campaign data".
 * Pictures (portraits, map images) are not packed; the text says where one was.
 *
 * A pack holds at most 1,500 entries and 1.5 MB, so a large campaign is split into parts. Places,
 * shops and NPCs stay in the first parts together (an entry's place must be in its own pack); a
 * link to an entry in another part is kept as text. Resource packs the campaign already holds are
 * added to the bundle unchanged. Importing a pack adds DM-only references; it never adds money,
 * stock, inventory or accounts (resource-packs.ts).
 */
import { formatCopper } from "./money.ts";
import { canReadNote } from "./chat-visibility.ts";
import { resourcePackSchema, type ResourceEntry, type ResourcePack } from "./resource-packs.ts";
import type { CloudTable } from "./cloud.ts";
import type { Journal } from "./journal.ts";
import type { CatalogItem, Lexeme } from "./types.ts";

export const CAMPAIGN_BUNDLE_FORMAT = "lootsplit.resource-pack-bundle";
export type ResourcePackBundle = { format: typeof CAMPAIGN_BUNDLE_FORMAT; version: 1; title: string; exportedAt: string; packs: ResourcePack[] };
/** Entries and bytes per part, under the import limits (1,500 entries, 1.5 MB). */
const PART_ENTRIES = 1400;
const PART_BYTES = 1_350_000;
const TEXT = 14000;

export type CampaignExportInput = {
  name: string;
  exportedAt: number;
  table: CloudTable;
  catalog?: readonly CatalogItem[];
  lexicon?: readonly Lexeme[];
  /** Encounters with their saved bodies (combatants, loot). */
  encounters?: readonly { id: string; name: string; status: string; body?: unknown }[];
  /** Parts that could not be read for this export (named in the overview, never silently missing). */
  missing?: readonly string[];
};

type Draft = {
  id: string;
  kind: ResourceEntry["kind"];
  name: string;
  text: string;
  tags: string[];
  /** Places, shops and NPCs: kept together with the place tree. */
  placed?: boolean;
  parentId?: string | null;
  /** The parent's name, written into the text when the parent is in another part. */
  parentName?: string;
  locationKind?: "region" | "city" | "town" | "area";
  related?: string[];
  item?: { category: string; rarity: string; baseCopper: number | null };
};

const human = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
const isCoins = (v: unknown): v is Record<"cp" | "sp" | "ep" | "gp" | "pp", number> =>
  !!v && typeof v === "object" && ["cp", "sp", "gp"].every((k) => typeof (v as Record<string, unknown>)[k] === "number");
const coinText = (c: Record<string, number>) =>
  (["pp", "gp", "ep", "sp", "cp"] as const)
    .filter((k) => c[k])
    .map((k) => `${c[k]} ${k}`)
    .join(" ") || "0 cp";
const date = (ms: unknown) => (typeof ms === "number" && ms > 1e11 ? new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC" : String(ms));

/**
 * Readable text for any stored value: "Label: value" lines, nested lists indented, IDs that name a
 * known record replaced by that record's name, copper amounts and coins as money, dates as dates,
 * pictures noted instead of copied. Nothing stored is skipped except bare internal IDs.
 */
export function describe(value: unknown, names: ReadonlyMap<string, string>, depth = 0): string {
  const pad = "  ".repeat(depth);
  const scalar = (key: string, v: unknown): string => {
    if (typeof v === "string") {
      if (v.startsWith("data:")) return "[picture, not included in the pack]";
      if (/^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?|$)/i.test(v)) return `[picture: ${v}]`;
      if (/Ids?$/.test(key) && names.has(v)) return names.get(v)!;
      return v;
    }
    if (typeof v === "number") {
      if (/copper|Copper|price|Price/.test(key) && Number.isSafeInteger(v)) return formatCopper(v);
      if (/(^at$|At$|^date$|Date$|edAt$|Until$)/.test(key)) return date(v);
      return String(v);
    }
    return String(v);
  };
  if (value === null || value === undefined || value === "") return "";
  if (typeof value !== "object") return scalar("", value);
  if (isCoins(value)) return coinText(value as Record<string, number>);
  if (Array.isArray(value)) {
    if (!value.length) return "";
    if (value.every((v) => typeof v !== "object" || v === null))
      return value.map((v) => scalar("Ids", v)).filter(Boolean).join(", ");
    return value
      .map((v) => {
        const body = describe(v, names, depth + 1).trimStart();
        return body ? `${pad}- ${body}` : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  const lines: string[] = [];
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    if (key === "id" || key === "revision" || key === "seq") continue;
    // Who is behind a seat or account (barter attempts, votes): never in a portable pack.
    if (PRIVATE_KEYS.has(key)) continue;
    if (typeof v === "object" && !isCoins(v)) {
      const body = describe(v, names, depth + 1);
      if (!body) continue;
      lines.push(Array.isArray(v) && body.startsWith(`${"  ".repeat(depth + 1)}- `) ? `${pad}${human(key)}:\n${body}` : body.includes("\n") ? `${pad}${human(key)}:\n${body}` : `${pad}${human(key)}: ${body.trim()}`);
      continue;
    }
    const keyName = /Ids?$/.test(key) && typeof v === "string" && names.has(v) ? human(key.replace(/Ids?$/, "")) : human(key);
    lines.push(`${pad}${keyName}: ${isCoins(v) ? coinText(v as Record<string, number>) : scalar(key, v)}`);
  }
  return lines.join("\n");
}

const PRIVATE_KEYS = new Set(["account", "seatId", "seatIds", "userId", "ownerId", "token", "reinvited"]);

const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "campaign";
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

/** The campaign as a bundle of resource packs (one or more parts, plus the packs it already holds). */
export function campaignResourcePacks(input: CampaignExportInput): ResourcePackBundle {
  const { table, name } = input;
  const j: Journal = table.journal ?? ({} as Journal);
  const world = j.world;
  const market = j.market;
  const names = new Map<string, string>();
  const add = (id: unknown, label: unknown) => typeof id === "string" && typeof label === "string" && label && !names.has(id) && names.set(id, label);
  for (const l of market?.locations ?? []) add(l.id, l.name);
  for (const p of table.purses) add(p.id, p.name);
  for (const s of table.shops) add(s.id, s.name);
  for (const n of world?.npcs ?? []) add(n.id, n.name);
  for (const m of world?.maps ?? []) add(m.id, m.name);
  for (const q of j.quests?.quests ?? []) add(q.id, q.title);
  for (const c of input.catalog ?? []) add(c.id, c.name);
  for (const s of j.sessions ?? []) add(s.id, s.name);
  for (const f of (j.factions as { factions?: { id: string; name: string }[] } | undefined)?.factions ?? []) add(f.id, f.name);
  const say = (v: unknown) => describe(v, names);
  const drafts: Draft[] = [];
  const entryId = new Map<string, string>();
  const push = (d: Draft, sourceId?: string) => {
    if (d.parentId) d = { ...d, parentName: names.get(d.parentId) };
    // Links are kept as names in the text too, so a link to another part still reads.
    const linked = (d.related ?? []).map((r) => names.get(r)).filter(Boolean);
    if (linked.length) d = { ...d, text: `${d.text}\n\nConnected: ${linked.join(", ")}` };
    let id = d.id.slice(0, 110);
    for (let n = 2; drafts.some((x) => x.id === id); n++) id = `${d.id.slice(0, 104)}-${n}`;
    drafts.push({ ...d, id });
    if (sourceId) entryId.set(sourceId, id);
    return id;
  };
  const holdingsOf = (purseId: string) =>
    table.holdings
      .filter((h) => h.purseId === purseId)
      .map((h) => `- ${say(h).split("\n").join("; ")}`)
      .join("\n");

  // --- Overview ---
  const reports = j.reports ?? [];
  push({
    id: "overview",
    kind: "reference",
    name: clip(`${name}: campaign overview`, 120),
    tags: ["campaign export", "overview"],
    text: [
      `Campaign: ${name}`,
      `Exported: ${date(input.exportedAt)}`,
      `Places: ${market?.locations.length ?? 0} · Shops: ${table.shops.length} · NPCs: ${world?.npcs.length ?? 0} · Characters and funds: ${table.purses.length} · Quests: ${j.quests?.quests.length ?? 0} · Journal entries: ${j.entries?.length ?? 0} · Sessions: ${j.sessions?.length ?? 0} · Activity lines: ${table.ledger.length} · Maps: ${world?.maps.length ?? 0} · Catalog goods: ${input.catalog?.length ?? 0} · Encounters: ${input.encounters?.length ?? 0}`,
      market?.currentLocationId ? `The party is at: ${names.get(market.currentLocationId) ?? market.currentLocationId}` : "",
      table.realm ? `Realm settings:\n${say(table.realm)}` : "",
      reports.length
        ? `Archived sessions (their full snapshots are earlier copies of this campaign and stay in its backups):\n${reports.map((r) => `- ${r.name}, ${date(r.at)}`).join("\n")}`
        : "",
      input.missing?.length ? `Not included because they could not be read: ${input.missing.join("; ")}` : "",
      "Pictures (portraits, map images, shop images) are not included in resource packs.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  });

  // --- Places, shops and NPCs (kept together) ---
  const settlements = (j.settlements as { profiles?: Record<string, unknown> } | undefined)?.profiles ?? {};
  for (const l of market?.locations ?? [])
    push(
      {
        id: `place-${l.id}`,
        // A room (protocol 39) has no resource-pack location kind: it is a place reference linked
        // to the place it is inside.
        ...(l.kind === "room"
          ? { kind: "reference" as const, related: l.parentId ? [l.parentId] : [] }
          : { kind: "location" as const, locationKind: l.kind, parentId: l.parentId }),
        name: clip(l.name, 120),
        placed: true,
        tags: ["place", l.kind, ...(market?.currentLocationId === l.id ? ["party is here"] : [])],
        text: [l.kind === "room" && l.parentId ? `Inside: ${names.get(l.parentId) ?? ""}` : "", l.description, say({ ...l, name: undefined, kind: undefined, parentId: undefined, description: undefined }), settlements[l.id] ? `Settlement:\n${say(settlements[l.id])}` : ""].filter(Boolean).join("\n\n"),
      },
      l.id,
    );
  for (const s of table.shops) {
    const stock = table.stock.filter((x) => x.shopId === s.id);
    push(
      {
        id: `shop-${s.id}`,
        kind: "shop",
        name: clip(s.name, 120),
        placed: true,
        parentId: s.locationId ?? null,
        tags: ["shop", ...(s.blackMarket ? ["black market"] : []), ...(s.closed ? ["closed"] : [])],
        text: [
          say({ ...s, name: undefined, locationId: undefined }),
          stock.length ? `Stock:\n${stock.map((x) => `- ${x.name}: ${x.quantity === null ? "unlimited" : x.quantity} at ${formatCopper(x.copper)}${x.notes ? ` (${x.notes})` : ""}`).join("\n")}` : "Stock: none",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
      s.id,
    );
  }
  for (const n of world?.npcs ?? []) {
    const purse = table.purses.find((p) => p.id === n.id);
    const held = holdingsOf(n.id);
    push(
      {
        id: `npc-${n.id}`,
        kind: "npc",
        name: clip(n.name, 120),
        placed: true,
        parentId: n.locationId ?? null,
        tags: ["npc", ...(n.visible ? [] : ["hidden from players"]), ...((n as { tags?: string[] }).tags ?? [])].slice(0, 30),
        text: [
          n.description,
          say({ ...n, name: undefined, description: undefined, locationId: undefined }),
          purse ? `Account:\n${say({ ...purse, name: undefined, kind: undefined })}` : "",
          held ? `Holdings:\n${held}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
      n.id,
    );
  }

  // --- Characters and funds ---
  const npcIds = new Set((world?.npcs ?? []).map((n) => n.id));
  for (const p of table.purses.filter((p) => !npcIds.has(p.id))) {
    const sheet = table.sheets.find((s) => (s as { purseId?: string }).purseId === p.id);
    const held = holdingsOf(p.id);
    const ledger = table.ledger.filter((l) => l.purseId === p.id).length;
    push(
      {
        id: `${p.kind}-${p.id}`,
        kind: "reference",
        name: clip(p.kind === "party" ? `${p.name} (party fund)` : `${p.name} (character)`, 120),
        tags: [p.kind === "party" ? "party fund" : "character", ...(p.control === "npc" ? ["npc controlled"] : [])],
        text: [
          say({ ...p, name: undefined, rolls: p.rolls?.length ? `${p.rolls.length} saved rolls` : undefined, editBaseline: undefined }),
          sheet ? `Character sheet:\n${say(sheet)}` : "",
          held ? `Holdings:\n${held}` : "Holdings: none",
          ledger ? `Activity lines: ${ledger} (see Activity)` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
      p.id,
    );
  }

  // --- Catalog goods and names ---
  for (const c of input.catalog ?? [])
    push(
      {
        id: `item-${c.id}`,
        kind: "item",
        name: clip(c.name, 120),
        tags: ["catalog", c.category, ...(c.service ? ["service"] : [])],
        item: { category: c.category, rarity: c.rarity, baseCopper: Number.isSafeInteger(c.baseCopper) ? c.baseCopper : null },
        text: [c.notes, say({ origin: c.origin, service: c.service || undefined, generator: c.generator === false ? "Not used in generators" : undefined })].filter(Boolean).join("\n\n"),
      },
      c.id,
    );
  const lexicon = input.lexicon ?? [];
  if (lexicon.length) {
    const groups = new Map<string, Lexeme[]>();
    for (const l of lexicon) groups.set(`${l.list ?? "Names"} · ${l.kind}`, [...(groups.get(`${l.list ?? "Names"} · ${l.kind}`) ?? []), l]);
    for (const [label, rows] of groups)
      push({ id: `names-${slug(label)}`, kind: "reference", name: clip(`Names: ${label}`, 120), tags: ["names"], text: rows.map((l) => `- ${l.name}${l.notes ? `: ${l.notes}` : ""}`).join("\n") });
  }

  // --- Quests ---
  for (const q of j.quests?.quests ?? [])
    push(
      {
        id: `quest-${q.id}`,
        kind: "reference",
        name: clip(`Quest: ${q.title}`, 120),
        tags: ["quest", q.status, ...(q.category ? [q.category] : []), ...(q.arc ? [q.arc] : []), ...(q.audience.kind === "none" ? ["draft"] : [])].slice(0, 30),
        related: [q.giverNpcId, ...(q.otherGiverNpcIds ?? []), ...q.locationIds].filter(Boolean) as string[],
        text: say({ ...q, title: undefined }),
      },
      q.id,
    );

  // --- Journal entries and sessions ---
  // A player's private notes and player-to-player messages: the DM's own screens never show them
  // (journal-notes, canReadNote), so neither does the export, even from a device that holds them.
  for (const e of (j.entries ?? []).filter((e) => e.visibility !== "player"))
    push({
      id: `entry-${e.id}`,
      kind: "reference",
      name: clip(`Journal: ${e.title || date(e.at)}`, 120),
      tags: ["journal", e.visibility],
      text: [`${date(e.at)} · by ${names.get(e.authorId) ?? names.get(e.purseId) ?? "the table"} · visible to ${e.visibility}`, e.text, say({ ...e, title: undefined, text: undefined, at: undefined, authorId: undefined, visibility: undefined })].filter(Boolean).join("\n\n"),
    });
  for (const s of j.sessions ?? [])
    push({
      id: `session-${s.id}`,
      kind: "reference",
      name: clip(`Session: ${s.name}`, 120),
      tags: ["session"],
      text: say({ ...s, startLedgerIds: s.startLedgerIds ? `${s.startLedgerIds.length} lines` : undefined, endLedgerIds: s.endLedgerIds ? `${s.endLedgerIds.length} lines` : undefined }),
    });

  // --- Activity: every ledger line, oldest first, in parts ---
  const ledger = [...table.ledger].sort((a, b) => a.at - b.at);
  if (ledger.length) {
    let chunk: string[] = [];
    let size = 0;
    let part = 1;
    const flush = () => {
      if (!chunk.length) return;
      push({ id: `activity-${part}`, kind: "reference", name: `Activity, part ${part}`, tags: ["activity", "ledger"], text: chunk.join("\n") });
      part++;
      chunk = [];
      size = 0;
    };
    for (const l of ledger) {
      const line = `${date(l.at)} · ${names.get(l.purseId) ?? l.purseId} · ${l.copper >= 0 ? "+" : "−"}${formatCopper(Math.abs(l.copper))} · ${l.summary}${l.shopId ? ` · ${names.get(l.shopId) ?? l.shopId}` : ""}${l.transactionType ? ` · ${l.transactionType}` : ""}`;
      if (size + line.length + 1 > TEXT - 200) flush();
      chunk.push(line);
      size += line.length + 1;
    }
    flush();
  }

  // --- Maps ---
  for (const m of world?.maps ?? [])
    push(
      {
        id: `map-${m.id}`,
        kind: "reference",
        name: clip(`Map: ${m.name}`, 120),
        tags: ["map", ...(m.visible ? [] : ["hidden from players"])],
        related: m.locationId ? [m.locationId] : [],
        text: say({ ...m, name: undefined }),
      },
      m.id,
    );

  // --- Encounters ---
  for (const e of input.encounters ?? [])
    push({ id: `encounter-${e.id}`, kind: "reference", name: clip(`Encounter: ${e.name}`, 120), tags: ["encounter", e.status], text: [`Status: ${e.status}`, say(e.body)].filter(Boolean).join("\n\n") });

  // --- Everything else, so nothing is left out ---
  const covered = new Set(["market", "quests", "entries", "sessions", "reports", "resourceLibrary"]);
  const rest: [string, unknown][] = [
    ...Object.entries(j).filter(([k]) => !covered.has(k) && k !== "world"),
    ...Object.entries(world ?? {}).filter(([k]) => !["npcs", "maps"].includes(k)).map(([k, v]) => [`world ${k}`, v] as [string, unknown]),
    ["listings", table.listings],
    ["loan requests", table.loans],
    ["table notes", table.notes.filter((n) => canReadNote(n, { role: "dm", purseIds: [] }))],
    ["handouts", table.handouts],
  ];
  for (const [key, value] of rest) {
    const text = say(value);
    if (text.trim()) push({ id: `data-${slug(key)}`, kind: "reference", name: clip(`Campaign data: ${human(key)}`, 120), tags: ["campaign data"], text });
  }

  return { format: CAMPAIGN_BUNDLE_FORMAT, version: 1, title: `${name}: campaign export`, exportedAt: new Date(input.exportedAt).toISOString(), packs: [...partition(drafts, entryId, input), ...(j.resourceLibrary?.packs ?? [])] };
}

/** Long text split into continued entries; parts by count and size; links and parents checked per part. */
function partition(drafts: Draft[], entryId: ReadonlyMap<string, string>, input: CampaignExportInput): ResourcePack[] {
  const stamp = new Date(input.exportedAt).toISOString().replace(/[-:]/g, "").slice(0, 15);
  const base = `campaign-${slug(input.name)}-${stamp}`.slice(0, 100);
  const source = [{ book: clip(`Campaign export: ${input.name}`, 200), pdfPage: 1, printedPage: null }];
  // Continued text: "Name (continued 2)" entries right after the first.
  const split: Draft[] = [];
  for (const d of drafts) {
    if (d.text.length <= TEXT) {
      split.push(d);
      continue;
    }
    const pieces: string[] = [];
    let rest = d.text;
    while (rest.length > TEXT) {
      const at = Math.max(rest.lastIndexOf("\n", TEXT - 20), TEXT / 2);
      pieces.push(rest.slice(0, at));
      rest = rest.slice(at).replace(/^\n/, "");
    }
    pieces.push(rest);
    split.push({ ...d, text: `${pieces[0]}\n\n(Continued in ${pieces.length - 1} more ${pieces.length === 2 ? "entry" : "entries"}.)` });
    pieces.slice(1).forEach((text, i) =>
      split.push({ id: `${d.id.slice(0, 100)}-more-${i + 2}`, kind: "reference", name: clip(`${d.name} (continued ${i + 2})`, 120), tags: [...d.tags.slice(0, 29), "continued"], text, related: [] , continues: d.id } as Draft & { continues: string }),
    );
  }
  // Places first (parents before children), then their shops and NPCs, then the rest.
  const placed = split.filter((d) => d.placed);
  const other = split.filter((d) => !d.placed);
  const parts: Draft[][] = [];
  let current: Draft[] = [];
  let bytes = 0;
  const close = () => {
    if (current.length) parts.push(current);
    current = [];
    bytes = 0;
  };
  for (const d of [...placed, ...other]) {
    const size = JSON.stringify(d).length + 400;
    if (current.length >= PART_ENTRIES || bytes + size > PART_BYTES) close();
    current.push(d);
    bytes += size;
  }
  close();
  return parts.map((part, index) => {
    const here = new Set(part.map((d) => d.id));
    const inPack = (sourceId: string | null | undefined) => {
      const id = sourceId ? entryId.get(sourceId) : undefined;
      return id && here.has(id) ? id : undefined;
    };
    const kindOf = new Map(part.map((d) => [d.id, d]));
    const entries: ResourceEntry[] = part.map((d) => {
      const common = { id: d.id, name: d.name, sources: source, warnings: [] as string[], tags: d.tags.map((t) => clip(t, 80)).slice(0, 30) };
      const related = [
        ...new Set([...(d.related ?? []).map((r) => inPack(r)).filter((x): x is string => !!x && x !== d.id), ...("continues" in d && here.has((d as { continues: string }).continues) ? [(d as { continues: string }).continues] : [])]),
      ].slice(0, 50);
      let text = d.text;
      const rel = related.length ? { relatedIds: related } : {};
      if (d.kind === "location") {
        const parent = inPack(d.parentId);
        const locationKind = d.locationKind!;
        // A place whose parent is in another part (or the wrong kind) keeps its place in its text.
        const parentDraft = parent ? kindOf.get(parent) : undefined;
        const fits =
          locationKind === "region" ? !parent : locationKind === "area" ? parentDraft?.kind === "location" && ["city", "town"].includes(parentDraft.locationKind!) : parentDraft?.kind === "location" && parentDraft.locationKind === "region";
        if (!fits) {
          if (d.parentName) text = clip(`Inside: ${d.parentName}\n\n${text}`, TEXT);
          return { ...common, ...rel, kind: "reference" as const, text, tags: [...common.tags.slice(0, 29), "place"] };
        }
        return { ...common, ...rel, kind: "location" as const, locationKind, parentId: parent ?? null, text };
      }
      if (d.kind === "shop" || d.kind === "npc") {
        const parent = inPack(d.parentId);
        const ok = parent && kindOf.get(parent)?.kind === "location";
        return { ...common, ...rel, kind: d.kind, parentId: ok ? parent! : null, text };
      }
      if (d.kind === "item") return { ...common, ...rel, kind: "item" as const, category: clip(d.item!.category, 80), rarity: clip(d.item!.rarity, 80), baseCopper: d.item!.baseCopper, text };
      return { ...common, ...rel, kind: "reference" as const, text };
    });
    const pack = {
      format: "lootsplit.resource-pack" as const,
      version: 1 as const,
      id: parts.length > 1 ? `${base}-part-${index + 1}` : base,
      revision: new Date(input.exportedAt).toISOString(),
      title: clip(parts.length > 1 ? `${input.name}: campaign export, part ${index + 1} of ${parts.length}` : `${input.name}: campaign export`, 200),
      description: clip(
        `Everything in the campaign ${input.name} on ${new Date(input.exportedAt).toISOString().slice(0, 10)}: places, shops, NPCs, characters, funds, catalog goods, quests, journal entries, sessions, activity, maps, encounters and every other record, as DM references.${parts.length > 1 ? ` Part ${index + 1} of ${parts.length}; import every part.` : ""}`,
        4000,
      ),
      attribution: clip(`Exported from Lootsplitter by the campaign's DM. Pictures are not included.`, 4000),
      entries,
    };
    return resourcePackSchema.parse(pack);
  });
}

/** A bundle file (several packs) or one pack, read for import. */
export function readPackFile(text: string): ResourcePack[] {
  const raw = JSON.parse(text) as { format?: string; packs?: unknown[] };
  if (raw?.format === CAMPAIGN_BUNDLE_FORMAT) {
    if (!Array.isArray(raw.packs) || !raw.packs.length || raw.packs.length > 100) throw Error("This bundle holds no resource packs, or more than 100.");
    return raw.packs.map((p, i) => {
      const result = resourcePackSchema.safeParse(p);
      if (!result.success) throw Error(`Pack ${i + 1}: ${result.error.issues.slice(0, 3).map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`);
      if (new TextEncoder().encode(JSON.stringify(p)).length > 1_500_000) throw Error(`Pack ${i + 1} is over 1.5 MB.`);
      return result.data;
    });
  }
  return [resourcePackSchema.parse(raw)];
}

/** "Saltmere campaign 2026-12-08.json" */
export const campaignExportName = (name: string, at: number) => `${(name.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim() || "Campaign").slice(0, 60)} resource pack ${new Date(at).toISOString().slice(0, 10)}.json`;
