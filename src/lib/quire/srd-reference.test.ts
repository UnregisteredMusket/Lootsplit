// The bundled SRD copy answers reference searches the way Open5e did (owner, 2026-12-17).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { normalizeOpenPage, OPEN5E_FIELDS, type OpenQuery } from "./open5e.ts";
import { localOpenPayload, PAGE_SIZE, sectionFor, SRD_SECTIONS, type SrdRow } from "./srd-reference.ts";
import { creatureIndex, CREATURE_INDEX_FIELDS } from "../encounters/index.mjs";
import { SRD_SECTION_FIELDS } from "../../../scripts/build-srd-reference.mjs";

const file = (name: string) =>
  JSON.parse(readFileSync(new URL(`./srd/${name}.json`, import.meta.url), "utf8"));
const rows = (name: string) => file(name).rows as SrdRow[];
const q = (over: Partial<OpenQuery>): OpenQuery => ({ kind: "creatures", edition: "srd-2014", query: "", page: 1, ...over });

test("every section is bundled, complete and from the right SRD", () => {
  const manifest = file("manifest");
  assert.deepEqual(Object.keys(manifest.sections).sort(), [...SRD_SECTIONS].sort());
  for (const section of SRD_SECTIONS) {
    const list = rows(section);
    assert.equal(list.length, manifest.sections[section], section);
    assert.ok(list.length >= (section === "conditions" ? 10 : 150), `${section} looks short`);
    const want = section === "conditions" ? "core" : section.replace(/^[a-z]+-/, "");
    assert.ok(list.every((r) => (r.document as { key?: string })?.key === want), `${section} has another document`);
    assert.equal(new Set(list.map((r) => r.key)).size, list.length, `${section} repeats a key`);
  }
});

test("the build asks for every field the app reads", () => {
  const asked = (kind: keyof typeof SRD_SECTION_FIELDS) => SRD_SECTION_FIELDS[kind].fields.split(",");
  for (const kind of Object.keys(OPEN5E_FIELDS) as (keyof typeof OPEN5E_FIELDS)[])
    for (const field of OPEN5E_FIELDS[kind].fields.split(","))
      assert.ok(asked(kind).includes(field), `${kind} lacks ${field}`);
  for (const field of CREATURE_INDEX_FIELDS.fields.split(","))
    assert.ok(asked("creatures").includes(field), `creatures lacks ${field}`);
});

test("a search is filtered by name, ordered and paged like Open5e's", () => {
  const all = rows("creatures-srd-2014");
  const first = localOpenPayload(all, q({ query: "DRAGON" }));
  assert.ok(first.count > PAGE_SIZE);
  assert.equal(first.results.length, PAGE_SIZE);
  assert.equal(first.next, "more");
  assert.ok(first.results.every((r) => /dragon/i.test(String(r.name))));
  const names = first.results.map((r) => String(r.name));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")));
  const lastPage = Math.ceil(first.count / PAGE_SIZE);
  const last = localOpenPayload(all, q({ query: "dragon", page: lastPage }));
  assert.equal(last.next, null);
  assert.equal(last.results.length, first.count - (lastPage - 1) * PAGE_SIZE);
  assert.equal(localOpenPayload(all, q({ query: "no such creature" })).count, 0);
  assert.throws(() => localOpenPayload(all, q({ page: 0 })), /Invalid search/);
});

test("bundled rows read as entries in every section and edition", () => {
  for (const kind of ["creatures", "items", "magicitems", "spells", "conditions"] as const)
    for (const edition of ["srd-2014", "srd-2024"] as const) {
      const query = q({ kind, edition });
      const page = normalizeOpenPage(localOpenPayload(rows(sectionFor(query)), query), query);
      assert.ok(page.entries.length > 0, `${kind} ${edition}`);
      for (const entry of page.entries) {
        assert.ok(entry.name && entry.key && entry.attribution, `${kind} ${edition} ${entry.key}`);
        assert.equal(entry.edition, edition);
      }
    }
  const goblin = q({ query: "goblin" });
  const found = normalizeOpenPage(localOpenPayload(rows("creatures-srd-2014"), goblin), goblin);
  assert.ok(found.entries.some((e) => e.name === "Goblin" && e.facts.some((f) => /AC|Armor/i.test(f))));
});

test("the encounter creature list comes from the bundled file, with no request", async () => {
  const list = await creatureIndex({
    bundled: async () => file("creatures-srd-2014"),
    fetch: (() => assert.fail("Open5e was asked")) as never,
  });
  assert.ok(list.length >= 300);
  const goblin = list.find((c) => c.name === "Goblin")!;
  assert.equal(goblin.ac, 15);
  assert.equal(goblin.maxHp, 7);
  assert.equal(goblin.cr, 0.25);
  assert.ok(goblin.notes.includes("Scimitar"));
  assert.ok(list.some((c) => c.environments), "environments are kept for the generator filter");
});
