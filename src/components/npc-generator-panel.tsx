import { useState } from "react";
import { Dices } from "lucide-react";
import { Button, TextInput } from "./ui";
import { LocationOptions } from "./market-locations";
import { SearchSelect } from "./search-select";
import { useEconomy } from "@/lib/quire/economy-context";
import { nameListsOf } from "@/lib/quire/generator-settings";
import { generateNpc, NPC_ROLES, NPC_WEALTHS, statLine, type NpcDraft, type NpcWealth } from "@/lib/quire/npc-generator";
import { MARKOV_CULTURES, type MarkovCulture } from "@/lib/quire/markov-names";
import { rngFrom } from "@/lib/quire/names";
import { formatCopper } from "@/lib/quire/money";
import { searchCampaignReference } from "@/lib/quire/cloud-client";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import type { CloudTable } from "@/lib/quire/cloud";
import type { Npc } from "@/lib/quire/world-schema";

/** Open5e facts (AC, HP, CR) for a role's SRD stat block; none when Open5e can't be reached. */
async function statFacts(name: string): Promise<string[] | undefined> {
  for (const edition of ["srd-2024", "srd-2014"] as const) {
    try {
      const page = await searchCampaignReference({ kind: "creatures", edition, query: name, page: 1 });
      const entry =
        page.entries.find((e) => e.name.toLocaleLowerCase() === name.toLocaleLowerCase()) ?? page.entries[0];
      if (entry) return entry.facts;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * People & NPCs → Generate an NPC (owner, 2026-12-08: no AI; Open5e and Lootsplitter's own
 * database). A draft from the campaign's saved names, catalog and tables; the DM edits it and
 * creates it with the ordinary `npc-create` command. Hidden from players unless the DM says so.
 */
export function NpcGeneratorPanel({ table }: { table: CloudTable }) {
  const { catalog, lexicon, commandOutcome } = useEconomy();
  const market = readMarketLocations(table.journal?.market);
  const lists = nameListsOf(lexicon);
  const [roleId, setRoleId] = useState(""),
    [wealth, setWealth] = useState<NpcWealth | "">(""),
    [nameList, setNameList] = useState(""),
    [sound, setSound] = useState<MarkovCulture | "">(""),
    [chosenPlace, setLocationId] = useState(""),
    [goods, setGoods] = useState(2),
    [extraTags, setExtraTags] = useState(""),
    [visible, setVisible] = useState(false),
    [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9)),
    [draft, setDraft] = useState<NpcDraft | null>(null),
    [stats, setStats] = useState<"idle" | "looking" | "found" | "missing">("idle"),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  // The party's place until the DM picks another (the table may still be loading at first render).
  const locationId = chosenPlace || market.currentLocationId || market.locations[0]?.id || "";

  function roll() {
    const next = seed + 1;
    setSeed(next);
    setStatus("");
    const made = generateNpc(
      {
        ...(roleId ? { roleId } : {}),
        ...(wealth ? { wealth } : {}),
        ...(nameList ? { nameList } : {}),
        ...(sound ? { sound } : {}),
        goods,
        tags: extraTags.split(","),
      },
      { lexicon, catalog },
      rngFrom(next),
    );
    setDraft(made);
    setStats("looking");
    void statFacts(made.role.statBlock).then((facts) => {
      setStats(facts?.length ? "found" : "missing");
      if (facts?.length)
        setDraft((current) =>
          current && current.role.id === made.role.id && current.name === made.name
            ? { ...current, dmNotes: current.dmNotes.replace(statLine(made.role), statLine(made.role, facts)) }
            : current,
        );
    });
  }

  async function create() {
    if (!draft || !locationId) return;
    setBusy(true);
    setStatus("");
    const npc: Npc = {
      id: crypto.randomUUID(),
      name: draft.name.trim().slice(0, 200) || "Unnamed",
      description: draft.description.slice(0, 4000),
      locationId,
      visible,
      barterAllowed: false,
      controllerPurseId: null,
      ...(draft.tags.length ? { tags: draft.tags } : {}),
      ...(draft.dmNotes.trim() ? { dmNotes: draft.dmNotes.slice(0, 2000) } : {}),
    };
    try {
      await commandOutcome({ kind: "npc-create", npc, copper: draft.copper, inventory: draft.inventory });
      setStatus(`${npc.name} was created${visible ? "" : ", hidden from players"}.`);
      setDraft(null);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "The NPC could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="npc-generator" aria-label="NPC generator">
      <p className="text-sm text-muted">
        A quick NPC from your saved names, your catalog (items with &quot;Use in generators&quot;
        ticked) and an SRD stat block found on Open5e. Edit anything before you create it.
      </p>
      <div className="npc-generator-grid">
        <label>
          Occupation
          <select aria-label="Occupation" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">Any</option>
            {NPC_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Wealth
          <select aria-label="NPC wealth" value={wealth} onChange={(e) => setWealth(e.target.value as NpcWealth | "")}>
            <option value="">Suits the occupation</option>
            {NPC_WEALTHS.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Names from
          <select aria-label="NPC names from" value={nameList} onChange={(e) => setNameList(e.target.value)}>
            <option value="">All saved names and the built-in generator</option>
            {lists.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          New names sound
          <select aria-label="New names sound" value={sound} onChange={(e) => setSound(e.target.value as MarkovCulture | "")}>
            <option value="">Classic (syllables)</option>
            {(Object.keys(MARKOV_CULTURES) as MarkovCulture[]).map((c) => (
              <option key={c} value={c}>
                {MARKOV_CULTURES[c].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Place
          <SearchSelect aria-label="Generated NPC place" value={locationId} onValueChange={setLocationId}>
            {LocationOptions({ market })}
          </SearchSelect>
        </label>
        <label>
          Goods from the catalog
          <input
            type="number"
            min={0}
            max={6}
            aria-label="Goods lots"
            value={goods}
            onChange={(e) => setGoods(Math.max(0, Math.min(6, Math.floor(Number(e.target.value) || 0))))}
          />
        </label>
        <label>
          Extra tags
          <TextInput
            aria-label="Extra tags"
            value={extraTags}
            maxLength={200}
            placeholder="Jungle Saga, generated"
            onChange={(e) => setExtraTags(e.target.value)}
          />
        </label>
      </div>
      <Button onClick={roll}>
        <Dices className="size-4" aria-hidden="true" /> {draft ? "Generate another" : "Generate an NPC"}
      </Button>
      {draft && (
        <div className="npc-generator-draft" role="region" aria-label="Generated NPC draft">
          <label>
            Name
            <TextInput
              aria-label="Generated NPC name"
              maxLength={200}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            Description (players see it once the NPC is visible)
            <textarea
              aria-label="Generated NPC description"
              maxLength={4000}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label>
            DM notes (only you see these)
            <textarea
              aria-label="Generated NPC DM notes"
              maxLength={2000}
              value={draft.dmNotes}
              onChange={(e) => setDraft({ ...draft, dmNotes: e.target.value })}
            />
          </label>
          <p className="text-sm text-muted" role="status">
            {stats === "looking"
              ? `Looking up ${draft.role.statBlock} on Open5e…`
              : stats === "found"
                ? `${draft.role.statBlock} stat block found on Open5e.`
                : stats === "missing"
                  ? `Open5e couldn't be reached or has no ${draft.role.statBlock}; the SRD name is kept in your notes.`
                  : ""}
          </p>
          <p>
            Tags: {draft.tags.join(", ")} · {NPC_WEALTHS.find((w) => w.value === draft.wealth)?.label} ·{" "}
            {formatCopper(draft.copper)}
          </p>
          {draft.inventory.length ? (
            <ul aria-label="Generated NPC goods">
              {draft.inventory.map((line) => (
                <li key={line.name}>
                  {line.quantity} × {line.name} ({formatCopper(line.unitCopper)} each)
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No goods: none of your generator items fit this occupation and wealth.</p>
          )}
          <label>
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Visible to
            players
          </label>
          <Button onClick={() => void create()} disabled={busy || !locationId}>
            {busy ? "Creating…" : "Create this NPC"}
          </Button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
