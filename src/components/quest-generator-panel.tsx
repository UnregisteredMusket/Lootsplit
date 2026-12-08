import { useState } from "react";
import { Dices } from "lucide-react";
import { Button } from "./ui";
import { SearchSelect } from "./search-select";
import { LocationOptions } from "./market-locations";
import { useQuestCommand } from "./quest-hooks";
import { useEconomy } from "@/lib/quire/economy-context";
import { rngFrom } from "@/lib/quire/names";
import { readWorld } from "@/lib/quire/world-schema";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { searchCampaignReference } from "@/lib/quire/cloud-client";
import {
  foeLine,
  generateQuest,
  QUEST_MOTIVATIONS,
  QUEST_TIERS,
  type QuestMotivation,
  type QuestPlan,
  type QuestTier,
} from "@/lib/quire/quest-generator";
import type { CloudTable } from "@/lib/quire/cloud";

async function foeFacts(name: string): Promise<string[] | undefined> {
  for (const edition of ["srd-2024", "srd-2014"] as const) {
    try {
      const page = await searchCampaignReference({ kind: "creatures", edition, query: name, page: 1 });
      const entry = page.entries.find((e) => e.name.toLocaleLowerCase() === name.toLocaleLowerCase()) ?? page.entries[0];
      if (entry) return entry.facts;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Quests → Generate a quest (owner, 2026-12-08: no AI). A basic quest from this campaign's NPCs,
 * places and catalog with an SRD foe found on Open5e, saved as a draft only the DM sees.
 */
export function QuestGeneratorPanel({ table, onCreated }: { table: Pick<CloudTable, "journal">; onCreated: (id: string) => void }) {
  const { catalog } = useEconomy();
  const { busy, run } = useQuestCommand();
  const world = readWorld(table.journal?.world);
  const market = readMarketLocations(table.journal?.market);
  const [motivation, setMotivation] = useState<QuestMotivation | "">(""),
    [giver, setGiver] = useState(""),
    [place, setPlace] = useState(""),
    [tier, setTier] = useState<QuestTier>(1),
    [rewardItem, setRewardItem] = useState(true),
    [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9)),
    [plan, setPlan] = useState<QuestPlan | null>(null),
    [stats, setStats] = useState<"" | "looking" | "found" | "missing">("");

  function roll() {
    const next = seed + 1;
    setSeed(next);
    const made = generateQuest(
      { ...(motivation ? { motivation } : {}), ...(giver ? { giverNpcId: giver } : {}), ...(place ? { placeId: place } : {}), tier, rewardItem },
      { npcs: world.npcs, places: market.locations, catalog },
      rngFrom(next),
      () => crypto.randomUUID(),
    );
    setPlan(made);
    setStats("looking");
    void foeFacts(made.foe).then((facts) => {
      setStats(facts?.length ? "found" : "missing");
      if (facts?.length)
        setPlan((current) =>
          current && current.foe === made.foe && current.draft.title === made.draft.title
            ? {
                ...current,
                draft: { ...current.draft, dmNotes: current.draft.dmNotes?.replace(made.foeLine, foeLine(made.foe, facts)) },
              }
            : current,
        );
    });
  }

  async function save() {
    if (!plan) return;
    const id = crypto.randomUUID();
    if (await run({ id, kind: "quest-save", questId: null, revision: null, quest: plan.draft }, "Quest drafted. Only you can see it.")) {
      setPlan(null);
      onCreated(id);
    }
  }

  const giverName = (id?: string) => world.npcs.find((n) => n.id === id)?.name;
  return (
    <section className="npc-generator" aria-label="Quest generator">
      <p className="text-sm text-muted">
        A basic quest from your NPCs, places and catalog (items ticked for generators), with an SRD
        foe found on Open5e. It is saved as a draft only you can see; edit it like any quest.
      </p>
      <div className="npc-generator-grid">
        <label>
          Motivation
          <select aria-label="Quest motivation" value={motivation} onChange={(e) => setMotivation(e.target.value as QuestMotivation | "")}>
            <option value="">Any</option>
            {QUEST_MOTIVATIONS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quest giver
          <SearchSelect aria-label="Generated quest giver" value={giver} onValueChange={setGiver}>
            <option value="">Any living NPC</option>
            {world.npcs
              .filter((n) => !n.deceased)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
          </SearchSelect>
        </label>
        <label>
          Where it leads
          <SearchSelect aria-label="Generated quest place" value={place} onValueChange={setPlace}>
            <option value="">Any place</option>
            {LocationOptions({ market })}
          </SearchSelect>
        </label>
        <label>
          Party level
          <select aria-label="Party level" value={tier} onChange={(e) => setTier(Number(e.target.value) as QuestTier)}>
            {QUEST_TIERS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <input type="checkbox" checked={rewardItem} onChange={(e) => setRewardItem(e.target.checked)} /> Add a catalog
        item to the reward
      </label>
      <Button onClick={roll}>
        <Dices className="size-4" aria-hidden="true" /> {plan ? "Generate another" : "Generate a quest"}
      </Button>
      {plan && (
        <div className="npc-generator-draft" role="region" aria-label="Generated quest draft">
          <h3>{plan.draft.title}</h3>
          <p>{plan.draft.summary}</p>
          <p className="text-sm text-muted">
            {plan.motivation} · {plan.strategy}
            {plan.draft.giverNpcId ? ` · given by ${giverName(plan.draft.giverNpcId)}` : " · no giver (add NPCs first)"}
          </p>
          <ol aria-label="Generated objectives">
            {plan.draft.objectives.map((o) => (
              <li key={o.id}>{o.text}</li>
            ))}
          </ol>
          <p>Reward: {plan.draft.rewardText}</p>
          <details>
            <summary>DM notes</summary>
            <p className="whitespace-pre-wrap">{plan.draft.dmNotes}</p>
          </details>
          <p className="text-sm text-muted" role="status">
            {stats === "looking"
              ? `Looking up ${plan.foe} on Open5e…`
              : stats === "found"
                ? `${plan.foe} found on Open5e.`
                : stats === "missing"
                  ? `Open5e couldn't be reached or has no ${plan.foe}; the SRD name is kept in your notes.`
                  : ""}
          </p>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : "Save as a draft"}
          </Button>
        </div>
      )}
    </section>
  );
}
