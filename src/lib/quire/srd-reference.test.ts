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
  assert.deepEqual(
    Object.keys(manifest.sections).filter((k) => !k.endsWith("-third-party")).sort(),
    [...SRD_SECTIONS].sort(),
  );
  for (const section of SRD_SECTIONS) {
    const list = rows(section);
    assert.equal(list.length, manifest.sections[section], section);
    // The SRD's own sizes: SRD 5.1 has one background and one feat.
    const least: Record<string, number> = { conditions: 10, "backgrounds-srd-2014": 1, "feats-srd-2014": 1 };
    const floor =
      least[section] ??
      (/^(classes|species|backgrounds|feats)-/.test(section) ? 4 : /^rules-/.test(section) ? 50 : 150);
    assert.ok(list.length >= floor, `${section} looks short`);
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

test("the Library ranks names: exact, then starts with, then a word, then anywhere", async () => {
  const { srdNameRank } = await import("./srd-reference.ts");
  assert.equal(srdNameRank("Goblin", "goblin"), 0);
  assert.equal(srdNameRank("Goblin Boss", "goblin"), 1);
  assert.equal(srdNameRank("Hobgoblin", "goblin"), 3);
  assert.equal(srdNameRank("Potion of Healing", "heal"), 2);
  assert.equal(srdNameRank("Orc", "goblin"), -1);
});

test("the Library searches every section and edition of the bundle at once (owner, 2026-12-22)", async () => {
  const { searchSrdEverything } = await import("./srd-reference.ts");
  const load = async (section: string) => rows(section);
  const all = ["creatures", "items", "magicitems", "spells", "conditions"] as const;
  const both = ["srd-2014", "srd-2024"] as const;
  const fire = await searchSrdEverything({ query: "fire", kinds: all, editions: both, load });
  assert.deepEqual(fire.missing, []);
  const kinds = new Set(fire.entries.map((e) => e.kind));
  for (const k of ["creatures", "spells", "magicitems"]) assert.ok(kinds.has(k as never), `no ${k} for "fire"`);
  assert.ok(fire.entries.some((e) => e.edition === "srd-2014") && fire.entries.some((e) => e.edition === "srd-2024"));
  const goblin = await searchSrdEverything({ query: "goblin", kinds: all, editions: both, load });
  assert.equal(goblin.entries[0]!.name, "Goblin");
  assert.ok(goblin.entries.findIndex((e) => e.name === "Hobgoblin") > goblin.entries.findIndex((e) => e.name.startsWith("Goblin ")) || !goblin.entries.some((e) => e.name.startsWith("Goblin ")));
  const poisoned = await searchSrdEverything({ query: "poisoned", kinds: ["conditions"], editions: ["srd-2024"], load });
  assert.ok(poisoned.entries.some((e) => e.name === "Poisoned" && e.edition === "srd-2024" && e.description));
  const only = await searchSrdEverything({ query: "fire", kinds: ["spells"], editions: ["srd-2014"], load });
  assert.ok(only.entries.length && only.entries.every((e) => e.kind === "spells" && e.edition === "srd-2014"));
  assert.deepEqual((await searchSrdEverything({ query: "f", kinds: all, editions: both, load })).entries, []);
});

test("every category on open5e.com is searchable: classes, species, backgrounds, feats, rules (owner, 2026-12-22)", async () => {
  const { searchSrdEverything } = await import("./srd-reference.ts");
  const load = async (section: string) => rows(section);
  const all = ["creatures", "items", "magicitems", "spells", "conditions", "classes", "species", "backgrounds", "feats", "rules"] as const;
  const both = ["srd-2014", "srd-2024"] as const;
  const paladin = await searchSrdEverything({ query: "paladin", kinds: all, editions: both, load });
  const classes = paladin.entries.filter((e) => e.kind === "classes" && e.name === "Paladin");
  assert.equal(classes.length, 2, "Paladin in both editions");
  const p2014 = classes.find((e) => e.edition === "srd-2014")!;
  assert.ok(p2014.facts.includes("Hit die: D10"), p2014.facts.join());
  assert.match(p2014.facts.join(), /Saving throws: .*Wisdom/);
  assert.match(p2014.description, /Divine Smite \(level 2\):/);
  for (const c of classes) assert.doesNotMatch(c.description, /\[column data\]/i, "no class-table placeholders");
  const devotion = (await searchSrdEverything({ query: "devotion", kinds: ["classes"], editions: ["srd-2014"], load })).entries[0]!;
  assert.ok(devotion.facts.includes("Subclass of: Paladin"), devotion.facts.join());
  const dwarf = (await searchSrdEverything({ query: "dwarf", kinds: ["species"], editions: ["srd-2014"], load })).entries;
  assert.ok(dwarf.some((e) => e.name === "Dwarf" && /Darkvision:/.test(e.description)));
  const acolyte = (await searchSrdEverything({ query: "acolyte", kinds: ["backgrounds"], editions: both, load })).entries;
  assert.equal(acolyte.length, 2);
  const grappler = (await searchSrdEverything({ query: "grappler", kinds: ["feats"], editions: both, load })).entries;
  assert.ok(grappler.some((e) => e.edition === "srd-2014" && e.facts.some((f) => /^Prerequisite: /.test(f))));
  const asi = (await searchSrdEverything({ query: "ability score improvement", kinds: ["feats"], editions: ["srd-2024"], load })).entries[0]!;
  assert.ok(asi.facts.includes("Prerequisite: Level 4+") && asi.facts.includes("Type: General feat"), asi.facts.join());
  const grapple = (await searchSrdEverything({ query: "grappl", kinds: ["rules"], editions: ["srd-2014"], load })).entries;
  assert.ok(grapple.some((e) => e.facts.some((f) => /^Chapter: /.test(f)) && e.edition === "srd-2014"), "rules name their chapter");
  const combat = (await searchSrdEverything({ query: "combat", kinds: ["rules"], editions: ["srd-2024"], load })).entries;
  assert.equal(combat[0]!.name, "Combat", "a chapter is found by its own name first");
  assert.ok(combat[0]!.source.includes("5.2") && combat[0]!.attribution.includes("SRD 5.2"));
});

test("rules text follows the overall lookup switch, not an index", async () => {
  const { referenceAccess, referenceSection } = await import("./reference-access.ts");
  for (const kind of ["classes", "species", "backgrounds", "feats", "rules"]) assert.equal(referenceSection(kind), undefined);
  assert.equal(referenceSection("conditions"), "items", "conditions keep the Items index as before");
  const spellsOnly = { enabled: true, sections: ["spells" as const], allowDuringEncounters: false };
  assert.equal(referenceAccess("player", spellsOnly, false, referenceSection("classes")).allowed, true);
  assert.equal(referenceAccess("player", spellsOnly, true, referenceSection("rules")).allowed, false, "paused in an encounter");
  assert.equal(referenceAccess("player", { ...spellsOnly, enabled: false }, false, referenceSection("feats")).allowed, false);
  assert.equal(referenceAccess("player", { ...spellsOnly, sections: [] }, false, referenceSection("species")).allowed, false);
});

test("the third-party books are a third source, credited book by book (owner, 2026-12-22)", async () => {
  const { searchSrdEverything, THIRD_PARTY_SECTIONS } = await import("./srd-reference.ts");
  const { THIRD_PARTY_DOCUMENTS, openUrl } = await import("./open5e.ts");
  const { THIRD_PARTY_SOURCES } = await import("./srd/third-party-sources.ts");
  const build = await import("../../../scripts/build-srd-reference.mjs");
  assert.deepEqual([...THIRD_PARTY_DOCUMENTS], [...build.THIRD_PARTY_DOCUMENTS], "the app and the build list the same books");
  for (const key of THIRD_PARTY_DOCUMENTS) assert.ok(THIRD_PARTY_SOURCES[key]?.notice, `${key} has a copyright notice`);
  const load = async (section: string) => {
    try {
      return rows(section);
    } catch {
      return [];
    }
  };
  const manifest = file("manifest");
  for (const section of THIRD_PARTY_SECTIONS) {
    const list = rows(section);
    assert.ok(list.length > 0, section);
    assert.equal(list.length, manifest.sections[section], section);
    assert.equal(new Set(list.map((r) => r.key)).size, list.length, `${section} repeats a key`);
    for (const row of list)
      assert.ok((THIRD_PARTY_DOCUMENTS as readonly string[]).includes(String((row.document as { key?: string })?.key)), `${section}: ${row.name} is from a listed book`);
  }
  const all = ["creatures", "items", "magicitems", "spells", "conditions", "classes", "species", "backgrounds", "feats", "rules"] as const;
  const aalpamac = (await searchSrdEverything({ query: "aalpamac", kinds: all, editions: ["third-party"], load })).entries[0]!;
  assert.equal(aalpamac.source, "Tome of Beasts 2");
  assert.equal(aalpamac.edition, "third-party");
  assert.match(aalpamac.attribution, /^Open Game Content from Tome of Beasts 2 by Kobold Press, used under the Open Game License v1\.0a/);
  assert.match(aalpamac.attribution, /Tome of Beasts 2\. Copyright 2020 Open Design LLC/);
  const goblin = (await searchSrdEverything({ query: "goblin", kinds: ["creatures"], editions: ["srd-2024", "srd-2014", "third-party"], load })).entries;
  assert.equal(goblin[0]!.edition, "srd-2014", "on an equal name the SRD comes first");
  assert.ok(goblin.some((e) => e.name === "Goblin" && e.edition === "third-party"));
  const blackFlag = goblin.find((e) => e.source === "Black Flag SRD")!;
  assert.match(blackFlag.attribution, /ORC License/);
  const bloodied = (await searchSrdEverything({ query: "bloodied", kinds: ["conditions"], editions: ["third-party"], load })).entries;
  assert.ok(bloodied.some((e) => e.source === "Adventurer's Guide" && /half its hit points/.test(e.description)));
  const none = await searchSrdEverything({ query: "sword", kinds: ["items", "rules"], editions: ["third-party"], load });
  assert.deepEqual(none, { entries: [], missing: [] }, "sections no book fills answer empty");
  const url = new URL(openUrl({ kind: "spells", edition: "third-party", query: "fire", page: 1 }));
  assert.equal(url.searchParams.get("document__key__in"), THIRD_PARTY_DOCUMENTS.join(","));
});

test("the encounter enemy index reads every bundled creature file, each with its book's credit", async () => {
  const { readdirSync } = await import("node:fs");
  const { CREATURE_FILES } = await import("./srd/creature-files.mjs");
  // A creature file added to the bundle must reach the encounter builder too (owner, 2026-12-22).
  const onDisk = readdirSync(new URL("./srd/", import.meta.url)).filter((f) => /^creatures-.*\.json$/.test(f)).map((f) => f.slice(0, -5));
  assert.deepEqual(Object.keys(CREATURE_FILES).sort(), onDisk.sort());
  // The Worker reads them from its static assets by name; the build copies the same names there.
  const { CREATURE_FILE_NAMES } = await import("./srd/creature-file-names.mjs");
  assert.deepEqual([...CREATURE_FILE_NAMES].sort(), onDisk.sort());
  const { creatureRows, filterCreatures } = await import("../encounters/index.mjs");
  const all = creatureRows(Object.keys(CREATURE_FILES).flatMap((name) => file(name).rows));
  for (const edition of ["srd-2014", "srd-2024", "third-party"]) assert.ok(all.some((c) => c.edition === edition), edition);
  const aalpamac = all.find((c) => c.name === "Aalpamac")!;
  assert.equal(aalpamac.book, "Tome of Beasts 2");
  assert.match(aalpamac.source, /Open Game Content from Tome of Beasts 2 .*ogl-1\.0a\.txt/);
  assert.ok(aalpamac.scores, "third-party ability scores travel with the combatant");
  // Best name match first, then 2024, 2014, the books; a book's name finds its creatures.
  const goblins = filterCreatures(all, { enemy: "goblin", environment: "" });
  assert.equal(goblins[0]!.name, "Goblin");
  assert.equal(goblins[0]!.edition, "srd-2014");
  assert.ok(goblins.filter((c) => c.name === "Goblin").some((c) => c.edition === "third-party"));
  assert.ok(filterCreatures(all, { enemy: "tome of beasts", environment: "" }).every((c) => /Tome of Beasts/.test(c.book)));
  assert.deepEqual(new Set(filterCreatures(all, { enemy: "goblin", environment: "", source: "srd" }).map((c) => c.edition)), new Set(["srd-2014", "srd-2024"]));
  assert.ok(filterCreatures(all, { enemy: "", environment: "", source: "third-party" }).every((c) => c.edition === "third-party"));
  assert.deepEqual(filterCreatures(all, { enemy: "goblin", environment: "", source: "imported" }), []);
  // Older apps send no source: every book.
  assert.equal(filterCreatures(all, { enemy: "", environment: "" }).length, all.length);
});

test("the encounter look-up blocks a fight's creatures from whichever book they came from", async () => {
  const { creatureSectionsFor, creatureNamesFor } = await import("../encounters/lookup-block.ts");
  const fight = [{ sourceKey: "srd_goblin" }, { sourceKey: "srd-2024_goblin-minion" }, { sourceKey: "tob2_aalpamac", name: "The thing in the lake" }, { name: "Custom" }];
  assert.deepEqual(creatureSectionsFor(fight).sort(), ["creatures-srd-2014", "creatures-srd-2024", "creatures-third-party"]);
  assert.deepEqual(creatureSectionsFor([{ sourceKey: "srd_goblin" }]), ["creatures-srd-2014"]);
  const names = await creatureNamesFor(fight, async (section) => file(section).rows);
  assert.equal(names.get("tob2_aalpamac"), "Aalpamac");
});

test("imported campaign creatures join the enemy index when complete", async () => {
  const { importedEnemies } = await import("../encounters/imported-enemies.ts");
  const source = [{ pdfPage: 3, printedPage: null }];
  const creature = (id: string, name: string, hp: number | null) => ({
    id, name, kind: "creature" as const, text: "Bites.", sources: source, warnings: [], tags: ["swamp", "beast"],
    stats: { ac: 12, hp, cr: 1, xp: 200, initiativeBonus: 1 },
  });
  const library = { packs: [{ id: "bog", revision: 1, title: "Bog Bestiary", entries: [creature("a", "Bog Hound", 11), creature("b", "Bog Wight", null)] }] } as never;
  const found = importedEnemies(library, { enemy: "bog", environment: "" });
  assert.deepEqual(found.map((c) => [c.name, c.book, c.imported]), [["Bog Hound", "Bog Bestiary", true]]);
  assert.equal(importedEnemies(library, { enemy: "bestiary", environment: "swamp" }).length, 1);
  assert.equal(importedEnemies(library, { enemy: "", environment: "desert" }).length, 0);
  assert.deepEqual(importedEnemies(undefined, { enemy: "", environment: "" }), []);
});

test("the Worker's enemy index reads the creature files from its static assets", async () => {
  const { assetCreatures } = await import("../../../cloudflare/creature-assets.mjs");
  const asked: string[] = [];
  const assets = {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      asked.push(path);
      const name = /^\/srd\/(creatures-[a-z0-9-]+)\.json$/.exec(path)?.[1];
      return name === "creatures-srd-2014" ? Response.json(file(name)) : new Response(null, { status: 404 });
    },
  };
  const { rows: found } = await assetCreatures(assets, "https://lootsplitter.com/api/account/encounters/index")();
  assert.equal(found.length, file("creatures-srd-2014").rows.length, "a missing file is left out, the rest answer");
  assert.deepEqual(asked.sort(), ["/srd/creatures-srd-2014.json", "/srd/creatures-srd-2024.json", "/srd/creatures-third-party.json"]);
  await assert.rejects(assetCreatures({ fetch: async () => new Response(null, { status: 404 }) }, "https://lootsplitter.com/")());
});
