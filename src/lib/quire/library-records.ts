import { canReadCharacter, characterPosition, characterLocation } from "./character-position.ts";
import type { CloudSeat, CloudTable } from "./cloud.ts";
import type { CatalogItem, Lexeme } from "./types.ts";
import { readMarketLocations, locationLabel } from "./shop-locations.ts";
import { readWorld } from "./world-schema.ts";
import { npcAvailableHere, shopVisible } from "./world.ts";
import { groupPlace, resolveGroup, seatGroups } from "./party-groups.ts";
import { formatCopper } from "./money.ts";
import { missingCreatureFields } from "./resource-packs.ts";
import { canAccessEstate } from "./estate.ts";
import { readEstate } from "./estate-schema.ts";
import { questReadable, questsOf } from "./quests.ts";
import type { MapRecordReference } from "./connected-maps-schema.ts";

export type LibraryRecord = {
  key: string;
  name: string;
  kind: string;
  description: string;
  image?: string;
  fields: [string, string][];
  links: { name: string; href: string }[];
  warnings?: string[];
  /** Other entries this one points to (its place, its giver…), by key. Only entries this seat can read. */
  relations: { key: string; label: string }[];
  /** The place it belongs to, for "In a place" and sorting by place. */
  locationId?: string;
  /** "Show on map": the record the map can open. */
  mapRecord?: MapRecordReference;
};
export const libraryRecordKey = (...parts: string[]) => `record:${JSON.stringify(parts)}`;
export const libraryRecordHref = (...parts: string[]) =>
  `/library?record=${encodeURIComponent(libraryRecordKey(...parts))}#records`;
export const searchLibraryRecords = (records: LibraryRecord[], query: string, kind = "") => {
  const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  return records.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      terms.every((term) =>
        normalize(
          `${r.name} ${r.kind} ${r.description} ${r.fields.map(([k, v]) => `${k} ${v}`).join(" ")}`,
        ).includes(term),
      ),
  );
};

/** References existing records; does not copy data, change visibility or mutate campaign state. */
export function libraryRecords(
  table: Pick<CloudTable, "journal" | "purses" | "holdings" | "shops">,
  seat: Pick<CloudSeat, "role" | "purseIds">,
  catalog: CatalogItem[] = [],
  lexicon: Lexeme[] = [],
): LibraryRecord[] {
  const dm = seat.role === "dm",
    market = readMarketLocations(table.journal?.market),
    world = readWorld(table.journal?.world);
  const location = (id?: string | null): [string, string][] =>
    id ? [["Location", locationLabel(market, id)]] : [];
  const records: LibraryRecord[] = market.locations.map((l) => ({
    key: libraryRecordKey("location", l.id),
    name: l.name,
    kind: "Location",
    description: l.description ?? "",
    image: l.image,
    fields: [["Type", l.kind], ...location(l.id)],
    relations: l.parentId ? [{ key: libraryRecordKey("location", l.parentId), label: "Inside" }] : [],
    locationId: l.id,
    mapRecord: { kind: "location", id: l.id },
    links: l.parentId
      ? [
          {
            name: `Parent: ${locationLabel(market, l.parentId)}`,
            href: libraryRecordHref("location", l.parentId),
          },
        ]
      : [],
  }));
  const npcLocation = (id: string, fallback: string) => {
    const s=world.characterPositions.find(s=>s.purseId===id);
    return s ? s.inParty ? groupPlace(table, resolveGroup(table, s.groupId)).locationId : s.locationId : fallback;
  };
  const groups = seatGroups(table, seat);
  for (const n of world.npcs.filter((n) => dm || npcAvailableHere(n, table, groups)))
    records.push({
      key: libraryRecordKey("npc", n.id),
      name: n.name,
      kind: "NPC",
      description: n.description,
      image: n.portrait,
      relations: npcLocation(n.id, n.locationId) ? [{ key: libraryRecordKey("location", npcLocation(n.id, n.locationId)!), label: "Found at" }] : [],
      locationId: npcLocation(n.id, n.locationId) ?? undefined,
      mapRecord: { kind: "npc", id: n.id },
      fields: [
        ...location(npcLocation(n.id,n.locationId)),
        [
          "Party",
          world.characterPositions.find((s) => s.purseId === n.id)?.inParty
            ? "In party"
            : "Outside party",
        ],
        ["Bartering", n.barterAllowed ? "Allowed" : "Unavailable"],
        ...(dm
          ? [["Visibility", n.visible ? "Shared when nearby" : "DM only"] as [string, string]]
          : []),
      ],
      links: [
        ...(npcLocation(n.id,n.locationId) ? [{ name: "View location", href: libraryRecordHref("location", npcLocation(n.id,n.locationId)!) }] : []),
        ...(table.purses.some((p) => p.id === n.id && canReadCharacter(table, p, seat))
          ? [
              {
                name: "Open NPC sheet",
                href: `/characters?id=${encodeURIComponent(`party:${n.id}`)}`,
              },
            ]
          : []),
        { name: "Interact with this NPC", href: `/features/npcs?npc=${encodeURIComponent(n.id)}` },
      ],
    });
  for (const p of table.purses.filter(
    (p) =>
      p.kind === "character" &&
      // An NPC's own account is its NPC entry (with Open NPC sheet), not a second Character entry.
      !world.npcs.some((n) => n.id === p.id) &&
      !table.journal?.tradeEconomy?.exchanges.some((e) => e.purseId === p.id) &&
      (dm || canReadCharacter(table, p, seat)),
  ))
    records.push({
      key: libraryRecordKey("character", p.id),
      name: p.name,
      kind: "Character",
      description: p.sheet?.description ?? "",
      relations: characterLocation(table, p) ? [{ key: libraryRecordKey("location", characterLocation(table, p)!), label: "At" }] : [],
      locationId: characterLocation(table, p) ?? undefined,
      mapRecord: { kind: "character", id: p.id },
      image: p.portrait || p.sheet?.portrait || undefined,
      fields: [["Party",characterPosition(table,p).inParty?"In party":"Outside party"],...location(characterLocation(table,p)),...(p.sheet
        ? [
            ["Species", p.sheet.species],
            ["Classes", p.sheet.classes],
            ["Background", p.sheet.background],
            ["Level", String(p.sheet.level)],
          ]
        : [])] as [string,string][],
      links: [
        {
          name: "Open character sheet",
          href: `/characters?id=${encodeURIComponent(`party:${p.id}`)}`,
        },
        { name: "Party & character sheets", href: "/party" },
      ],
    });
  for (const s of table.shops.filter((s) => dm || shopVisible(s, table, groups)))
    records.push({
      key: libraryRecordKey("shop", s.id),
      name: s.name,
      kind: s.blackMarket ? "Black market" : "Shop",
      description: s.notes,
      relations: [
        ...(s.locationId ? [{ key: libraryRecordKey("location", s.locationId), label: "In" }] : []),
        // A shopkeeper named like an NPC this seat can read.
        ...world.npcs.filter((n) => s.keeper && n.name.trim().toLowerCase() === s.keeper.trim().toLowerCase()).map((n) => ({ key: libraryRecordKey("npc", n.id), label: "Kept by" })),
      ],
      locationId: s.locationId ?? undefined,
      mapRecord: { kind: "shop", id: s.id },
      image: s.image,
      fields: [
        ...location(s.locationId),
        ["Address", s.place],
        ["Shopkeeper", s.keeper],
        ["Category", s.category],
        ["Status", s.closed ? "Closed" : "Open"],
      ],
      links: [
        { name: "Open shop", href: `/shop/${encodeURIComponent(s.id)}` },
        ...(s.locationId
          ? [{ name: "View location", href: libraryRecordHref("location", s.locationId) }]
          : []),
      ],
    });
  for (const h of table.holdings.filter(
    (h) =>
      h.kind === "property" &&
      h.quantity > 0 &&
      (dm ||
        seat.purseIds.includes(h.purseId) ||
        canAccessEstate(table, readEstate(table.journal?.propertyOperations), h.id, seat)),
  ))
    records.push({
      key: libraryRecordKey("property", h.id),
      name: h.name,
      kind: "Property",
      description: h.notes,
      image: h.image,
      fields: location(h.locationId),
      relations: h.locationId ? [{ key: libraryRecordKey("location", h.locationId), label: "In" }] : [],
      locationId: h.locationId ?? undefined,
      mapRecord: { kind: "property", id: h.id },
      links: [
        { name: "Property management", href: "/features/properties" },
        ...(h.locationId
          ? [{ name: "View location", href: libraryRecordHref("location", h.locationId) }]
          : []),
      ],
    });
  for (const m of world.maps.filter((m) => dm || m.visible)) {
    records.push({
      key: libraryRecordKey("map", m.id),
      name: m.name,
      kind: "Map",
      description: "",
      image: m.image,
      fields: location(m.locationId),
      relations: m.locationId ? [{ key: libraryRecordKey("location", m.locationId), label: "Map of" }] : [],
      locationId: m.locationId ?? undefined,
      links: [{ name: "View saved map", href: `/maps?map=${encodeURIComponent(m.id)}` }],
    });
    for (const marker of m.markers.filter((p) => dm || p.visibility === "party"))
      records.push({
        key: libraryRecordKey("marker", m.id, marker.id),
        name: marker.label,
        kind: "Map marker",
        description: marker.description,
        fields: [["Map", m.name]],
        relations: [{ key: libraryRecordKey("map", m.id), label: "On" }],
        locationId: m.locationId ?? undefined,
        links: [{ name: "View saved map", href: `/maps?map=${encodeURIComponent(m.id)}` }],
      });
  }
  if (dm) {
    for (const p of table.journal?.resourceLibrary?.packs ?? [])
      for (const e of p.entries) {
        const fields: [string, string][] = [
          ["Resource pack", `${p.title} · ${p.revision}`],
          [
            "Sources",
            e.sources
              .map(
                (s) =>
                  `${s.book}, PDF p. ${s.pdfPage}${s.printedPage ? ` (printed ${s.printedPage})` : ""}`,
              )
              .join("; "),
          ],
          ["Attribution", p.attribution],
        ];
        if (e.tags.length) fields.push(["Tags", e.tags.join(", ")]);
        if (e.kind === "creature")
          fields.push(
            ...Object.entries(e.stats).map(([k, v]): [string, string] => [
              k === "initiativeBonus" ? "Initiative bonus" : k.toUpperCase(),
              v === null ? "Unknown — source review required" : String(v),
            ]),
          );
        if (e.kind === "item")
          fields.push(
            ["Category", e.category],
            ["Rarity", e.rarity],
            [
              "Reference price",
              e.baseCopper === null ? "Unknown — DM review required" : formatCopper(e.baseCopper),
            ],
          );
        if (e.kind === "location") fields.push(["Location type", e.locationKind]);
        const related = [
          ...(e.relatedIds ?? []),
          ...("parentId" in e && e.parentId ? [e.parentId] : []),
        ];
        records.push({
          key: libraryRecordKey("resource", p.id, p.revision, e.id),
          name: e.name,
          kind: e.kind === "creature" ? "Monster" : `Source ${e.kind}`,
          description: e.text,
          fields,
          warnings: [...e.warnings, ...missingCreatureFields(e)],
          relations: related.map((id) => ({ key: libraryRecordKey("resource", p.id, p.revision, id), label: "parentId" in e && e.parentId === id ? "Inside" : "Related" })),
          links: related.flatMap((id) => {
            const r = p.entries.find((x) => x.id === id);
            return r
              ? [{ name: r.name, href: libraryRecordHref("resource", p.id, p.revision, r.id) }]
              : [];
          }),
        });
      }
    for (const c of catalog)
      records.push({
        key: libraryRecordKey("catalog", c.id),
        name: c.name,
        kind: c.service ? "Service" : "Item",
        relations: [],
        description: c.notes,
        fields: [
          ["Category", c.category],
          ["Rarity", c.rarity],
          ["Price", formatCopper(c.baseCopper)],
          ["Source", c.origin],
        ],
        links: [{ name: "Manage catalog", href: "/catalog?pane=goods" }],
      });
    for (const l of lexicon)
      records.push({
        key: libraryRecordKey("name", l.id),
        name: l.name,
        kind: "Name",
        relations: [],
        description: l.notes,
        fields: [["Type", l.kind]],
        links: [{ name: "Names & lexicon", href: "/catalog?pane=names" }],
      });
    for (const t of table.journal?.propertyOperations?.templates ?? [])
      records.push({
        key: libraryRecordKey("template", t.key),
        name: t.name,
        kind: "Property template",
        relations: [],
        description: t.capabilities.join(", "),
        fields: [
          ["Property type", t.propertyType],
          ...(t.rental
            ? [
                [
                  "Rental income",
                  `${formatCopper(t.rental.incomeCopper)} every ${t.rental.periodDays} days`,
                ] as [string, string],
                ["Upkeep", formatCopper(t.rental.upkeepCopper)] as [string, string],
              ]
            : []),
          ...(t.recipes ?? []).map((r): [string, string] => [
            r.name,
            `${r.laborDays} labor days; ${formatCopper(r.laborCostCopper)}; ${r.requirement ?? ""}`,
          ]),
        ],
        links: [{ name: "Manage property templates", href: "/features/properties" }],
      });
    for (const m of table.journal?.propertyOperations?.materials ?? [])
      records.push({
        key: libraryRecordKey("material", m.key),
        name: m.name,
        kind: "Material",
        relations: [],
        description: "",
        fields: [["Unit", m.unit]],
        links: [{ name: "Property materials", href: "/features/properties" }],
      });
  }
  // Quests: the DM's every quest that isn't archived; a player's projected table holds only the
  // quests they were told about, without DM notes or hidden objectives.
  // Checked again here, so an unprojected table never shows a player a quest they weren't told about.
  for (const q of questsOf(table).filter((q) => !q.archived && questReadable(table, q, seat as Parameters<typeof questReadable>[2]))) {
    const givers = [q.giverNpcId, ...(q.otherGiverNpcIds ?? [])].filter(Boolean) as string[];
    records.push({
      key: libraryRecordKey("quest", q.id),
      name: q.title,
      kind: "Quest",
      description: q.summary,
      fields: [
        ["Status", q.status === "active" ? "Active" : q.status === "completed" ? "Completed" : "Failed"],
        ...(q.category ? [["Type", q.category] as [string, string]] : []),
        ...(q.arc ? [["Arc", q.arc] as [string, string]] : []),
        ...(q.rewardText ? [["Promised reward", q.rewardText] as [string, string]] : []),
        ...(dm && q.audience.kind === "none" ? [["Visibility", "Draft, DM only"] as [string, string]] : []),
      ],
      relations: [
        ...givers.map((id) => ({ key: libraryRecordKey("npc", id), label: "Given by" })),
        ...q.locationIds.map((id) => ({ key: libraryRecordKey("location", id), label: "Where" })),
        ...(q.after ?? []).map((a) => ({ key: libraryRecordKey("quest", a.questId), label: "Comes after" })),
      ],
      locationId: q.locationIds[0],
      links: [{ name: "Open quest", href: `/features/quests?quest=${encodeURIComponent(q.id)}` }],
    });
  }
  // A place imported without a description: the DM reads the resource pack's text for a place of
  // the same name (players read only what the DM wrote on the place).
  if (dm) {
    const packPlaces = new Map<string, { key: string; text: string; pack: string }>();
    for (const p of table.journal?.resourceLibrary?.packs ?? [])
      for (const e of p.entries)
        if ((e.kind === "location" || e.kind === "shop" || e.kind === "npc") && e.text.trim() && !packPlaces.has(`${e.kind}:${fold(e.name)}`))
          packPlaces.set(`${e.kind}:${fold(e.name)}`, { key: libraryRecordKey("resource", p.id, p.revision, e.id), text: e.text, pack: p.title });
    for (const r of records) {
      const kind = r.kind === "Location" ? "location" : r.kind === "Shop" || r.kind === "Black market" ? "shop" : r.kind === "NPC" ? "npc" : "";
      const source = kind ? packPlaces.get(`${kind}:${fold(r.name)}`) : undefined;
      if (!source) continue;
      r.relations.push({ key: source.key, label: "Source text" });
      if (!r.description.trim()) {
        r.description = source.text;
        r.fields.push(["Description", `From ${source.pack} (DM only until you write one)`]);
      }
    }
  }
  // Relations only between entries this seat can read.
  const known = new Set(records.map((r) => r.key));
  for (const r of records) r.relations = r.relations.filter((x, i, all) => known.has(x.key) && x.key !== r.key && all.findIndex((y) => y.key === x.key) === i);
  return records.sort(
    (a, b) =>
      a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key),
  );
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/\s+/g, " ").trim();

/** A quick summary: the first sentences of the description, up to `max` characters. */
export function recordSummary(record: Pick<LibraryRecord, "description">, max = 220) {
  const text = record.description.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentence = cut.lastIndexOf(". ");
  return sentence > max * 0.5 ? cut.slice(0, sentence + 1) : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max - 1)}…`;
}

/** Entries this one points to and entries that point to it, each once. */
export function libraryConnections(records: readonly LibraryRecord[], key: string) {
  const byKey = new Map(records.map((r) => [r.key, r]));
  const self = byKey.get(key);
  const out = (self?.relations ?? []).flatMap((x) => (byKey.has(x.key) ? [{ record: byKey.get(x.key)!, label: x.label }] : []));
  const seen = new Set(out.map((o) => o.record.key));
  const into = records.flatMap((r) =>
    r.key !== key && !seen.has(r.key) ? r.relations.filter((x) => x.key === key).slice(0, 1).map((x) => ({ record: r, label: x.label })) : [],
  );
  return { out, into };
}

export type LibraryGraphNode = { record: LibraryRecord; ring: number; x: number; y: number };
export type LibraryGraphEdge = { from: string; to: string; label: string };

/**
 * The connections around one entry: the entry in the middle, the entries it connects to on the
 * first ring and, with `depth` 2, theirs on an outer ring next to them. Kinds can be left out.
 * `limit` caps each ring so a region with hundreds of places stays readable (`more` counts the rest).
 */
export function libraryGraph(
  records: readonly LibraryRecord[],
  focus: string,
  options: { depth?: 1 | 2; hiddenKinds?: ReadonlySet<string>; limit?: number } = {},
) {
  const { depth = 1, hiddenKinds = new Set<string>(), limit = 24 } = options;
  const byKey = new Map(records.map((r) => [r.key, r]));
  const centre = byKey.get(focus);
  if (!centre) return { nodes: [] as LibraryGraphNode[], edges: [] as LibraryGraphEdge[], more: 0, size: 0 };
  const neighbours = (key: string) => {
    const { out, into } = libraryConnections(records, key);
    return [...out.map((o) => ({ ...o, from: key, to: o.record.key })), ...into.map((o) => ({ ...o, from: o.record.key, to: key }))].filter(
      (n) => !hiddenKinds.has(n.record.kind),
    );
  };
  const placed = new Map<string, LibraryGraphNode>([[focus, { record: centre, ring: 0, x: 0, y: 0 }]]);
  const edges: LibraryGraphEdge[] = [];
  let more = 0;
  const first = neighbours(focus);
  more += Math.max(0, first.length - limit);
  const ring1 = first.slice(0, limit);
  const r1 = Math.max(240, (ring1.length * 210) / (2 * Math.PI));
  ring1.forEach((n, i) => {
    const angle = (i / Math.max(1, ring1.length)) * 2 * Math.PI - Math.PI / 2;
    placed.set(n.record.key, { record: n.record, ring: 1, x: Math.cos(angle) * r1, y: Math.sin(angle) * r1 });
    edges.push({ from: n.from, to: n.to, label: n.label });
  });
  if (depth === 2) {
    const r2 = r1 + 260;
    const span = (2 * Math.PI) / Math.max(1, ring1.length);
    ring1.forEach((n, i) => {
      const base = (i / Math.max(1, ring1.length)) * 2 * Math.PI - Math.PI / 2;
      const next = neighbours(n.record.key).filter((m) => !placed.has(m.record.key));
      const outer = next.slice(0, Math.max(1, Math.floor(limit / 3)));
      more += next.length - outer.length;
      outer.forEach((m, j) => {
        const angle = base + (outer.length === 1 ? 0 : (j / (outer.length - 1) - 0.5) * span * 0.8);
        const radius = r2 + (j % 2) * 90;
        placed.set(m.record.key, { record: m.record, ring: 2, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
        edges.push({ from: m.from, to: m.to, label: m.label });
      });
    });
    // Links between entries already drawn (a shop's keeper who is also on the first ring).
    for (const node of placed.values())
      for (const x of node.record.relations)
        if (placed.has(x.key) && !edges.some((e) => (e.from === node.record.key && e.to === x.key) || (e.from === x.key && e.to === node.record.key)))
          edges.push({ from: node.record.key, to: x.key, label: x.label });
  }
  return { nodes: [...placed.values()], edges, more, size: first.length };
}

export const librarySorts = ["name", "kind", "place"] as const;
export type LibrarySort = (typeof librarySorts)[number];

/**
 * The list order: by name, by type then name, or by place ("Vale › Harrowgate" then name; entries
 * with no place last). `within` keeps entries at that place or anywhere inside it.
 */
export function arrangeLibraryRecords(
  records: readonly LibraryRecord[],
  options: { sort?: LibrarySort; within?: string; market?: ReturnType<typeof readMarketLocations> },
) {
  const { sort = "name", within, market } = options;
  const path = (id?: string) => (id && market ? locationLabel(market, id) : "");
  const inside = (id?: string) => {
    if (!within) return true;
    if (!id || !market) return false;
    for (let at: string | null | undefined = id, guard = 0; at && guard < 64; guard++) {
      if (at === within) return true;
      at = market.locations.find((l) => l.id === at)?.parentId;
    }
    return false;
  };
  const list = records.filter((r) => inside(r.locationId));
  const byName = (a: LibraryRecord, b: LibraryRecord) => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key);
  if (sort === "kind") return list.sort((a, b) => a.kind.localeCompare(b.kind) || byName(a, b));
  if (sort === "place")
    return list.sort((a, b) => {
      const pa = path(a.locationId),
        pb = path(b.locationId);
      return (!pa ? 1 : 0) - (!pb ? 1 : 0) || pa.localeCompare(pb) || byName(a, b);
    });
  return list.sort(byName);
}

/** A tone per kind, so places, people and quests read apart (also named in the node). */
export const kindTone = (kind: string) =>
  kind === "Location"
    ? "place"
    : kind === "NPC" || kind === "Character"
      ? "person"
      : kind === "Shop" || kind === "Black market" || kind === "Property"
        ? "business"
        : kind === "Quest"
          ? "quest"
          : kind === "Map" || kind === "Map marker"
            ? "map"
            : "other";

/** The Library page with one entry open. */
export const libraryEntryHref = (key: string) => `/library?record=${encodeURIComponent(key)}#records`;
/** The entry key in a Library link (`libraryRecordHref`), if it is one. */
export function libraryKeyFromHref(href?: string) {
  if (!href?.startsWith("/library?")) return undefined;
  return new URLSearchParams(href.slice("/library?".length).split("#")[0]).get("record") ?? undefined;
}

/** Where the Library search looks (owner, 2026-12-22): everything, the campaign's own records, or Open5e. */
export type LibrarySource = "all" | "records" | "open5e";
export const librarySources: [LibrarySource, string][] = [
  ["all", "All"],
  ["records", "Records & imported data"],
  ["open5e", "Open5e"],
];
