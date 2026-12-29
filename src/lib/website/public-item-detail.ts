/**
 * One public item page's text: the item's index row plus its description and quick facts from
 * each SRD that has it. The description is read through the app's own reference reader
 * (`normalizeOpenPage`), so a page says what the Library's Open5e search says; the quick facts
 * come from the row's own records (item-facts.mjs). Loaded on the server for the page's HTML.
 */
import { normalizeOpenPage, type OpenEdition, type OpenKind } from "../quire/open5e.ts";
import type { SrdRow, SrdSection } from "../quire/srd-reference.ts";
import { itemFacts, type ItemFact } from "./item-facts.mjs";
import { PUBLIC_ITEMS, type PublicItem } from "./public-items.ts";

/**
 * One book's entry: `type` is the line under the name ("Martial ranged weapon"), `facts` its quick
 * facts in reading order (damage, properties, range, armour class, rarity, weight…), both read
 * from the row's own records (item-facts.mjs).
 */
export type ItemSource = { book: string; edition: "5.1" | "5.2"; description: string; type: string; facts: ItemFact[]; attribution: string };
export type PublicItemDetail = { item: PublicItem; sources: ItemSource[] };

const BY_SLUG = new Map(PUBLIC_ITEMS.map((item) => [item.slug, item]));
export const publicItem = (slug: string) => BY_SLUG.get(String(slug).toLowerCase());

/** Our own credit line: the SRD's required statement, without the app-only "Retrieved through Open5e" tail. */
export const SRD_CREDIT: Record<"5.1" | "5.2", string> = {
  // SRD 5.1's own Creative Commons preamble asks for exactly this wording (legal check 2026-12-26).
  "5.1": "This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.",
  "5.2": "This work includes material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.",
};

/** @param rowsFor the bundled rows of a section (`loadSrdSection` in the app; a file read in tests) */
export async function loadPublicItem(slug: string, rowsFor: (section: SrdSection) => Promise<SrdRow[]>): Promise<PublicItemDetail | null> {
  const item = publicItem(slug);
  if (!item) return null;
  const sources: ItemSource[] = [];
  for (const [section, key] of item.refs) {
    const row = (await rowsFor(section as SrdSection)).find((r) => r.key === key);
    if (!row) continue;
    const kind = section.split("-")[0] as OpenKind, edition = section.slice(kind.length + 1) as OpenEdition;
    const entry = normalizeOpenPage({ results: [row], count: 1, next: null }, { kind, edition, query: "", page: 1 }).entries[0];
    if (!entry) continue;
    const version = edition === "srd-2014" ? "5.1" : "5.2";
    // One entry per book: a magic item that is also in the equipment list reads once.
    if (sources.some((s) => s.edition === version && s.description === entry.description)) continue;
    const quick = itemFacts(row);
    sources.push({ book: entry.source, edition: version, description: entry.description, type: quick.type, facts: quick.facts, attribution: SRD_CREDIT[version] });
  }
  return { item, sources };
}

type Block = { kind: "p"; text: string } | { kind: "table"; head: string[]; rows: string[][] } | { kind: "list"; items: string[] };
const cells = (line: string) => line.replace(/^\s*\||\|\s*$/g, "").split("|").map((c) => c.trim());
/** A description as paragraphs, lists and tables (the SRD text uses Markdown tables and "- " lists). */
export function descriptionBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = String(text ?? "").replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|/.test(line)) {
      const table: string[][] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) table.push(cells(lines[i]));
      if (table.length) blocks.push({ kind: "table", head: table[0], rows: table.slice(1) });
      continue;
    }
    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^\s*[-*] /.test(lines[i]); i++) items.push(lines[i].replace(/^\s*[-*] /, "").trim());
      blocks.push({ kind: "list", items });
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !/^\s*\|/.test(lines[i]) && !/^\s*[-*] /.test(lines[i]); i++) para.push(lines[i].replace(/^#+\s*/, "").trim());
    blocks.push({ kind: "p", text: para.join(" ") });
  }
  return blocks;
}
/** Text with **bold** and _italic_ marks split out: [text, bold?] runs. */
export function emphasisRuns(text: string): [string, boolean][] {
  return String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? [part.slice(2, -2), true] : [part.replace(/(^|\s)[_*]([^_*]+)[_*](?=\s|[.,;:)]|$)/g, "$1$2"), false]));
}
