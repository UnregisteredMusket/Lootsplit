import { showDice } from "@/lib/dice/dice-events";
import { PlayerDisplayButton } from "../player-display-controller";
import { resultToast } from "@/lib/quire/result-toast";
import { inParty } from "@/lib/quire/character-position";
import { subscribeWorkspaceChanges } from "@/lib/quire/workspace-events";
import { SearchSelect } from "@/components/search-select";
import { playSound } from "@/lib/quire/sound";
import { ImportStatblock } from "./import-statblock";
import { StatBlockBuilder } from "./stat-block-builder";
import { resourceFingerprint } from "@/lib/quire/resource-packs";
import { ResourceCreatures } from "./resource-creatures";
import { usePrefs } from "@/lib/quire/prefs";
import { encounterRequest } from "@/lib/encounters/client";
import { localEncounterRequest } from "@/lib/encounters/local";
import { useSeat } from "@/lib/quire/seat";
import { getCampaigns, serverCampaigns, subscribeCampaigns } from "@/lib/quire/campaigns";
import { useSyncExternalStore } from "react";
import { FantasyIcon } from "@/components/fantasy-icon";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { useDesktop } from "@/lib/quire/use-desktop";
import { HpBar } from "@/components/control-panel/readouts";
import {
  assertMutationScope,
  captureMutationScope,
  getCloudTable,
  getServerCloudTable,
  subscribeCloudTable,
} from "@/lib/quire/cloud-client";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { AppLink } from "@/components/app-link";
import { journalEntryHref } from "@/lib/quire/journal-navigation";
import { z } from "zod";
import { Shield } from "lucide-react";
import { signedInAccountRequest } from "@/lib/account/client";
import { useEconomy } from "@/lib/quire/economy-context";
import { downloadJson, getSeat } from "@/lib/quire/table";
import { formatCoins, formatCopper, fromCopper } from "@/lib/quire/money";
import {
  defaultSplitRule,
  designatedPartyFund,
  partyFunds,
  encounterSplitInput,
  isNpc,
  planCoinSplit,
  ruleLabel,
  splitRecipients,
  type CoinSplitPlan,
  type SplitRule,
  type SplitTable,
} from "@/lib/quire/coin-split";
import { SplitPreview, SplitRecipientPicker, SplitRules } from "@/components/coin-split";
import {
  confirmedLootSummary,
  currentPartyMembers,
  encounterReadiness,
  recipientAwardPreview,
  reviewedPartyPlan,
} from "@/lib/encounters/presentation";
import "./encounter-improvements.css";
import {
  blankEncounter,
  blankCombatant,
  blankLoot,
  encounterSchema,
  combatantSchema,
  generatorSchema,
  estimate,
  nextTurn,
  previousTurn,
  sortInitiative,
  generateEncounter,
  ENEMY_SOURCES,
} from "@/lib/encounters/model.mjs";
import { importedEnemies } from "@/lib/encounters/imported-enemies";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { addCreature, addParty, duplicateCombatant, rollEnemyInitiative, setSide, SIDE_LABEL, SIDE_MARK, sideFields, sideOf, type Side } from "@/lib/encounters/tracker";
import { SideSwitch } from "./side-switch";
import { copyTable, entryRanges, RegionalTableBuilder, SHELF_NAME, TableDieControls, useSavedTables } from "./loot-table-tools";
import { RunTracker } from "./run-tracker";
import { AbilityScores, type TurnStats } from "./combatant-reference";
import { ENCOUNTER_VIRTUAL_MODE, attacksFromSheet, referenceFromText, scoresFromText, sheetDetails, slotsFromText } from "@/lib/encounters/turn";
import { readEncounterView, type EnemyDetail } from "@/lib/quire/encounter-view";
import { duplicateEncounter } from "@/lib/encounters/duplicate";
import {
  assignLoot,
  gpInputText,
  lootValueCopper,
  parseGpValue,
  readLastCoinRecipient,
  recipientSummary,
  rememberCoinRecipient,
  soleOpenEncounter,
  sortForReview,
  valueEcho,
} from "@/lib/encounters/loot-review";
import { FeatureHeader } from "../feature-header";
import { ItemDetailsFields } from "../item-details-fields";
import { itemDetailsLabel } from "@/lib/quire/item-details";
import { EncounterXpChooser, EncounterXpReceiptView, type EncounterXpChoice } from "./encounter-xp";
import { encounterXpReason, type EncounterXpReceipt } from "@/lib/quire/encounter-xp";
type Encounter = z.infer<typeof encounterSchema>;
type Combatant = z.infer<typeof combatantSchema>;
type Filters = z.infer<typeof generatorSchema>;
type Purse = { id: string; name: string; kind: string };
type Campaign = { code: string; name: string; purses: Purse[]; closed?: boolean };
type Summary = {
  id: string;
  code: string;
  name: string;
  status: string;
  updated_at: number;
};
type Detail = {
  readOnly?: boolean;
  id: string;
  code: string;
  body: Encounter;
  revision: number;
  status: string;
  purses: Purse[];
  /** Shared rooms: party membership and split settings for the DM's coin-split preview. */
  splitTable?: SplitTable;
  /** XP from encounters: "milestone" when the party levels by milestones (absent on older servers). */
  xpMode?: "xp" | "milestone";
  award: null | {
    receiptId: string;
    at: number;
    coinShares?: Array<{ purseId: string; copper: number }>;
    coinRemainder?: { purseId: string; copper: number; rule: SplitRule };
    coinSplitId?: string;
    /** Treasure-pool items' fund (prompt 2, phase 2). Absent on older awards. */
    poolFundId?: string;
    /** XP from encounters: what the award gave, once. Absent on older awards and awards without XP. */
    xp?: EncounterXpReceipt;
  };
};
/** Award XP lost a race: what the request that won gave (from the award's receipt). */
function xpAlreadyNotice(xp: EncounterXpReceipt): string {
  return xp.unit === "xp"
    ? `XP was already awarded: ${xp.total.toLocaleString("en-US")} XP. Nothing more was given.`
    : `A milestone was already marked for ${xp.shares.length} ${xp.shares.length === 1 ? "character" : "characters"}. Nothing more was given.`;
}
/** The recipient select's value for "Treasure pool · <fund>" (never a purse ID). */
const POOL_VALUE = "__treasure_pool__";
type Roll = {
  seq: number;
  at: number;
  label: string;
  formula: string;
  source: string;
  total: number;
  dice?: number[];
  mode?: string;
  modifier?: number;
  selected?: number;
  tableId?: string;
  resultName?: string;
  requestKey?: string;
};
const message = (e: unknown) => (e instanceof Error ? e.message : "Unable to complete request.");
const defaults: Filters = {
  partySize: 4,
  level: 1,
  difficulty: "medium",
  mode: "difficulty",
  cr: 1,
  count: 1,
  enemy: "",
  environment: "",
  source: "all",
};
type EnemySource = (typeof ENEMY_SOURCES)[number];
/** The enemy index's Source choices (2026-12-22: every bundled Open5e book and the campaign's imports). */
const ENEMY_SOURCE_LABEL: Record<EnemySource, string> = {
  all: "All sources",
  srd: "Both SRDs",
  "srd-2024": "2024 · SRD 5.2",
  "srd-2014": "2014 · SRD 5.1",
  "third-party": "Third-party books (Tome of Beasts and more)",
  imported: "Imported campaign creatures",
};
type IndexRow = Combatant & { type: string; environments: string; book?: string; edition?: string; imported?: true };
/** Where an index row comes from, shown under it. */
const rowSource = (c: IndexRow) =>
  c.imported
    ? `Imported · ${c.book}`
    : c.edition === "srd-2024"
      ? "SRD 5.2 (2024)"
      : c.edition === "srd-2014"
        ? "SRD 5.1 (2014)"
        : c.book || "Open5e";
const rowKey = (c: IndexRow) => `${c.imported ? "imported" : "open5e"}:${c.sourceKey || c.id}`;
function EnemySourceSelect({ value, onChange }: { value: EnemySource; onChange: (v: EnemySource) => void }) {
  return (
    <label>
      Source
      <select aria-label="Enemy source" value={value} onChange={(e) => onChange(e.target.value as EnemySource)}>
        {ENEMY_SOURCES.map((s) => (
          <option key={s} value={s}>
            {ENEMY_SOURCE_LABEL[s]}
          </option>
        ))}
      </select>
    </label>
  );
}
const n = (value: string) => Number(value) || 0;
/** Q3 remembered choices are per campaign: the room code, or this device campaign. */
const awardMemoryKey = (code: string, campaignId: string) =>
  code === "device" ? `device:${campaignId}` : code;
const unsavedKey = (id: string) => `lootsplit.encounter.unsaved.${id}`;
/** The tracker kept on this device for an encounter, if it is a valid one from the last day. */
function readUnsaved(id: string): Encounter | null {
  try {
    const raw = localStorage.getItem(unsavedKey(id));
    if (!raw) return null;
    const kept = JSON.parse(raw) as { at?: unknown; body?: unknown };
    if (typeof kept.at !== "number" || Date.now() - kept.at > 86400000) return null;
    const parsed = encounterSchema.safeParse(kept.body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function EncounterWorkspace() {
  const seat = useSeat();
  const campaign = useSyncExternalStore(subscribeCampaigns, getCampaigns, serverCampaigns);
  // Read the router's location so the screen also works in a split-view pane.
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const personal = new URLSearchParams(searchStr).get("storage") === "personal";
  if (seat.role !== "dm" && !personal)
    return (
      <section className="encounter-panel">
        <h1>Encounters</h1>
        <p>Only the DM can manage this campaign’s encounters.</p>
      </section>
    );
  return (
    <EncounterLibrary key={`${campaign.activeId}-${seat.role}`} allowDevice={seat.role === "dm"} />
  );
}
function EncounterLibrary({ allowDevice }: { allowDevice: boolean }) {
  const desktop = useDesktop();
  // With an encounter open on a phone, Save in and Import fold behind one button.
  const [libraryOpen, setLibraryOpen] = useState(false);
  const router = useRouter();
  const [library, setLibrary] = useState<{
      campaigns: Campaign[];
      encounters: Summary[];
    } | null>(null),
    [code, setCode] = useState(() =>
      new URLSearchParams(router.state.location.searchStr).get("storage") === "personal"
        ? "personal"
        : "",
    ),
    [selected, setSelected] = useState(""),
    // The Loot & rewards tab when Encounters opened a loot review on its own (D1).
    [openTab, setOpenTab] = useState<{ id: string; tab: string } | null>(null),
    [refresh, setRefresh] = useState(0),
    [error, setError] = useState(""),
    [onlineNotice, setOnlineNotice] = useState(""),
    [busy, setBusy] = useState(false),
    // Select → Delete selected (owner, 2026-12-08: encounters "can be saved to drafts or deleted").
    [choosing, setChoosing] = useState(false),
    [picked, setPicked] = useState<Set<string>>(new Set());
  const selectedCode = useRef(code);
  const deleteMany = async (rows: Summary[]) => {
    const list = rows.filter((r) => r.status !== "awarded");
    if (!list.length) return;
    if (
      !(await requestConfirm({
        title: list.length === 1 ? `Delete ${list[0]!.name}?` : `Delete ${list.length} encounters?`,
        body: "Each encounter, its enemies, loot and roll log are removed for good. Awarded encounters are never deleted.",
        tone: "danger",
        confirmLabel: list.length === 1 ? "Delete encounter" : `Delete ${list.length} encounters`,
      }))
    )
      return;
    setBusy(true);
    setError("");
    let done = 0;
    try {
      // One request per encounter; deleting one already gone is a success, so a retry is safe.
      for (const r of list) {
        await encounterRequest("encounters/delete", { id: r.id });
        done++;
      }
      resultToast(list.length === 1 ? "Encounter deleted." : `${list.length} encounters deleted.`);
      setPicked(new Set());
      setChoosing(false);
      if (list.some((r) => r.id === selected)) setSelected("");
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Could not delete."} ${done} of ${list.length} deleted.`);
    } finally {
      setBusy(false);
      setRefresh((v) => v + 1);
    }
  };
  selectedCode.current = code;
  const dirty = useRef(false),
    createKey = useRef(""),
    autoOpened = useRef(false);
  useEffect(
    () =>
      subscribeWorkspaceChanges((change) => {
        if (change.kind === "data" && !dirty.current) setRefresh((value) => value + 1);
      }),
    [],
  );
  useEffect(() => {
    const c = new AbortController();
    type Library = { campaigns: Campaign[]; encounters: Summary[] };
    const local = (
      allowDevice
        ? localEncounterRequest<Library>("encounters")
        : Promise.resolve<Library>({ campaigns: [], encounters: [] })
    ).then((data) => {
      if (!c.signal.aborted) {
        setLibrary((previous) =>
          previous
            ? {
                ...previous,
                encounters: [
                  ...data.encounters,
                  ...previous.encounters.filter((r) => r.code !== "device"),
                ],
              }
            : data,
        );
        setCode(
          (v) =>
            v ||
            (getCloudTable().joined ? getCloudTable().code : allowDevice ? "device" : "personal"),
        );
      }
      return data;
    });
    let onlineFailed = false;
    Promise.all([
      local,
      // Signed-out guests skip the read (no 401 in their console) and see the same notice.
      signedInAccountRequest<Library>("encounters", undefined, c.signal).catch((e: unknown) => {
        // Keep the device fallback, but say that online encounters are missing.
        if (!c.signal.aborted && (e as { name?: string } | null)?.name !== "AbortError")
          onlineFailed = true;
        return null;
      }),
    ])
      .then(([local, cloud]) => ({
        campaigns: [...local.campaigns, ...(cloud?.campaigns || [])],
        encounters: [...local.encounters, ...(cloud?.encounters || [])],
      }))
      .then((data) => {
        if (c.signal.aborted) return;
        setLibrary(data);
        setOnlineNotice(
          onlineFailed
            ? "Online encounters are unavailable right now; showing encounters saved on this device."
            : "",
        );
        const current = getCloudTable().code;
        setCode(
          (v) =>
            (data.campaigns.some((c) => c.code === v) ? v : "") ||
            data.campaigns.find((x) => x.code === current)?.code ||
            data.campaigns[0]?.code ||
            "",
        );
        const params = new URLSearchParams(router.state.location.searchStr);
        const linked = data.encounters.find((x) => x.id === params.get("encounter"));
        if (linked) {
          setCode(linked.code);
          setSelected((v) => v || linked.id);
        } else if (params.has("resume") || params.has("review")) {
          const eligible = data.encounters.filter(
            (x) =>
              x.code === (selectedCode.current || (getCloudTable().joined ? current : "device")) &&
              x.status !== "awarded",
          );
          const match =
            eligible.find((x) => x.status === (params.has("review") ? "review" : "active")) ||
            eligible[0];
          if (match) setSelected((v) => v || match.id);
        } else if (!autoOpened.current) {
          // Design D1: with exactly one active battle or loot review, open it instead of the list.
          const sole = soleOpenEncounter(
            data.encounters,
            selectedCode.current || (getCloudTable().joined ? current : "device"),
          );
          if (sole) {
            if (sole.status === "review") setOpenTab((open) => open ?? { id: sole.id, tab: "loot" });
            setSelected((v) => v || sole.id);
          }
        }
        autoOpened.current = true;
        setError("");
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(message(e));
      });
    return () => c.abort();
  }, [refresh, allowDevice]); // Destination changes do not reload or discard an open draft.
  async function canLeave() {
    return (
      !dirty.current ||
      (await requestConfirm({
        title: "Discard unsaved encounter changes?",
        body: "Export your draft first if you want to keep it.",
        tone: "discard",
      }))
    );
  }
  async function create(encounter = blankEncounter(), start = false) {
    if (!(await canLeave())) return;
    setBusy(true);
    setError("");
    try {
      createKey.current ||= crypto.randomUUID();
      const r = await encounterRequest<{ id: string }>("encounters/create", {
        code,
        id: createKey.current,
        encounter,
      });
      createKey.current = "";
      if (start) {
        // Quick encounter: running at once, with no save or start step.
        const made = await encounterRequest<{ revision: number }>("encounters/detail", { id: r.id });
        await encounterRequest("encounters/start", { id: r.id, revision: made.revision });
      }
      dirty.current = false;
      setSelected(r.id);
      setRefresh((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const canCreate = !!library?.campaigns.some((c) => c.code === code && !c.closed);
  // From the start screen: a running encounter opens on its tracker alone, or with its tools
  // (Save encounter, the tabs, the rest) open.
  async function openRunning(id: string, tools: boolean) {
    if (!(await canLeave())) return;
    try {
      localStorage.setItem("lootsplit.encounter.run-tools", tools ? "open" : "closed");
    } catch {
      // Private browsing: the tracker opens as it was last left.
    }
    dirty.current = false;
    setSelected(id);
  }
  // Start encounter from the list: the saved draft starts as it stands and its tracker opens.
  async function startSaved(id: string) {
    if (!(await canLeave())) return;
    setBusy(true);
    setError("");
    try {
      const saved = await encounterRequest<{ revision: number }>("encounters/detail", { id });
      await encounterRequest("encounters/start", { id, revision: saved.revision });
      dirty.current = false;
      setSelected(id);
      setRefresh((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="character-play encounter-workspace" aria-label="DM encounters">
      <FeatureHeader
        eyebrow="Combat"
        title="Encounters"
        subtitle="Prepare the opposition. Run the battle. Review the spoils."
        primary={
          <span className="encounter-badge">
            <Shield size={16} /> DM only
          </span>
        }
      />
      {error && (
        <p role="alert" className="character-error">
          {error}
        </p>
      )}
      {onlineNotice && (
        <p role="status" className="encounter-notice">
          {onlineNotice}
        </p>
      )}
      {!library ? (
        <p>Loading encounters…</p>
      ) : (
        <>
          <div
            className={`character-toolbar encounter-library-bar${selected && !desktop && !libraryOpen ? " is-folded" : ""}`}
          >
            {selected && !desktop && (
              <button type="button" aria-expanded={libraryOpen} onClick={() => setLibraryOpen((open) => !open)}>
                Save in &amp; import
              </button>
            )}
            <label>
              Save in
              <SearchSelect
                aria-label="Save in"
                value={code}
                onValueChange={async (selectedValue) => {
                  if (await canLeave()) {
                    dirty.current = false;
                    createKey.current = "";
                    setCode(selectedValue);
                    setSelected("");
                  }
                }}
              >
                {library.campaigns.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                    {c.closed ? " · closed" : ""}
                    {!["device", "personal"].includes(c.code) ? ` · ${c.code}` : ""}
                  </option>
                ))}
              </SearchSelect>
            </label>
            {selected && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    if (!(await canLeave())) return;
                    dirty.current = false;
                    setSelected("");
                    setRefresh((v) => v + 1);
                  }}
                >
                  Back to saved encounters
                </button>
                <button disabled={busy || !canCreate} onClick={() => void create()}>
                  <FantasyIcon ui="Encounters" size={22} /> New encounter
                </button>
                <button disabled={busy || !canCreate} onClick={() => void create({ ...blankEncounter(), name: "Quick encounter", quick: true }, true)}>
                  Quick encounter
                </button>
              </>
            )}
            <label className="encounter-import">
              Import encounter JSON
              <input
                type="file"
                accept=".json,application/json"
                disabled={busy || !library.campaigns.some((c) => c.code === code && !c.closed)}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    if (file.size > 500000)
                      throw new Error("Encounter imports must be under 500 KB.");
                    const v = JSON.parse(await file.text());
                    const body = encounterSchema.parse(v.body || v);
                    await create({
                      ...body,
                      coinPurseId: "",
                      loot: body.loot
                        .filter((item) => !item.sourceTableId)
                        .map((item) => ({ ...item, purseId: "" })),
                      tables: body.tables.map((t) => ({
                        ...t,
                        selected: null,
                        entries: t.entries.map((entry) => ({
                          ...entry,
                          loot: { ...entry.loot, purseId: "" },
                        })),
                      })),
                    });
                  } catch (err) {
                    setError(message(err));
                  }
                }}
              />
            </label>
          </div>
          <p className="text-sm text-muted">
            {!library.campaigns.length
              ? "Sign in to load your account drafts."
              : code === "device"
                ? "Saved in your owned device campaign. Build offline here, or import an exported encounter."
                : code === "personal"
                  ? "Saved to your account. Export a draft to import it into the app or a DM campaign."
                  : "Saved to this multiplayer DM campaign."}{" "}
            <Link to="/account">My account</Link>
          </p>
          {/* The start screen (proposal 6, owner 2026-12-22): what is running first, then Quick
              encounter, then the saved encounters, each draft with Start encounter. */}
          {!selected && (
            <div className="encounter-start">
              {library.encounters
                .filter((r) => r.code === code && r.status === "active")
                .map((r) => (
                  <div key={r.id} className="encounter-start-running" role="group" aria-label={`Running: ${r.name}`}>
                    <p>
                      <strong>{r.name}</strong>
                      <span>active · {new Date(r.updated_at).toLocaleDateString()}</span>
                    </p>
                    <button type="button" className="primary" disabled={busy} onClick={() => void openRunning(r.id, false)}>
                      Open the Battle tracker
                    </button>
                    <button type="button" disabled={busy} onClick={() => void openRunning(r.id, true)}>
                      Encounter tools
                    </button>
                  </div>
                ))}
              <div className="encounter-start-new">
                <button type="button" className="encounter-start-quick" disabled={busy || !canCreate} onClick={() => void create({ ...blankEncounter(), name: "Quick encounter", quick: true }, true)}>
                  Quick encounter
                </button>
                <button type="button" disabled={busy || !canCreate} onClick={() => void create()}>
                  <FantasyIcon ui="Encounters" size={22} /> New encounter
                </button>
              </div>
            </div>
          )}
          <div className={`encounter-layout${selected ? "" : " is-start"}`}>
            <aside className="encounter-library">
              <details open={!selected || desktop}>
                <summary>Saved encounters</summary>
                <h2 className="sr-only">Saved encounters</h2>
                <p className="text-sm text-muted">
                  Build a new encounter or open a saved one. To award treasure, run the encounter in
                  a campaign.
                </p>
                {library.encounters.some((r) => r.code === code && r.status !== "awarded") && (
                  <div className="encounter-select-bar" role="group" aria-label="Select encounters">
                    <button type="button" aria-pressed={choosing} onClick={() => { setChoosing(!choosing); setPicked(new Set()); }}>
                      {choosing ? "Done selecting" : "Select"}
                    </button>
                    {choosing && (
                      <button
                        type="button"
                        className="encounter-delete"
                        disabled={!picked.size || busy}
                        onClick={() => void deleteMany(library.encounters.filter((r) => picked.has(r.id)))}
                      >
                        Delete selected{picked.size ? ` (${picked.size})` : ""}
                      </button>
                    )}
                  </div>
                )}
                {sortForReview(library.encounters.filter((r) => r.code === code)).map((r) => (
                  <div key={r.id} className={choosing ? "encounter-pick-row" : "contents"}>
                  {choosing && (
                    <input
                      type="checkbox"
                      className="encounter-pick"
                      aria-label={`Select ${r.name}`}
                      disabled={r.status === "awarded"}
                      title={r.status === "awarded" ? "Awarded encounters back their receipts and can't be deleted." : undefined}
                      checked={picked.has(r.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(r.id);
                        else next.delete(r.id);
                        setPicked(next);
                      }}
                    />
                  )}
                  {!selected && !choosing && r.status === "draft" && r.name !== SHELF_NAME && (
                    <button type="button" className="encounter-start-go" disabled={busy} aria-describedby={`saved-encounter-${r.id}`} onClick={() => void startSaved(r.id)}>
                      Start encounter
                    </button>
                  )}
                  <button
                    key={r.id}
                    id={`saved-encounter-${r.id}`}
                    className={`encounter-library-row${r.status === "review" ? " is-loot-review" : ""}`}
                    aria-pressed={selected === r.id}
                    onClick={async () => {
                      if (await canLeave()) {
                        dirty.current = false;
                        setOpenTab(r.status === "review" ? { id: r.id, tab: "loot" } : null);
                        setSelected(r.id);
                      }
                    }}
                  >
                    <strong>
                      {r.name}
                      {r.status === "review" && <span className="loot-review-badge">Loot review</span>}
                    </strong>
                    <span>
                      {r.status === "review" ? "Ready for loot review" : r.status} ·{" "}
                      {new Date(r.updated_at).toLocaleDateString()}
                    </span>
                  </button>
                  </div>
                ))}
                {!library.encounters.some((r) => r.code === code) && <p>No encounters yet.</p>}
              </details>
            </aside>
            {selected ? (
              <EncounterEditor
                key={selected}
                id={selected}
                initialTab={openTab?.id === selected ? openTab.tab : undefined}
                onDirty={(v) => {
                  dirty.current = v;
                }}
                onSaved={() => setRefresh((v) => v + 1)}
                onDuplicate={(body) => void create(duplicateEncounter(body))}
                onDeleted={() => {
                  setSelected("");
                  setRefresh((v) => v + 1);
                  resultToast("Encounter deleted.");
                }}
              />
            ) : library.encounters.some((r) => r.code === code) ? null : (
              <div className="encounter-panel encounter-empty">
                <FantasyIcon ui="Encounters" size={40} />
                <h2>Set the scene</h2>
                <p>
                  Create an encounter, choose enemies from the index or generator, and attach loot
                  before play. Physical dice and manually entered results are always available to
                  the DM.
                </p>
                <button disabled={busy || !canCreate} onClick={() => void create()}>
                  Build an encounter
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
function EncounterEditor({
  id,
  initialTab,
  onDirty,
  onSaved,
  onDuplicate,
  onDeleted,
}: {
  id: string;
  initialTab?: string;
  onDirty: (v: boolean) => void;
  onSaved: () => void;
  /** After Delete encounter: the workspace closes the editor and reloads the list. */
  onDeleted?: () => void;
  /** Duplicate (design Q9): create a fresh draft from this saved encounter, with its loot. */
  onDuplicate?: (body: Encounter) => void;
}) {
  const seat = useSeat();
  const router = useRouter();
  const cloud = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const loadedCampaignId = useRef(getCampaigns().activeId);
  const { prefs, setPrefs } = usePrefs();
  const wide = useDesktop();
  const [moreActions, setMoreActions] = useState(false);
  const [importing, setImporting] = useState(false),
    [chosenParty, setChosenParty] = useState<string[]>([]);
  // Opening an encounter on a phone brings it to the top of the screen, once it has loaded.
  const editorTop = useRef<HTMLDivElement>(null),
    broughtUp = useRef(false);
  const manual = prefs.rollMode === "manual";
  const setManual = (value: boolean) => setPrefs({ rollMode: value ? "manual" : "virtual" });
  const [tableTotals, setTableTotals] = useState<Record<string, string>>({});
  const [detail, setDetail] = useState<Detail | null>(null),
    [draft, setDraft] = useState<Encounter | null>(null),
    [tab, setTab] = useState(
      () =>
        initialTab ??
        (new URLSearchParams(router.state.location.searchStr).has("review") ? "loot" : "battle"),
    ),
    [expanded, setExpanded] = useState(""),
    [hpAmount, setHpAmount] = useState(1),
    [trackerHelp, setTrackerHelp] = useState(false),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [justAdded, setJustAdded] = useState(""),
    [reload, setReload] = useState(0),
    [filters, setFilters] = useState<Filters>(defaults),
    [index, setIndex] = useState<IndexRow[]>([]),
    [indexMore, setIndexMore] = useState(false),
    [indexPage, setIndexPage] = useState(0),
    [querying, setQuerying] = useState(false),
    [rolls, setRolls] = useState<Roll[]>([]),
    [moreRolls, setMoreRolls] = useState(false),
    [rollLabel, setRollLabel] = useState("Encounter roll"),
    [formula, setFormula] = useState("1d20"),
    [total, setTotal] = useState(""),
    [lootSearch, setLootSearch] = useState(""),
    [showPartyReview, setShowPartyReview] = useState(false),
    [selectedMembers, setSelectedMembers] = useState<string[]>([]),
    [planningLevel, setPlanningLevel] = useState(1),
    [summarySessionId, setSummarySessionId] = useState(""),
    // Loot review multi-select (Q2): which loot rows "Assign selected to…" applies to. Draft only.
    [picked, setPicked] = useState<string[]>([]),
    [lastCoinRecipient, setLastCoinRecipient] = useState(""),
    // XP from encounters: the DM's choice, sent with the award (never stored in the draft).
    [xpChoice, setXpChoice] = useState<EncounterXpChoice>({ input: null, problem: "" });
  const editing = useRef(false);
  editing.current = dirty || busy;
  useEffect(
    () =>
      subscribeWorkspaceChanges((change) => {
        if (change.kind === "data" && !editing.current) setReload((value) => value + 1);
      }),
    [],
  );
  const pendingRoll = useRef<{
    path: string;
    body: Record<string, unknown>;
  } | null>(null);
  const {
    catalog,
    purses,
    journal,
    ready: economyReady,
    commandOutcome,
    holdings,
    shops,
    stock,
    reload: reloadEconomy,
  } = useEconomy();
  const [srdStats, setSrdStats] = useState<Map<string, { scores: Record<string, number>; speed: string; type: string; environments: string[]; traits?: string[] }>>(new Map());
  // The third-party books' stats (a 5.8 MB file) load only once one of their creatures is here.
  const [needThirdPartyStats, setNeedThirdPartyStats] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([import("@/lib/encounters/index.mjs"), import("@/lib/encounters/bundled-creatures")])
      .then(([m, b]) => m.creatureStats({ bundled: () => b.bundledCreatures({ thirdParty: needThirdPartyStats }) }))
      .then((map) => live && setSrdStats(map));
    return () => {
      live = false;
    };
  }, [needThirdPartyStats]);
  const hasThirdParty = !!draft?.combatants.some((c) => c.sourceKey && !/^srd[-_]/.test(c.sourceKey) && /^[a-z0-9-]+_/.test(c.sourceKey));
  useEffect(() => {
    if (hasThirdParty) setNeedThirdPartyStats(true);
  }, [hasThirdParty]);
  // The campaign's shelf of saved loot tables, read when Loot & rewards opens.
  const savedTables = useSavedTables(detail?.code, tab === "loot", onSaved);
  // Only the latest detail/log response may apply; local requests ignore the abort signal.
  const detailRequest = useRef(0),
    logRequest = useRef(0),
    discardDraft = useRef(true),
    loadedId = useRef(id);
  useEffect(() => {
    const c = new AbortController();
    const request = ++detailRequest.current;
    // First load, explicit Reload, or a different encounter always replaces the draft.
    const replace = discardDraft.current || loadedId.current !== id;
    discardDraft.current = false;
    loadedId.current = id;
    encounterRequest<Detail>("encounters/detail", { id }, c.signal)
      .then((d) => {
        if (c.signal.aborted || request !== detailRequest.current) return;
        // A background refresh must not overwrite edits begun while it was in flight.
        if (!replace && editing.current) return;
        setDetail(d);
        // A running tracker that had not been saved when the page went away is put back.
        const kept = d.status === "active" && !d.readOnly ? readUnsaved(id) : null;
        const restored = kept && JSON.stringify(kept) !== JSON.stringify(d.body) ? kept : null;
        setDraft(restored ?? d.body);
        setFilters({
          ...defaults,
          partySize: d.body.partySize,
          level: d.body.level,
          difficulty: d.body.difficulty,
        });
        setDirty(!!restored);
        if (restored) setNotice("The tracker was put back as it stood on this device; it had not been saved when the page closed. It is being saved now.");
        setShowPartyReview(false);
        setSelectedMembers([]);
        setSummarySessionId("");
        setPicked([]);
        setLastCoinRecipient(readLastCoinRecipient(awardMemoryKey(d.code, loadedCampaignId.current)));
        onDirty(!!restored);
        setError("");
      })
      .catch((e) => {
        if (!c.signal.aborted && request === detailRequest.current) setError(message(e));
      });
    return () => c.abort();
  }, [id, reload]); // callback only updates parent's ref
  useEffect(() => {
    const c = new AbortController();
    const request = ++logRequest.current;
    encounterRequest<{ rolls: Roll[]; more: boolean }>("encounters/log", { id }, c.signal)
      .then((r) => {
        if (c.signal.aborted || request !== logRequest.current) return;
        setRolls(r.rolls);
        setMoreRolls(r.more);
      })
      .catch((e) => {
        if (!c.signal.aborted && request === logRequest.current) setError(message(e));
      });
    return () => c.abort();
  }, [id, reload]);
  // While an encounter runs the screen is the tracker alone (owner, 2026-12-21: "The navigation
  // is way too complicated"); everything else is one tap away under Encounter tools.
  const running = detail?.status === "active";
  // Whether the tools are open is remembered on the device.
  const [runTools, setRunToolsState] = useState(() => {
    try {
      return localStorage.getItem("lootsplit.encounter.run-tools") === "open";
    } catch {
      return false;
    }
  });
  const setRunTools = (next: boolean | ((was: boolean) => boolean)) =>
    setRunToolsState((was) => {
      const open = typeof next === "function" ? next(was) : next;
      try {
        localStorage.setItem("lootsplit.encounter.run-tools", open ? "open" : "closed");
      } catch {
        // Not remembered; the button still works for this visit.
      }
      return open;
    });
  useEffect(() => {
    if (running && !runTools && tab !== "battle") setTab("battle");
  }, [running, runTools]); // eslint-disable-line react-hooks/exhaustive-deps
  // While an encounter is running, changes save by themselves shortly after the last one, without
  // locking the tracker or replacing what is on screen. After the owner lost a turn order to a
  // reload in a real game (2026-12-21) it never gives up: a failed save is tried again (sooner
  // at first, then every 30 seconds), a save refused because the row moved on is repeated on the
  // row as it stands (this device is the one running the fight), and until a save lands the
  // tracker is also kept on this device and put back when the encounter is opened again.
  const detailNow = useRef(detail);
  detailNow.current = detail;
  const draftNow = useRef(draft),
    quietSaving = useRef(false),
    [autosaveStopped, setAutosaveStopped] = useState(false),
    [saveFails, setSaveFails] = useState(0),
    [quietBusy, setQuietBusy] = useState(false),
    [saveTick, setSaveTick] = useState(0);
  draftNow.current = draft;
  useEffect(() => {
    if (!detail || !draft || detail.status !== "active" || !dirty || busy || autosaveStopped) return;
    if (detail.readOnly) return;
    const body = draft,
      revision = detail.revision;
    const timer = setTimeout(
      async () => {
        if (quietSaving.current) return;
        quietSaving.current = true;
        setQuietBusy(true);
        const landed = (at: number) => {
          setDetail((now) => (now && now.id === id ? { ...now, body, revision: at + 1 } : now));
          if (draftNow.current === body) {
            setDirty(false);
            onDirty(false);
          }
          if (saveFails) setError("");
          setSaveFails(0);
          onSaved();
        };
        try {
          await encounterRequest("encounters/save", { id, revision, encounter: body });
          landed(revision);
        } catch (first) {
          try {
            // Refused or lost. If the saved row has moved on, save on top of it as it stands.
            const fresh = await encounterRequest<Detail>("encounters/detail", { id });
            if (fresh.status !== "active" || fresh.revision === revision) throw first;
            await encounterRequest("encounters/save", { id, revision: fresh.revision, encounter: body });
            landed(fresh.revision);
          } catch (e) {
            setSaveFails((n) => n + 1);
            setError(`${message(e)} The tracker is kept on this device and saving is tried again by itself.`);
          }
        } finally {
          quietSaving.current = false;
          setQuietBusy(false);
          setSaveTick((t) => t + 1);
        }
      },
      saveFails ? Math.min(30000, 2000 * 2 ** saveFails) : 1500,
    );
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, detail?.status, detail?.revision, autosaveStopped, saveTick, saveFails]); // eslint-disable-line react-hooks/exhaustive-deps
  // The safety copy: a running tracker with unsaved changes is written to this device on every
  // change and cleared once saved. Opening the encounter again puts it back (see the load).
  useEffect(() => {
    if (!detail || !draft || detail.id !== id) return;
    try {
      if (detail.status === "active" && dirty && !detail.readOnly)
        localStorage.setItem(unsavedKey(id), JSON.stringify({ at: Date.now(), body: draft }));
      else localStorage.removeItem(unsavedKey(id));
    } catch {
      // No storage on this device: the automatic save above is the only copy.
    }
  }, [draft, dirty, detail?.status, detail?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A party character's HP in the tracker is their character sheet's (owner, 2026-12-18).
  // Damage and healing go to the sheet through the same authoritative save the sheet uses
  // (temporary HP first), one at a time; the tracker then follows the sheet.
  const sheetQueue = useRef<Promise<void>>(Promise.resolve()),
    sheetWrites = useRef(0);
  const sheetHp = (purseId: string, delta: number) => {
    sheetWrites.current++;
    sheetQueue.current = sheetQueue.current.then(async () => {
      try {
        const { characterRequest } = await import("@/lib/characters/campaign-client");
        type Play = { hp: number; maxHp: number; tempHp: number };
        const sheet = (await characterRequest<{ body: Play }>("sheets/detail", { id: `party:${purseId}` })).body;
        const damage = Math.max(0, -delta);
        const next =
          delta < 0
            ? {
                ...sheet,
                tempHp: Math.max(0, sheet.tempHp - damage),
                hp: Math.max(0, sheet.hp - Math.max(0, damage - sheet.tempHp)),
              }
            : { ...sheet, hp: Math.min(sheet.maxHp, sheet.hp + delta) };
        await characterRequest("sheets/save", { id: `party:${purseId}`, before: sheet, sheet: next });
        await reloadEconomy();
      } catch (e) {
        setError(message(e));
      } finally {
        sheetWrites.current--;
        setSaveTick((t) => t + 1);
      }
    });
  };
  // A party character's spell slots are their sheet's too: one used or given back, through the
  // same save, in the same queue.
  const sheetSlot = (purseId: string, level: number, delta: 1 | -1, resource?: string) => {
    sheetWrites.current++;
    sheetQueue.current = sheetQueue.current.then(async () => {
      try {
        const { characterRequest } = await import("@/lib/characters/campaign-client");
        type Slots = {
          slots: { level: number; max: number; used: number }[];
          resources: { name: string; max: number; current: number }[];
        };
        const sheet = (await characterRequest<{ body: Slots }>("sheets/detail", { id: `party:${purseId}` })).body;
        // A resource used takes one from what is left; a slot used adds one to those used.
        const next = resource
          ? {
              ...sheet,
              resources: sheet.resources.map((r) =>
                r.name === resource ? { ...r, current: Math.max(0, Math.min(r.max, r.current - delta)) } : r,
              ),
            }
          : {
              ...sheet,
              slots: sheet.slots.map((s) =>
                s.level === level ? { ...s, used: Math.max(0, Math.min(s.max, s.used + delta)) } : s,
              ),
            };
        await characterRequest("sheets/save", { id: `party:${purseId}`, before: sheet, sheet: next });
        await reloadEconomy();
      } catch (e) {
        setError(message(e));
      } finally {
        sheetWrites.current--;
        setSaveTick((t) => t + 1);
      }
    });
  };
  useEffect(() => {
    if (!detail || !draft || detail.status !== "active" || detail.readOnly || sheetWrites.current) return;
    let changed = false;
    const combatants = draft.combatants.map((c) => {
      const sheet = purses.find((p) => p.id === c.id && p.kind === "character")?.sheet;
      if (!sheet || !Number.isSafeInteger(sheet.maxHp) || sheet.maxHp < 1) return c;
      const hp = Math.max(0, Math.min(sheet.maxHp, sheet.hp));
      if (c.hp === hp && c.maxHp === sheet.maxHp) return c;
      changed = true;
      return { ...c, hp, maxHp: sheet.maxHp };
    });
    if (changed) change({ ...draft, combatants });
  }, [purses, detail?.status, saveTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!detail || wide || broughtUp.current) return;
    broughtUp.current = true;
    editorTop.current?.scrollIntoView?.({ block: "start" });
  }, [detail, wide]);
  // What players see (encounter-view.ts; owner, 2026-12-18): while the encounter runs in a live
  // shared campaign, the tracker shares the order, the round and the turn. Hidden combatants are
  // left out here, so they never leave this device; the server decides which HP each seat reads.
  const sharedView = readEncounterView((journal as { encounterView?: unknown }).encounterView);
  const canShare =
    !!detail &&
    !detail.readOnly &&
    cloud.joined &&
    cloud.live &&
    cloud.role === "dm" &&
    cloud.code === detail.code &&
    getCampaigns().activeId === loadedCampaignId.current;
  const wantedView =
    canShare && draft && detail?.status === "active" && draft.playerView?.share !== false
      ? {
          id,
          round: draft.round,
          activeId: draft.combatants.some((c) => c.id === draft.activeId && !c.hidden) ? draft.activeId : "",
          enemies: (draft.playerView?.enemies ?? "name") as EnemyDetail,
          entries: draft.combatants
            .filter((c) => !c.hidden)
            .map((c) => ({
              id: c.id,
              name: c.name,
              side: c.side,
              ...(purses.some((p) => p.id === c.id && p.kind === "character") ? { purseId: c.id } : {}),
              hp: c.hp,
              maxHp: c.maxHp,
              ...(c.neutral ? { neutral: true } : {}),
              ...(c.initiative !== null ? { initiative: c.initiative } : {}),
            })),
        }
      : null;
  const wantedKey = wantedView ? JSON.stringify(wantedView) : "";
  const sharedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!detail || !canShare) return;
    // Nothing to share and nothing of this encounter's shared: leave another encounter's alone.
    if (!wantedView && sharedView?.id !== id) return;
    if (sharedKey.current === wantedKey) return;
    const view = wantedView;
    const timer = setTimeout(
      () => {
        sharedKey.current = wantedKey;
        commandOutcome({ id: crypto.randomUUID(), kind: "encounter-view", view }).catch((e) => {
          sharedKey.current = null;
          setError(message(e));
        });
      },
      view ? 1200 : 0,
    );
    return () => clearTimeout(timer);
  }, [wantedKey, canShare, sharedView?.id, detail?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const askInitiative = async (open: boolean) => {
    try {
      if (open && wantedView) {
        sharedKey.current = wantedKey;
        await commandOutcome({ id: crypto.randomUUID(), kind: "encounter-view", view: wantedView });
      }
      await commandOutcome({ id: crypto.randomUUID(), kind: "encounter-initiative-call", open });
    } catch (e) {
      setError(message(e));
    }
  };
  // Initiative totals the players entered fill their characters' scores.
  const calling = sharedView?.id === id ? sharedView.call : undefined;
  const rollsKey = JSON.stringify(calling?.rolls ?? {});
  useEffect(() => {
    if (!detail || !draft || detail.status !== "active" || !calling) return;
    let changed = false;
    const combatants = draft.combatants.map((c) => {
      const total = calling.rolls[c.id];
      if (total === undefined || c.initiative === total) return c;
      changed = true;
      return { ...c, initiative: total };
    });
    if (changed) change({ ...draft, combatants });
  }, [rollsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useDraftGuard(dirty, "encounter");
  function change(next: Encounter) {
    editing.current = true;
    setDraft(next);
    setDirty(true);
    onDirty(true);
    setNotice("");
  }
  async function action(path: string, extra: Record<string, unknown> = {}): Promise<boolean> {
    if (!detail || !draft) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Let an automatic save that is already on its way finish first.
      for (let wait = 0; quietSaving.current && wait < 100; wait++)
        await new Promise((done) => setTimeout(done, 50));
      const outcome = await encounterRequest<{ award?: Detail["award"]; duplicate?: boolean } | undefined>(
        `encounters/${path}`,
        {
          id,
          // The latest revision: an automatic save may have finished since this render.
          revision: detailNow.current?.revision ?? detail.revision,
          ...extra,
        },
      );
      // Award XP: a concurrent request (another tab or device) can win the race. Then this one
      // gave nothing, and the notice reports what the winner gave, never this DM's own total.
      const xpAlready = path === "award-xp" && outcome?.duplicate ? outcome.award?.xp : undefined;
      // The mutation succeeded. Apply the server's copy as before; only if that follow-up read
      // fails, mark the draft saved anyway so a retry does not conflict.
      let refreshed = true;
      try {
        const saved = await encounterRequest<Detail>("encounters/detail", { id });
        detailNow.current = saved; // a follow-up action in the same tap sends this revision
        setDetail(saved);
        setDraft(saved.body);
      } catch {
        refreshed = false;
        if (path === "save" && extra.encounter) {
          // A save increments the revision by exactly one on both server and device stores.
          const body = extra.encounter as Encounter;
          // Only if no newer copy arrived meanwhile.
          setDetail((current) =>
            current && current.revision === detail.revision
              ? { ...current, body, revision: detail.revision + 1 }
              : current,
          );
        }
      }
      setDirty(false);
      onDirty(false);
      setAutosaveStopped(false);
      onSaved();
      if ((path === "award" || path === "award-xp") && id.startsWith("local-")) await reloadEconomy();
      if (path === "award") {
        void playSound("loot");
        // Result toast (design D9). An award is locked against a second one and has no reversal
        // command, so it offers its receipt (shown on this page) and no Undo.
        resultToast("Loot awarded.", {
          receipt: () => {
            const receipt = document.querySelector<HTMLElement>(".encounter-award-receipt");
            if (!receipt) return;
            receipt.tabIndex = -1;
            receipt.scrollIntoView({ block: "center" });
            receipt.focus({ preventScroll: true });
          },
        });
      }
      setNotice(
        !refreshed
          ? xpAlready
            ? `${xpAlreadyNotice(xpAlready)} Refresh to see it.`
            : "Saved. Refresh to see the latest version."
          : path === "award"
            ? "Loot transferred. This encounter cannot award loot again. The party received these rewards: open the receipt to see where the items and coins went."
            : xpAlready
              ? xpAlreadyNotice(xpAlready)
              : path === "award-xp"
                ? "XP awarded. This encounter cannot award XP again."
            : path === "conclude"
              ? "Encounter concluded. Review recipients and loot before transferring."
              : "Encounter saved.",
      );
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function publishAwardSummary() {
    if (!detail) return;
    const initial = confirmedLootSummary(detail);
    if (!initial) return;
    const activeCampaignId = loadedCampaignId.current;
    const sourceCode = detail.code;
    const contextMatches = () => {
      const current = getCloudTable();
      return (
        getCampaigns().activeId === activeCampaignId &&
        getSeat().role === "dm" &&
        (sourceCode === "device"
          ? !current.joined
          : current.joined && current.role === "dm" && current.code === sourceCode)
      );
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const mutationScope = captureMutationScope();
      if (!contextMatches())
        throw new Error(
          "Resume this encounter’s campaign before adding its summary to the journal.",
        );
      // A failed/lost award reply never authorizes publication. Read its stored receipt again.
      const confirmed = await encounterRequest<Detail>("encounters/detail", { id });
      const summary = confirmedLootSummary(confirmed);
      if (
        !summary ||
        confirmed.id !== detail.id ||
        confirmed.code !== sourceCode ||
        summary.receiptId !== initial.receiptId
      )
        throw new Error(
          "The award could not be confirmed. Reload the encounter before publishing a summary.",
        );
      if (confirmed.readOnly)
        throw new Error("Reopen this campaign before adding its summary to the journal.");
      if (!contextMatches())
        throw new Error(
          "The active campaign changed. Resume the encounter’s campaign and try again.",
        );
      assertMutationScope(mutationScope);
      if (summarySessionId && !journal.sessions.some((session) => session.id === summarySessionId))
        throw new Error("Choose an existing session, or leave the summary unlinked.");
      const outcome = await commandOutcome(
        {
          kind: "journal-note",
          title: summary.title,
          text: summary.text,
          visibility: "party",
          purseId: "",
          reportIds: [],
          provenance: {
            kind: "encounter-loot",
            encounterId: summary.encounterId,
            receiptId: summary.receiptId,
            ...(summarySessionId ? { sessionId: summarySessionId } : {}),
          },
        },
        mutationScope,
      );
      setDetail(confirmed);
      setNotice(
        outcome.status === "committed"
          ? "Loot summary saved in the party journal."
          : getCloudTable().live
            ? "Loot summary is pending. Check or retry Multiplayer sync before repeating it."
            : "Loot summary is pending in this campaign turn. Submit the turn to save it for party readers.",
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function search(generate = false, page = 1) {
    if (!detail || !draft) return;
    setQuerying(true);
    setError("");
    try {
      const f = {
        ...filters,
        partySize: draft.partySize,
        level: draft.level,
        difficulty: draft.difficulty,
      };
      // The campaign's own imported creatures, read on the device (only when this encounter
      // belongs to the campaign open here, as for the Imported campaign creatures section).
      const source = f.source ?? "all";
      const imported =
        source === "all" || source === "imported"
          ? importedEnemies(currentContext ? journal.resourceLibrary : undefined, f)
          : [];
      if (generate) {
        const r =
          source === "imported"
            ? { combatants: generateEncounter(imported, f) as Combatant[] }
            : await encounterRequest<{ combatants: Combatant[] }>("encounters/generate", {
                code: detail.code,
                filters: f,
              });
        if (draft.combatants.length + r.combatants.length > 100)
          throw new Error("An encounter can contain up to 100 combatants.");
        change({
          ...draft,
          combatants: [...draft.combatants, ...r.combatants],
        });
        setNotice(
          `Added ${r.combatants.length} enemies. Review the estimated difficulty and adjust as needed.`,
        );
        // Said right under the button too: the notice above is out of sight on a phone.
        setJustAdded(
          r.combatants.length
            ? `Added ${r.combatants.length} ${r.combatants.length === 1 ? "enemy" : "enemies"}: ${r.combatants.map((c) => c.name).join(", ")}.`
            : "No enemies were added: no creature matched. Change the filters or the target and try again.",
        );
      } else if (source === "imported") {
        setIndex(imported.slice((page - 1) * 20, page * 20));
        setIndexMore(imported.length > page * 20);
        setIndexPage(page);
      } else {
        const r = await encounterRequest<{
          creatures: typeof index;
          more: boolean;
        }>("encounters/index", { code: detail.code, filters: f, page });
        // With All sources the campaign's own imports lead the first page (up to ten).
        setIndex(page === 1 ? [...imported.slice(0, 10), ...r.creatures] : r.creatures);
        setIndexMore(r.more);
        setIndexPage(page);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setQuerying(false);
    }
  }
  async function roll(tableId?: string, retry = false) {
    if (!detail || !draft) return;
    if (!retry && manual) {
      const raw = tableId ? (tableTotals[tableId] ?? "") : total;
      const value = Number(raw);
      const maximum = tableId
        ? (draft.tables
            .find((table) => table.id === tableId)
            ?.entries.reduce((sum, row) => sum + row.weight, 0) ?? 0)
        : 100000;
      const minimum = tableId ? 1 : -100000;
      if (!raw.trim() || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
        setError(`Enter a whole-number physical total from ${minimum} to ${maximum}.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      if (!retry)
        pendingRoll.current = {
          path: "encounters/roll",
          body: {
            id,
            revision: detail.revision,
            requestKey: crypto.randomUUID(),
            formula,
            label: rollLabel,
            manual,
            total:
              (tableId ? (tableTotals[tableId] ?? "") : total).trim() === ""
                ? null
                : Number(tableId ? tableTotals[tableId] : total),
            tableId,
          },
        };
      const pending = pendingRoll.current;
      if (!pending) return;
      const r = await encounterRequest<Roll>(pending.path, pending.body);
      pendingRoll.current = null;
      // The DM's own screen throws the dice; the TV display never shows the DM's rolls.
      if (r.source !== "manual" && r.dice?.length)
        showDice({
          id: `encounter-${String(pending.body.requestKey)}`,
          formula: r.formula,
          dice: r.dice,
          mode: r.mode ?? "normal",
          modifier: r.modifier ?? 0,
          total: r.total,
          source: r.source,
          label: r.resultName ? `${r.label}: ${r.resultName}` : r.label,
        });
      const history = await encounterRequest<{ rolls: Roll[]; more: boolean }>("encounters/log", {
        id,
      });
      setRolls(history.rolls);
      setMoreRolls(history.more);
      if (r.tableId && r.selected !== undefined)
        change({
          ...draft,
          tables: draft.tables.map((t) =>
            t.id === r.tableId ? { ...t, selected: r.selected! } : t,
          ),
        });
      setNotice(
        `${r.label}: ${r.resultName || r.total} (${r.source === "manual" ? "manual result" : "app-generated"}).${r.tableId ? " Save to keep the selected loot result." : ""}`,
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!detail || !draft)
    return (
      <div className="encounter-panel">
        {error ? <p role="alert">{error}</p> : <p>Loading encounter…</p>}
      </div>
    );
  const readOnly = detail.status === "awarded" || detail.readOnly === true,
    review = detail.status === "review",
    locked = readOnly || busy || querying;
  const pickedIds = new Set(picked.filter((x) => draft.loot.some((l) => l.id === x)));
  const memoryKey = awardMemoryKey(detail.code, loadedCampaignId.current);
  const rememberedRecipient = detail.purses.find((p) => p.id === lastCoinRecipient) ?? null;
  const stats = estimate(draft);
  const currentContext =
    getCampaigns().activeId === loadedCampaignId.current &&
    (detail.code === "device"
      ? !cloud.joined
      : cloud.joined && cloud.code === detail.code && cloud.role === "dm");
  const currentParty =
    currentContext && economyReady
      ? currentPartyMembers(purses.filter((p) => inParty({ purses, journal }, p)))
      : [];
  const partyPlan = reviewedPartyPlan(currentParty, selectedMembers, planningLevel);
  const readiness = encounterReadiness({
    status: detail.status,
    body: draft,
    recipients: detail.purses,
    dirty,
    busy,
    closed: detail.readOnly,
    personal: detail.code === "personal",
    ...(cloud.joined && cloud.code === detail.code
      ? {
          shared: {
            live: cloud.live,
            mine: cloud.mine,
            pending: Math.max(
              cloud.pending,
              cloud.seats.reduce((sum, member) => sum + member.pending, 0),
            ),
          },
        }
      : {}),
  });
  // One planner for previews, the device path and the Worker (src/lib/quire/coin-split.ts).
  const splitTable: SplitTable = detail.splitTable ?? {
    // Device detail rows are full purses; only kind, control and position matter to the plan.
    purses: detail.purses.map((p) => ({ coins: fromCopper(0), ...p })) as unknown as SplitTable["purses"],
    journal: currentContext ? journal : undefined,
  };
  const awardCopper =
    draft.coins.cp + draft.coins.sp * 10 + draft.coins.ep * 50 + draft.coins.gp * 100 + draft.coins.pp * 1000;
  let splitPlan: CoinSplitPlan | null = null;
  let splitProblem = "";
  if (draft.coinSplit && awardCopper > 0) {
    try {
      splitPlan = planCoinSplit(splitTable, encounterSplitInput(draft.coinSplit, awardCopper), { actor: "dm" });
    } catch (e) {
      splitProblem = message(e);
    }
  }
  const splitCoins = new Map<string, ReturnType<typeof fromCopper>>();
  if (splitPlan) {
    const add = new Map<string, number>();
    for (const row of splitPlan.shares) add.set(row.purseId, (add.get(row.purseId) ?? 0) + row.copper);
    if (splitPlan.remainderMoves && splitPlan.remainderTo)
      add.set(splitPlan.remainderTo, (add.get(splitPlan.remainderTo) ?? 0) + splitPlan.remainder);
    for (const [id, copper] of add) splitCoins.set(id, fromCopper(copper));
  }
  // Treasure pool (prompt 2, phase 2): the designated party fund unless the DM picks another.
  const poolFundRows = partyFunds(splitTable);
  const poolFundId =
    draft.poolFundId && poolFundRows.some((p) => p.id === draft.poolFundId)
      ? draft.poolFundId
      : designatedPartyFund(splitTable);
  const poolFund = detail.purses.find((p) => p.id === poolFundId) ?? null;
  const pooledItems = draft.loot.filter((l) => l.pool);
  const awardPreview = recipientAwardPreview(draft, detail.purses, splitCoins, poolFund);
  const lootSummary = confirmedLootSummary(detail);
  const summaryEntry =
    lootSummary && currentContext
      ? journal.entries?.find(
          (entry) =>
            entry.provenance?.kind === "encounter-loot" &&
            entry.provenance.receiptId === lootSummary.receiptId,
        )
      : undefined;
  const updateCombatant = (id: string, patch: Partial<Combatant>) =>
    change({
      ...draft,
      combatants: draft.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  /** Every field of one combatant: the setup card's body, and "Edit combatant" while running. */
  const combatantFields = (c: Combatant) => (
    <>
                  <div className="encounter-vitals">
                    <label>
                      Name
                      <input
                        value={c.name}
                        onChange={(e) => updateCombatant(c.id, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      Side
                      <select
                        value={sideOf(c)}
                        onChange={(e) => updateCombatant(c.id, sideFields(e.target.value as Side))}
                      >
                        <option value="enemy">Enemy</option>
                        <option value="neutral">Neutral</option>
                        <option value="ally">Ally / player</option>
                      </select>
                    </label>
                    <label>
                      Initiative
                      <input
                        type="number"
                        value={c.initiative ?? ""}
                        placeholder="Not rolled"
                        onChange={(e) =>
                          updateCombatant(c.id, {
                            initiative: e.target.value === "" ? null : n(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      HP
                      <input
                        type="number"
                        min="0"
                        max={c.maxHp}
                        value={c.hp}
                        onChange={(e) => updateCombatant(c.id, { hp: n(e.target.value) })}
                      />
                    </label>
                    <label>
                      Max HP
                      <input
                        type="number"
                        min="1"
                        value={c.maxHp}
                        onChange={(e) => updateCombatant(c.id, { maxHp: n(e.target.value) })}
                      />
                    </label>
                    <label>
                      AC
                      <input
                        type="number"
                        value={c.ac}
                        onChange={(e) => updateCombatant(c.id, { ac: n(e.target.value) })}
                      />
                    </label>
                  </div>
                  <label>
                    Conditions
                    <input
                      placeholder="Prone, frightened, concentration…"
                      value={c.conditions}
                      onChange={(e) => updateCombatant(c.id, { conditions: e.target.value })}
                    />
                  </label>
                  <details>
                    <summary>Stats, notes & source</summary>
                    <div className="encounter-grid">
                      <label>
                        CR
                        <input
                          type="number"
                          min="0"
                          max="30"
                          step="0.125"
                          value={c.cr}
                          onChange={(e) => updateCombatant(c.id, { cr: n(e.target.value) })}
                        />
                      </label>
                      <label>
                        XP
                        <input
                          type="number"
                          value={c.xp}
                          onChange={(e) => updateCombatant(c.id, { xp: n(e.target.value) })}
                        />
                      </label>
                      <label>
                        Initiative modifier
                        <input
                          type="number"
                          value={c.initiativeBonus}
                          onChange={(e) =>
                            updateCombatant(c.id, {
                              initiativeBonus: n(e.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                    <div className="encounter-scores" role="group" aria-label="Ability scores">
                      {(["str", "dex", "con", "int", "wis", "cha"] as const).map((key) => (
                        <label key={key}>
                          {key.toUpperCase()}
                          <input
                            type="number"
                            min="1"
                            max="40"
                            value={c.scores?.[key] ?? ""}
                            placeholder="—"
                            onChange={(e) => {
                              const value = Math.max(1, Math.min(40, Math.floor(Number(e.target.value) || 0)));
                              // Scores are kept as a full set: the others start at 10 when the first is typed.
                              const base = c.scores ?? { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
                              updateCombatant(c.id, { scores: e.target.value === "" && !c.scores ? undefined : { ...base, [key]: value } });
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <label>
                      Actions & notes
                      <textarea
                        rows={5}
                        value={c.notes}
                        onChange={(e) => updateCombatant(c.id, { notes: e.target.value })}
                      />
                    </label>
                    <p className="text-sm text-muted">{c.source}</p>
                    <label className="encounter-hide-combatant">
                      <input
                        type="checkbox"
                        checked={c.hidden === true}
                        onChange={(e) => updateCombatant(c.id, { hidden: e.target.checked || undefined })}
                      />
                      Hide from players
                    </label>
                    <button
                      disabled={draft.combatants.length >= 100}
                      onClick={() => change(duplicateCombatant(draft, c.id, crypto.randomUUID()))}
                    >
                      Duplicate combatant
                    </button>
                  </details>
    </>
  );
  // Party characters in this campaign: "Import party members to encounter" and the sheet-backed HP of allies.
  const partySheets = currentContext
    ? purses.filter((p) => p.kind === "character" && currentParty.some((m) => m.id === p.id))
    : [];
  const linked = new Set(
    partySheets.filter((p) => draft.combatants.some((c) => c.id === p.id)).map((p) => p.id),
  );
  // The current turn screen: a party character's scores, speed, attacks and items come from
  // their sheet and holdings; an SRD creature's from the bundled copy; anyone else's from the
  // notes, where a stat block was pasted or imported.
  const turnStats = (c: Combatant): TurnStats => {
    const purse = partySheets.find((p) => p.id === c.id);
    const sheet = purse?.sheet;
    if (sheet)
      return {
        scores: sheet.scores ?? null,
        speed: sheet.speed ?? "",
        attacks: attacksFromSheet(sheet.attacks ?? []),
        items: holdings
          .filter((h) => h.purseId === c.id && h.kind === "item" && !h.service)
          .map((h) => ({ name: h.name, quantity: h.quantity })),
        slots: [...(sheet.slots ?? [])].filter((s) => s.max > 0).sort((a, b) => a.level - b.level),
        sheet: sheetDetails(sheet),
        actions: [],
        features: [],
        about: "",
      };
    const srd = c.sourceKey ? srdStats.get(c.sourceKey) : undefined;
    // Attacks, other actions and features, from the notes: the same for a creature from the enemy
    // index or Open5e and for a pasted or imported stat block (owner, 2026-12-22).
    const reference = referenceFromText(c.notes, srd?.traits);
    const speed = srd?.speed || /\bSpeed\s*:?\s*(\d{1,3}\s*ft\.?)/i.exec(c.notes)?.[1] || "";
    return {
      scores: c.scores ?? srd?.scores ?? scoresFromText(c.notes),
      speed,
      attacks: reference.attacks,
      actions: reference.actions,
      features: reference.features,
      about: [[c.size, srd?.type].filter(Boolean).join(" "), speed ? `Speed ${speed}` : ""].filter(Boolean).join(" · "),
      items: null,
      slots: c.slots ?? slotsFromText(c.notes),
      sheet: null,
    };
  };
  // Import party members to encounter: shown on the Battle tracker (a quick encounter included)
  // and on Builder & generator, always, with the reason when nobody can be imported.
  const partyImport = (
    <>
      {(
                <button
                  type="button"
                  aria-expanded={importing}
                  onClick={() => {
                    setImporting((was) => !was);
                    setChosenParty(partySheets.filter((p) => !linked.has(p.id)).map((p) => p.id));
                  }}
                >
                  Import party members to encounter
                </button>
              )}
              {importing && (
                <div className="encounter-party-import" role="group" aria-label="Import party members to encounter">
                  {partySheets.length === 0 && (
                    <p role="status">
                      {!currentContext
                        ? "Party members can be imported when this encounter belongs to the campaign that is open now and you are its DM. Open that campaign, or save this encounter in it."
                        : "The present party has no characters yet. Add characters to the party first."}
                    </p>
                  )}
                  {partySheets.map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={linked.has(p.id) || chosenParty.includes(p.id)}
                        disabled={linked.has(p.id) || locked}
                        onChange={(e) =>
                          setChosenParty((was) => (e.target.checked ? [...was, p.id] : was.filter((id) => id !== p.id)))
                        }
                      />
                      <span>
                        {p.name}
                        <small>
                          {linked.has(p.id)
                            ? "Already in this encounter"
                            : p.sheet
                              ? `${p.sheet.hp} / ${p.sheet.maxHp} HP · AC ${p.sheet.ac}`
                              : "No character sheet yet"}
                        </small>
                      </span>
                    </label>
                  ))}
                  <button
                    type="button"
                    className="primary"
                    disabled={locked || !partySheets.some((p) => !linked.has(p.id) && chosenParty.includes(p.id))}
                    onClick={() => {
                      change(
                        addParty(
                          draft,
                          partySheets
                            .filter((p) => chosenParty.includes(p.id))
                            .map((p) => ({
                              id: p.id,
                              name: p.name,
                              hp: p.sheet?.hp,
                              maxHp: p.sheet?.maxHp,
                              ac: p.sheet?.ac,
                              initiativeBonus: p.sheet
                                ? Math.floor(((p.sheet.scores?.dex ?? 10) - 10) / 2) + (p.sheet.initiative ?? 0)
                                : undefined,
                              conditions: p.sheet?.conditions,
                            })),
                        ),
                      );
                      setImporting(false);
                    }}
                  >
                    Import
                  </button>
                </div>
              )}
    </>
  );
  const recipients = (
    value: string,
    onChange: (v: string) => void,
    label = "Recipient",
    pool = false,
    caption = label,
    placeholder = "Choose recipient",
  ) => (
    <label>
      {caption}
      <SearchSelect
        aria-label={label}
        value={value}
        onValueChange={(selectedValue) => onChange(selectedValue)}
      >
        <option value="">{placeholder}</option>
        {pool && (
          <option value={POOL_VALUE} disabled={!poolFund}>
            {poolFund ? `Treasure pool · ${poolFund.name}` : "Treasure pool (add a party fund first)"}
          </option>
        )}
        {detail.purses.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.kind === "party" ? " · party inventory" : ""}
          </option>
        ))}
      </SearchSelect>
    </label>
  );
  return (
    <div
      ref={editorTop}
      className={`encounter-editor${tab === "loot" && review ? " has-loot-footer" : ""}${running ? ` is-running${runTools ? "" : " tools-closed"}` : ""}`}
    >
      <div className="encounter-panel">
        <div className="encounter-heading">
          <div>
            <p className="eyebrow">
              {detail.status === "review" ? "READY FOR LOOT REVIEW" : detail.status.toUpperCase()}
            </p>
            <h2>{draft.name}</h2>
            {detail.code === "personal" && (
              <p className="text-sm text-muted">
                Only you can see this draft. Export it into a campaign before you run it for the
                party or award loot.
              </p>
            )}
            {detail.code !== "personal" &&
              detail.code === (getCloudTable().joined ? getCloudTable().code : "device") && (
                <PlayerDisplayButton encounterId={detail.id} />
              )}
          </div>
          <span className="encounter-badge">
            {dirty
              ? "Unsaved changes"
              : id.startsWith("local-")
                ? "Saved on this device"
                : "Saved to your profile"}
          </span>
        </div>
        <div className={`character-savebar encounter-savebar${moreActions ? "" : " more-closed"}`}>
          <button
            disabled={locked || !dirty}
            onClick={() => void action("save", { encounter: draft })}
          >
            Save encounter
          </button>
          {/* On a phone the less-used actions fold away so the fight is nearer the top
              (owner, 2026-12-18: improve the controls, keep the screen). Always shown on a computer. */}
          <button
            type="button"
            className="encounter-more-toggle"
            aria-expanded={moreActions}
            onClick={() => setMoreActions((open) => !open)}
          >
            More actions
          </button>
          <button
            className="is-secondary"
            disabled={busy}
            onClick={async () => {
              if (
                !dirty ||
                (await requestConfirm({
                  title: "Discard unsaved changes and reload?",
                  tone: "discard",
                }))
              ) {
                discardDraft.current = true;
                setReload((v) => v + 1);
              }
            }}
          >
            Reload
          </button>
          <button
            className="is-secondary"
            onClick={() =>
              void downloadJson(`${draft.name.replace(/[^a-z0-9-]/gi, "_")}.json`, {
                body: draft,
                status: detail.status,
                award: detail.award,
              })
            }
          >
            Export draft
          </button>
          {onDuplicate && detail.readOnly !== true && (
            <button
              className="is-secondary"
              disabled={busy || dirty}
              title={dirty ? "Save or reload first: the copy is made from the saved encounter." : undefined}
              onClick={() => onDuplicate(detail.body as Encounter)}
            >
              Duplicate
            </button>
          )}
          {detail.status === "draft" && (
            <button
              disabled={locked}
              onClick={async () => {
                // One tap: unsaved changes are saved first (owner, 2026-12-18).
                if (dirty && !(await action("save", { encounter: draft }))) return;
                await action("start");
              }}
            >
              Start encounter
            </button>
          )}
          {(detail.status === "active" || review) && !readOnly && (
            <button
              className="is-secondary"
              disabled={busy || dirty}
              onClick={async () => {
                if (
                  await requestConfirm({
                    title: "Back to draft?",
                    body: review
                      ? "The encounter returns to editing. Loot taken from loot tables when it was concluded is removed again, and the tables are resolved on the next conclude. Rolls stay in the log."
                      : "The encounter returns to editing. Rolls stay in the log.",
                    confirmLabel: "Back to draft",
                  })
                )
                  void action("to-draft");
              }}
            >
              Back to draft
            </button>
          )}
          {!readOnly && (
            <button
              className="encounter-delete is-secondary"
              disabled={busy}
              onClick={async () => {
                if (
                  !(await requestConfirm({
                    title: `Delete ${draft.name || "this encounter"}?`,
                    body: "The encounter, its enemies, loot and roll log are removed for good. Nothing has been awarded from it.",
                    tone: "danger",
                    confirmLabel: "Delete encounter",
                  }))
                )
                  return;
                setBusy(true);
                setError("");
                try {
                  await encounterRequest("encounters/delete", { id, revision: detail.revision });
                  onDirty(false);
                  onDeleted?.();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Could not delete the encounter.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete encounter
            </button>
          )}
          {!review && !readOnly && (
            <button
              disabled={readiness.conclude.length > 0}
              onClick={async () => {
                if (
                  await requestConfirm({
                    title: "Conclude the encounter?",
                    body: "Its loot is prepared for review. Nothing transfers yet.",
                    confirmLabel: "Conclude & review loot",
                  })
                ) {
                  setTab("loot");
                  void action("conclude");
                }
              }}
            >
              Conclude & review loot
            </button>
          )}
        </div>
        {dirty && (
          <p className="text-sm text-muted">
            Save changes before rolling, starting, concluding or transferring loot.
          </p>
        )}
        {!review && !readOnly && readiness.conclude.length > 0 && (
          <div className="encounter-readiness" aria-label="Before concluding">
            <strong>Before concluding</strong>
            <ul>
              {readiness.conclude.map((reason, index) => (
                <li key={index}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="character-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="encounter-notice">
            {notice}
          </p>
        )}
        {detail.readOnly && (
          <p className="encounter-notice">
            This campaign is closed. Reopen it in My account before changing encounters or rolling.
            You can still read its history or export a draft for preparation.
          </p>
        )}
        {detail.status === "awarded" && (
          <section className="encounter-award-receipt" aria-label="Confirmed award receipt">
            <p className="encounter-notice">
              Awarded {detail.award ? new Date(detail.award.at).toLocaleString() : ""}. Receipt:{" "}
              {detail.award?.receiptId}. This encounter is locked against a second award.
            </p>
            {detail.award?.coinShares && (
              <section className="coin-split-preview" aria-label="Coins split evenly">
                <div className="coin-split-preview-head">
                  <strong>Coins · split evenly</strong>
                  <span className="tabular-nums">
                    {formatCopper(
                      detail.award.coinShares.reduce((sum, s) => sum + s.copper, 0) +
                        (detail.award.coinRemainder?.copper ?? 0),
                    )}
                  </span>
                </div>
                {detail.award.coinShares.map((share) => (
                  <div className="coin-split-row" key={share.purseId}>
                    <span>{detail.purses.find((p) => p.id === share.purseId)?.name ?? "Removed account"}</span>
                    <span className="coin-split-amt">{formatCopper(share.copper)}</span>
                  </div>
                ))}
                {detail.award.coinRemainder && (
                  <div className="coin-split-row is-remainder">
                    <span>
                      Leftover → {detail.purses.find((p) => p.id === detail.award!.coinRemainder!.purseId)?.name ?? "Removed account"} (
                      {ruleLabel(detail.award.coinRemainder.rule)} rule)
                    </span>
                    <span className="coin-split-amt">{formatCopper(detail.award.coinRemainder.copper)}</span>
                  </div>
                )}
              </section>
            )}
            {detail.award?.poolFundId && (
              <section className="coin-split-preview" aria-label="Items sent to the treasure pool">
                <div className="coin-split-preview-head">
                  <strong>Items</strong>
                </div>
                {detail.body.loot.map((item) => (
                  <div className="coin-split-row" key={item.id}>
                    <span>
                      {item.name} × {item.quantity}
                    </span>
                    <span className="coin-split-amt">
                      →{" "}
                      {item.pool
                        ? "Treasure pool"
                        : (detail.purses.find((p) => p.id === item.purseId)?.name ?? "Removed account")}
                    </span>
                  </div>
                ))}
                {currentContext && (
                  <div className="coin-split-sum">
                    <AppLink href="/party?section=pool">Open the treasure pool →</AppLink>
                  </div>
                )}
              </section>
            )}
            {detail.award?.xp ? (
              <EncounterXpReceiptView
                receipt={detail.award.xp}
                name={(purseId) => detail.purses.find((p) => p.id === purseId)?.name ?? "Removed character"}
              />
            ) : (
              detail.award &&
              !detail.readOnly && (
                // Encounters awarded without XP (including before XP from encounters) get it once.
                <div className="encounter-award-xp">
                  <EncounterXpChooser
                    key={`${detail.id}-xp`}
                    combatants={detail.body.combatants}
                    encounterName={detail.body.name}
                    table={splitTable}
                    mode={detail.xpMode ?? "xp"}
                    onChange={setXpChoice}
                  />
                  {xpChoice.input && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await requestConfirm({
                            title: xpChoice.input!.unit === "xp" ? "Award this XP?" : "Mark this milestone?",
                            body: `Each chosen character's sheet records it once, with one party journal entry players see as “${encounterXpReason(xpChoice.input!, detail.body.name)}”.`,
                            confirmLabel: xpChoice.input!.unit === "xp" ? "Award XP" : "Mark milestone",
                          })
                        )
                          void action("award-xp", { xp: xpChoice.input });
                      }}
                    >
                      {xpChoice.input.unit === "xp" ? "Award XP" : "Mark milestone"}
                    </button>
                  )}
                </div>
              )
            )}
            {lootSummary && (
              <div className="character-toolbar">
                <AppLink href={`/encounters?encounter=${encodeURIComponent(detail.id)}`}>
                  Open this confirmed award
                </AppLink>
                {currentContext && (
                  <>
                    <AppLink href="/party?section=funds">
                      Open campaign inventories & ledger
                    </AppLink>
                    <AppLink href="/features/reports">Open campaign reports</AppLink>
                  </>
                )}
              </div>
            )}
            {!currentContext && (
              <p>
                Resume this encounter’s campaign to view its inventories, ledger and journal
                together.
              </p>
            )}
            {lootSummary && (
              <details className="encounter-chronicle">
                <summary>Add a party journal summary</summary>
                <p>
                  This publishes only the preview below to party readers. Recipient names, item
                  names, values and DM notes remain in their existing authorized records.
                </p>
                <strong>{lootSummary.title}</strong>
                <pre>{lootSummary.text}</pre>
                <label>
                  Link to session (optional)
                  <SearchSelect
                    value={summarySessionId}
                    disabled={busy || !currentContext || detail.readOnly || !!summaryEntry}
                    onValueChange={(selectedValue) => setSummarySessionId(selectedValue)}
                  >
                    <option value="">No session association</option>
                    {currentContext &&
                      journal.sessions.map((session) => (
                        <option key={session.id} value={session.id}>
                          {session.name} · {new Date(session.startedAt).toLocaleDateString()}
                        </option>
                      ))}
                  </SearchSelect>
                </label>
                <button
                  disabled={
                    busy ||
                    !currentContext ||
                    !economyReady ||
                    detail.readOnly ||
                    seat.role !== "dm" ||
                    !!summaryEntry
                  }
                  onClick={async () => {
                    if (
                      await requestConfirm({
                        title: "Add this preview to the party journal?",
                        body: "Party readers will be able to see it.",
                        confirmLabel: "Add to party journal",
                      })
                    )
                      void publishAwardSummary();
                  }}
                >
                  Add reviewed summary to party journal
                </button>
                {summaryEntry && (
                  <p>
                    This receipt already has a journal summary. Check sync status for any pending
                    save.{" "}
                    <AppLink href={journalEntryHref(summaryEntry.id)}>
                      Open campaign journal
                    </AppLink>
                  </p>
                )}
              </details>
            )}
          </section>
        )}
        <nav className="encounter-tabs" aria-label="Encounter sections">
          {[
            ["battle", "Battle tracker"],
            ["build", "Builder & generator"],
            ["loot", "Loot & rewards"],
            ["rolls", "Roll history"],
          ].map(([key, label]) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </nav>
      </div>
      <fieldset disabled={locked} className="encounter-fieldset">
        {tab === "battle" && (
          <div className="encounter-panel">
            {running && (
              <div className="run-strip">
                <strong>{draft.name || "Encounter"}</strong>
                <button type="button" aria-expanded={runTools} onClick={() => setRunTools((was) => !was)}>
                  Encounter tools
                </button>
                {!runTools && error && (
                  <p role="alert" className="character-error">
                    {error}
                  </p>
                )}
                {!runTools && notice && (
                  <p role="status" className="encounter-notice">
                    {notice}
                  </p>
                )}
              </div>
            )}
            <div className="encounter-heading">
              <h3>
                <FantasyIcon ui="Encounters" size={26} /> Initiative & combat
              </h3>
              <span>Round {draft.round}</span>
              {/* How the tracker works sits behind "?" so the turn order comes first (design D10). */}
              <button
                type="button"
                className="encounter-help-toggle"
                aria-expanded={trackerHelp}
                aria-controls="encounter-tracker-help"
                aria-label="How the tracker works"
                onClick={() => setTrackerHelp((open) => !open)}
              >
                ?
              </button>
            </div>
            <AppLink className="settings-link" href={journal.world?.combat?.encounterId === id ? `/maps?map=${encodeURIComponent(journal.world.combat.mapId)}` : "/maps"}>
              Open combat maps →
            </AppLink>
            <div id="encounter-tracker-help" hidden={!trackerHelp}>
              <p>
                In Maps, enable a grid, enter tile mode and use this saved campaign encounter's
                roster. Token positions share through campaign commands; turns, HP and loot stay in
                this tracker.
              </p>
              <p>
                Enter the scores, then choose Sort initiative. Ties keep their current order. Blank
                scores go last. You can adjust HP and conditions and choose any active combatant;
                scores stay in place while you enter them. Next turn follows that
                saved order; Previous turn steps back. Each combatant shows its side: ◆ ally, ■ neutral, ▲
                enemy. Effects and defeated turns are handled by the DM.
              </p>
            </div>
            <div className="character-toolbar">
              <label>
                Round
                <input
                  type="number"
                  min="1"
                  value={draft.round}
                  onChange={(e) => change({ ...draft, round: n(e.target.value) })}
                />
              </label>
              <button
                disabled={draft.combatants.length < 2}
                onClick={() => change(sortInitiative(draft))}
              >
                Sort initiative
              </button>
              <button
                onClick={() => {
                  // The new one opens for editing; the others stay as one-line rows.
                  const added = blankCombatant();
                  change({ ...draft, combatants: [...draft.combatants, added] });
                  setExpanded(added.id);
                }}
              >
                Add combatant
              </button>
              {partyImport}
              {ENCOUNTER_VIRTUAL_MODE && !manual && (
                <button
                  disabled={!draft.combatants.some((c) => sideOf(c) !== "ally" && c.initiative === null)}
                  onClick={() =>
                    change(rollEnemyInitiative(draft, () => 1 + Math.floor(Math.random() * 20)))
                  }
                >
                  Roll enemy initiative
                </button>
              )}
            </div>
            {draft.combatants.length > 0 && (
              <details className="encounter-initiative-list">
                <summary>Enter initiative</summary>
                <div className="encounter-initiative-rows">
                  {draft.combatants.map((c) => (
                    <label key={c.id}>
                      <span>
                        {SIDE_MARK[sideOf(c)]} {c.name}
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        aria-label={`Initiative for ${c.name}`}
                        placeholder="Not rolled"
                        value={c.initiative ?? ""}
                        onChange={(e) =>
                          updateCombatant(c.id, {
                            initiative: e.target.value === "" ? null : n(e.target.value),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </details>
            )}
            {!draft.combatants.length && (
              <p>No combatants yet. Add a custom combatant or open Builder & generator.</p>
            )}
            {!readOnly && !review && (
              <details className="encounter-index-quick">
                <summary>Add enemies from the index</summary>
                <div className="encounter-index-quick-search">
                  <label>
                    Enemy name or type
                    <input
                      value={filters.enemy}
                      placeholder="goblin, undead, dragon…"
                      onChange={(e) => setFilters({ ...filters, enemy: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void search(false);
                      }}
                    />
                  </label>
                  <EnemySourceSelect
                    value={filters.source ?? "all"}
                    onChange={(source) => setFilters({ ...filters, source })}
                  />
                  <button disabled={querying} onClick={() => void search(false)}>
                    Search enemy index
                  </button>
                </div>
                {index.map((c) => (
                  <div key={rowKey(c)} className="encounter-index-row">
                    <div>
                      <strong>
                        <FantasyIcon entry={{ ...c, kind: "creatures" }} className="fantasy-inline" />
                        {c.name}
                      </strong>
                      <p>
                        CR {c.cr} · {c.type} · HP {c.maxHp} · AC {c.ac}
                      </p>
                      <small className="encounter-index-source">{rowSource(c)}</small>
                    </div>
                    {/* A second one of the same kind is numbered ("Goblin 2"), to match the minis. */}
                    <button onClick={() => change(addCreature(draft, c, crypto.randomUUID()))}>Add {c.name}</button>
                  </div>
                ))}
                {indexPage > 0 && !index.length && <p>No creatures match those filters.</p>}
                <div className="character-toolbar">
                  {indexPage > 1 && (
                    <button disabled={querying} onClick={() => void search(false, indexPage - 1)}>
                      Previous enemies
                    </button>
                  )}
                  {indexMore && (
                    <button disabled={querying} onClick={() => void search(false, indexPage + 1)}>
                      More enemies
                    </button>
                  )}
                </div>
                <p className="text-sm text-muted">
                  Every Open5e book bundled with Lootsplitter (SRD 5.2, SRD 5.1 and the third-party
                  books such as Tome of Beasts) and this campaign's imported creatures, with their
                  HP, AC and actions. Type a book's name to see only its creatures. Filters, the
                  generator and stat block import are under Builder & generator.
                </p>
              </details>
            )}
            {detail.status === "active" && draft.quick && !readOnly && (
              <div className="encounter-quick-bar">
                <span>Quick encounter: discarded when you end it, unless you keep it.</span>
                <button disabled={busy} onClick={() => change({ ...draft, quick: undefined })}>
                  Keep as a saved encounter
                </button>
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (
                      !(await requestConfirm({
                        title: "End and discard this quick encounter?",
                        body: "Its combatants and roll log are removed. Character sheets keep their HP.",
                        tone: "danger",
                        confirmLabel: "End and discard",
                      }))
                    )
                      return;
                    setBusy(true);
                    setError("");
                    try {
                      for (let wait = 0; quietSaving.current && wait < 100; wait++)
                        await new Promise((done) => setTimeout(done, 50));
                      await encounterRequest("encounters/delete", {
                        id,
                        revision: detailNow.current?.revision ?? detail.revision,
                      });
                      onDirty(false);
                      onDeleted?.();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Could not delete the encounter.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  End and discard
                </button>
              </div>
            )}
            {detail.status === "active" && detail.code !== "personal" && (
              <div className="encounter-player-view">
                <details>
                  <summary>What players see</summary>
                  <label className="encounter-hide-combatant">
                    <input
                      type="checkbox"
                      checked={draft.playerView?.share !== false}
                      onChange={(e) =>
                        change({
                          ...draft,
                          playerView: { enemies: draft.playerView?.enemies ?? "name", share: e.target.checked },
                        })
                      }
                    />
                    Show this encounter to players
                  </label>
                  <label>
                    Enemies appear as
                    <select
                      value={draft.playerView?.enemies ?? "name"}
                      onChange={(e) =>
                        change({
                          ...draft,
                          playerView: {
                            share: draft.playerView?.share !== false,
                            enemies: e.target.value as EnemyDetail,
                          },
                        })
                      }
                    >
                      <option value="name">Name only</option>
                      <option value="state">Rough state (Healthy, Bloodied, Defeated)</option>
                      <option value="hp">HP numbers</option>
                    </select>
                  </label>
                  <p className="text-sm text-muted">
                    Players see the turn order, the round and their own HP on their Encounter
                    screen. An enemy's name shakes when it takes damage. Tick Hide from players
                    under Edit combatant to leave a combatant out.
                    {canShare ? "" : " Players see it in a live shared campaign."}
                  </p>
                </details>
                {canShare && draft.playerView?.share !== false && (
                  <div className="encounter-initiative-call">
                    {calling ? (
                      <>
                        <span>
                          Asking players for initiative.
                          {(() => {
                            const waiting = draft.combatants
                              .filter((c) => purses.some((p) => p.id === c.id && p.kind === "character"))
                              .filter((c) => calling.rolls[c.id] === undefined)
                              .map((c) => c.name);
                            return waiting.length ? ` Waiting for ${waiting.join(", ")}.` : " Everyone has answered.";
                          })()}
                        </span>
                        <button onClick={() => void askInitiative(false)}>Stop asking</button>
                      </>
                    ) : (
                      <button
                        disabled={!draft.combatants.some((c) => purses.some((p) => p.id === c.id && p.kind === "character"))}
                        onClick={() => void askInitiative(true)}
                      >
                        Ask players for initiative
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {detail.status === "active" && (
              <RunTracker
                draft={draft}
                change={change}
                disabled={locked}
                linked={linked}
                onSheetHp={sheetHp}
                onSheetSlot={sheetSlot}
                editor={combatantFields}
                stats={turnStats}
                saveState={quietBusy ? "saving" : !dirty ? "saved" : saveFails ? "retrying" : "unsaved"}
              />
            )}
            {running && !runTools && !readOnly && (
              <button
                type="button"
                className="run-conclude"
                disabled={readiness.conclude.length > 0}
                title={readiness.conclude.length ? "Open Encounter tools to see what is still needed before concluding." : undefined}
                onClick={async () => {
                  if (
                    await requestConfirm({
                      title: "Conclude the encounter?",
                      body: "Its loot is prepared for review. Nothing transfers yet.",
                      confirmLabel: "Conclude & review loot",
                    })
                  ) {
                    setTab("loot");
                    void action("conclude");
                  }
                }}
              >
                Conclude & review loot
              </button>
            )}
            {detail.status !== "active" && draft.combatants.map((c) => (
              <details
                key={c.id}
                open={draft.activeId === c.id || expanded === c.id}
                className={`encounter-combatant side-${sideOf(c)} ${draft.activeId === c.id ? "is-active" : ""}`}
              >
                <summary
                  className="combat-summary"
                  onClick={(e) => {
                    // React owns `open`: without this the browser toggles it back after the
                    // re-render, so the first tap did nothing.
                    e.preventDefault();
                    setExpanded((was) => (was === c.id ? "" : c.id));
                  }}
                >
                  {/* Side stripe (CSS) plus a glyph, so allies and enemies differ without colour. */}
                  <span
                    className="combat-side"
                    role="img"
                    aria-label={SIDE_LABEL[sideOf(c)]}
                    title={SIDE_LABEL[sideOf(c)]}
                  >
                    {SIDE_MARK[sideOf(c)]}
                  </span>
                  <span className="initiative-number">{c.initiative ?? "—"}</span>
                  <span className="combat-portrait">
                    <FantasyIcon entry={{ ...c, kind: "creatures" }} size={36} />
                  </span>
                  <span className="combat-identity">
                    <strong>{c.name}</strong>
                    <HpBar hp={c.hp} max={c.maxHp} />
                  </span>
                  <span className="combat-hp">
                    {c.hp} / {c.maxHp}
                    <small>{c.hp === 0 ? "Defeated" : c.conditions || `AC ${c.ac}`}</small>
                  </span>
                </summary>
                <div className="combat-expanded">
                  <AbilityScores scores={c.scores ?? turnStats(c).scores} />
                  <SideSwitch name={c.name} value={sideOf(c)} disabled={locked} onChange={(side) => change(setSide(draft, c.id, side))} />
                  <div className="combat-quick-adjust">
                    <label>
                      HP adjustment
                      <input
                        type="number"
                        min="1"
                        max="1000000"
                        value={hpAmount}
                        onChange={(e) => setHpAmount(Math.max(1, n(e.target.value)))}
                      />
                    </label>
                    <button
                      onClick={() =>
                        updateCombatant(c.id, {
                          hp: Math.max(0, c.hp - hpAmount),
                        })
                      }
                    >
                      Damage
                    </button>
                    <button
                      onClick={() =>
                        updateCombatant(c.id, {
                          hp: Math.min(c.maxHp, c.hp + hpAmount),
                        })
                      }
                    >
                      Heal
                    </button>
                  </div>
                  <div className="encounter-heading">
                    <h4>
                      {c.name} {c.hp === 0 ? "· 0 HP" : ""}
                    </h4>
                    <button
                      aria-pressed={draft.activeId === c.id}
                      onClick={() => change({ ...draft, activeId: c.id })}
                    >
                      {draft.activeId === c.id ? "Current turn" : "Set active"}
                    </button>
                    {/* In plain sight (it used to sit inside Stats, notes & source). */}
                    <button
                      className="encounter-remove-combatant"
                      onClick={() =>
                        change({
                          ...draft,
                          combatants: draft.combatants.filter((r) => r.id !== c.id),
                          activeId: draft.activeId === c.id ? "" : draft.activeId,
                        })
                      }
                    >
                      Remove combatant
                    </button>
                  </div>
                  {combatantFields(c)}
                </div>
              </details>
            ))}
            {/* Sticky turn bar (design D10): reachable with a thumb at the bottom of a phone. */}
            {detail.status !== "active" && <div className="encounter-turn-bar" role="group" aria-label="Turn order">
              <button
                type="button"
                disabled={!draft.combatants.length}
                aria-label="Previous turn"
                onClick={() => change(previousTurn(draft))}
              >
                <span aria-hidden="true">◀ Prev</span>
              </button>
              <span className="encounter-turn-round" aria-live="polite">
                Round {draft.round}
                {draft.activeId ? (
                  <small>
                    {draft.combatants.find((c) => c.id === draft.activeId)?.name ?? ""}
                  </small>
                ) : null}
              </span>
              <button
                type="button"
                disabled={!draft.combatants.length}
                onClick={() => change(nextTurn(draft))}
              >
                Next turn <span aria-hidden="true">▶</span>
              </button>
            </div>}
          </div>
        )}
        {tab === "build" && (
          <div className="encounter-panel">
            <h3>Encounter builder</h3>
            <p className="text-sm text-muted">
              Choose enemies or generate a group for this party. The difficulty estimate uses the
              2014 XP rules.
            </p>
            {!locked && <div className="character-toolbar encounter-build-party">{partyImport}</div>}
            <label>
              Encounter name
              <input
                value={draft.name}
                onChange={(e) => change({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Scene & DM notes
              <textarea
                rows={3}
                value={draft.notes}
                onChange={(e) => change({ ...draft, notes: e.target.value })}
              />
            </label>
            <section className="encounter-party-review" aria-label="Current party planning">
              <button
                disabled={!currentContext || !economyReady || !currentParty.length}
                onClick={() => {
                  setSelectedMembers(currentParty.map((member) => member.id));
                  const levels = new Set(currentParty.map((member) => member.level));
                  setPlanningLevel(
                    levels.size === 1 && currentParty[0]?.level
                      ? currentParty[0].level
                      : draft.level,
                  );
                  setShowPartyReview(true);
                }}
              >
                Use current party
              </button>
              {!currentContext && (
                <p>
                  {detail.code === "personal"
                    ? "Account-only drafts use manual party size and level. Import this encounter into an active campaign to review that party."
                    : "Resume this encounter’s campaign to review its current character levels. The manual planning fields remain available."}
                </p>
              )}
              {currentContext && economyReady && !currentParty.length && (
                <p>
                  No campaign characters are available for this preview. Enter party size and level
                  below.
                </p>
              )}
              {showPartyReview && currentContext && (
                <div>
                  <h4>Review participating characters</h4>
                  <p>
                    Select participants, then deliberately apply a party size and common planning
                    level. Character sheets are unchanged.
                  </p>
                  {currentParty.map((member) => (
                    <label key={member.id} className="encounter-party-member">
                      <input
                        type="checkbox"
                        checked={selectedMembers.includes(member.id)}
                        onChange={(e) =>
                          setSelectedMembers((ids) =>
                            e.target.checked
                              ? [...ids, member.id]
                              : ids.filter((id) => id !== member.id),
                          )
                        }
                      />
                      <span>
                        {member.name} ·{" "}
                        {member.level === null ? "Level unavailable" : `Level ${member.level}`} ·{" "}
                        {member.edition || "Edition unavailable"}
                      </span>
                    </label>
                  ))}
                  <label>
                    Reviewed common level
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={planningLevel}
                      onChange={(e) => setPlanningLevel(n(e.target.value))}
                    />
                  </label>
                  <p>
                    {partyPlan.partySize} selected · common planning level {planningLevel}
                  </p>
                  {partyPlan.mixedLevels && (
                    <p>
                      Selected characters have mixed levels. Choose the common level for this
                      advisory estimate yourself; levels are not averaged.
                    </p>
                  )}
                  {partyPlan.unknownLevels && (
                    <p>
                      Some current levels are unavailable. Review their sheets and choose the common
                      level manually.
                    </p>
                  )}
                  {partyPlan.non2014 && (
                    <p>
                      Some sheets use 2024 or custom rules. The estimate remains 5E 2014 guidance.
                    </p>
                  )}
                  <button
                    disabled={!partyPlan.valid || review}
                    onClick={() => {
                      change({ ...draft, partySize: partyPlan.partySize, level: partyPlan.level });
                      setShowPartyReview(false);
                      setNotice(
                        "Reviewed party size and common level applied to this encounter draft. Save to keep them; difficulty and generator choices remain unchanged.",
                      );
                    }}
                  >
                    Use reviewed party size & level
                  </button>
                  <button onClick={() => setShowPartyReview(false)}>Cancel party review</button>
                </div>
              )}
            </section>
            <div className="encounter-grid">
              <label>
                Party size
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={draft.partySize}
                  onChange={(e) => change({ ...draft, partySize: n(e.target.value) })}
                />
              </label>
              <label>
                Party level
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={draft.level}
                  onChange={(e) => change({ ...draft, level: n(e.target.value) })}
                />
              </label>
              <label>
                Desired difficulty
                <SearchSelect
                  value={draft.difficulty}
                  onValueChange={(selectedValue) =>
                    change({
                      ...draft,
                      difficulty: selectedValue as Encounter["difficulty"],
                    })
                  }
                >
                  {["easy", "medium", "hard", "deadly"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </SearchSelect>
              </label>
            </div>
            <div className="encounter-estimate">
              <strong>Estimated: {stats.label}</strong>
              <span>
                {stats.adjusted.toLocaleString()} adjusted XP · {stats.raw.toLocaleString()} base XP
              </span>
            </div>
            <p className="text-sm text-muted">
              5E 2014 estimate for a same-level party, including group-size multipliers. Custom
              actions, terrain and house rules can change the challenge. XP is never awarded
              automatically: the loot review suggests it and you choose what to give.
            </p>
            <h3>
              <FantasyIcon ui="Dice" size={26} /> Generate editable enemies
            </h3>
            <div className="encounter-grid">
              <label>
                Generation target
                <select
                  aria-label="Generation target"
                  value={filters.mode}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      mode: e.target.value as Filters["mode"],
                    })
                  }
                >
                  <option value="difficulty">Party difficulty</option>
                  <option value="cr">Exact enemy CR</option>
                </select>
              </label>
              {filters.mode === "cr" && (
                <>
                  <label>
                    Enemy CR
                    <select
                      aria-label="Enemy CR"
                      value={filters.cr}
                      onChange={(e) => setFilters({ ...filters, cr: n(e.target.value) })}
                    >
                      {[0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)].map(
                        (v) => (
                          <option key={v} value={v}>
                            {v === 0.125 ? "1/8" : v === 0.25 ? "1/4" : v === 0.5 ? "1/2" : v}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Enemy count
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={filters.count}
                      onChange={(e) => setFilters({ ...filters, count: n(e.target.value) })}
                    />
                  </label>
                </>
              )}
            </div>
            <div className="encounter-grid">
              <label>
                Enemy name or type
                <input
                  placeholder="Goblin, undead, beast…"
                  value={filters.enemy}
                  onChange={(e) => setFilters({ ...filters, enemy: e.target.value })}
                />
              </label>
              <label>
                Environment filter
                <input
                  placeholder="Forest, caves, urban…"
                  value={filters.environment}
                  onChange={(e) => setFilters({ ...filters, environment: e.target.value })}
                />
              </label>
              <EnemySourceSelect
                value={filters.source ?? "all"}
                onChange={(source) => setFilters({ ...filters, source })}
              />
            </div>
            {currentContext && (
              <ResourceCreatures
                library={journal.resourceLibrary}
                disabled={review || busy}
                filters={{
                  ...filters,
                  partySize: draft.partySize,
                  level: draft.level,
                  difficulty: draft.difficulty,
                }}
                onAdd={(creatures) => {
                  if (draft.combatants.length + creatures.length > 100)
                    throw Error("An encounter can contain up to 100 combatants.");
                  change({ ...draft, combatants: [...draft.combatants, ...creatures] });
                  setNotice(
                    `Added ${creatures.length} imported enemies. Review their notes and estimated difficulty.`,
                  );
                }}
              />
            )}
            <ImportStatblock
              disabled={review || busy}
              onImport={(creature) => {
                change({ ...draft, combatants: [...draft.combatants, creature] });
                setTab("battle");
              }}
            />
            <StatBlockBuilder
              disabled={review || busy}
              onAdd={(creature) => {
                if (draft.combatants.length >= 100) throw Error("An encounter can contain up to 100 combatants.");
                change({ ...draft, combatants: [...draft.combatants, creature] });
                setNotice(`Added ${creature.name}. Review its notes and the estimated difficulty.`);
              }}
              onSave={
                currentContext
                  ? async (pack) => {
                      await commandOutcome({ id: crypto.randomUUID(), kind: "resource-pack-import", before: resourceFingerprint(journal.resourceLibrary), pack });
                    }
                  : undefined
              }
            />
            <div className="character-toolbar">
              <button disabled={querying || review} onClick={() => void search(true)}>
                {querying ? "Loading Open5e…" : "Generate & add enemies"}
              </button>
              <button disabled={querying} onClick={() => void search(false)}>
                Search enemy index
              </button>
              <button
                disabled={review}
                onClick={() => {
                  const added = blankCombatant();
                  change({ ...draft, combatants: [...draft.combatants, added] });
                  setExpanded(added.id);
                  setTab("battle");
                }}
              >
                Add custom enemy
              </button>
            </div>
            <div className="encounter-roster" role="status" aria-live="polite">
              {justAdded && <p className="encounter-roster-added">{justAdded}</p>}
              <p>
                {draft.combatants.length === 0
                  ? "Nobody is in this encounter yet."
                  : `In this encounter (${draft.combatants.length}): ${draft.combatants
                      .slice(0, 12)
                      .map((c) => c.name)
                      .join(", ")}${draft.combatants.length > 12 ? ` and ${draft.combatants.length - 12} more` : ""}.`}
              </p>
              {draft.combatants.length > 0 && (
                <button type="button" onClick={() => setTab("battle")}>
                  Open the Battle tracker
                </button>
              )}
            </div>
            <p className="text-sm text-muted">
              Generation adds to your existing roster. Difficulty mode selects a creature group near
              the target; CR mode uses the selected CR per enemy. Source picks the books: All sources
              generates from every bundled Open5e book, Imported campaign creatures from this
              campaign's resource packs. Each creature keeps its book's credit and licence.
            </p>
            {index.map((c) => (
              <div key={rowKey(c)} className="encounter-index-row">
                <div>
                  <strong>
                    <FantasyIcon entry={{ ...c, kind: "creatures" }} className="fantasy-inline" />
                    {c.name}
                  </strong>
                  <p>
                    CR {c.cr} · {c.type} · HP {c.maxHp} · AC {c.ac}
                  </p>
                  <small className="encounter-index-source">{rowSource(c)}</small>
                  {c.environments && <small>{c.environments}</small>}
                </div>
                <button
                  disabled={review}
                  onClick={() => {
                    change({
                      ...draft,
                      combatants: [...draft.combatants, { ...c, id: crypto.randomUUID() }],
                    });
                    setJustAdded(`Added ${c.name}.`);
                  }}
                >
                  Add {c.name}
                </button>
              </div>
            ))}
            {indexPage > 0 && !index.length && <p>No creatures match those filters.</p>}
            <div className="character-toolbar">
              {indexPage > 1 && (
                <button disabled={querying} onClick={() => void search(false, indexPage - 1)}>
                  Previous enemies
                </button>
              )}
              {indexMore && (
                <button disabled={querying} onClick={() => void search(false, indexPage + 1)}>
                  More enemies
                </button>
              )}
            </div>
          </div>
        )}
        {tab === "loot" && (
          <div className="encounter-panel">
            <h3>
              <FantasyIcon ui="gift" size={26} />{" "}
              {review ? "Review the loot award" : "Assigned loot"}
            </h3>
            <p>
              {review
                ? "Adjust the award and choose who receives each item. Save your review, then transfer once."
                : "Attach guaranteed items and optional weighted loot tables. Select a physical result or roll a saved table before concluding."}
            </p>
            <div className="encounter-coins">
              {(["cp", "sp", "ep", "gp", "pp"] as const).map((k) => (
                <label key={k}>
                  {k.toUpperCase()}
                  <input
                    type="number"
                    min="0"
                    value={draft.coins[k]}
                    onChange={(e) =>
                      change({
                        ...draft,
                        coins: { ...draft.coins, [k]: n(e.target.value) },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="text-sm text-muted">
              Total {formatCopper(awardCopper)} ({awardCopper.toLocaleString("en")} cp).
            </p>
            <p className="text-sm">
              Where should the coins go? Choose one purse to keep the original denominations or
              split their value among selected characters.
            </p>
            <fieldset className="coin-split-group" disabled={readOnly}>
              <legend>Coins go to</legend>
              <div className="coin-split-mode">
                <label className={`coin-split-rule${draft.coinSplit ? "" : " is-selected"}`}>
                  <input
                    type="radio"
                    name="encounter-coin-mode"
                    checked={!draft.coinSplit}
                    onChange={() => {
                      const { coinSplit: _split, ...rest } = draft;
                      change({ ...rest, coinPurseId: "" });
                    }}
                  />
                  <span>One purse</span>
                  <small>Every coin goes to one recipient, in the coin types above.</small>
                  {!draft.coinSplit &&
                    recipients(
                      draft.coinPurseId,
                      (v) => {
                        // Q3: remember this choice for the next award in this campaign (this browser only).
                        rememberCoinRecipient(memoryKey, v);
                        if (v) setLastCoinRecipient(v);
                        change({ ...draft, coinPurseId: v });
                      },
                      "Coin recipient",
                    )}
                </label>
                <div className={`coin-split-rule${draft.coinSplit ? " is-selected" : ""}`}>
                  <input
                    type="radio"
                    name="encounter-coin-mode"
                    id="encounter-coin-split"
                    checked={!!draft.coinSplit}
                    onChange={() => {
                      const rule = defaultSplitRule(splitTable);
                      change({
                        ...draft,
                        coinPurseId: "",
                        coinSplit: {
                          purseIds: splitRecipients(splitTable, "dm")
                            .filter((p) => !isNpc(splitTable, p))
                            .map((p) => p.id)
                            .slice(0, 20),
                          remainderRule: rule === "source" ? "party-fund" : rule,
                        },
                      });
                    }}
                  />
                  <label htmlFor="encounter-coin-split">
                    <strong>Split evenly among</strong>
                  </label>
                  <small>Each share is paid largest coins first (gold, silver, copper).</small>
                </div>
              </div>
            </fieldset>
            {!draft.coinSplit &&
              !draft.coinPurseId &&
              awardCopper > 0 &&
              rememberedRecipient &&
              !readOnly && (
                <button
                  type="button"
                  className="loot-last-recipient"
                  onClick={() => change({ ...draft, coinPurseId: rememberedRecipient.id })}
                >
                  Coins to {rememberedRecipient.name}, as last time
                </button>
              )}
            {draft.coinSplit && (
              <>
                <SplitRecipientPicker
                  table={splitTable}
                  actor="dm"
                  legend="Split evenly among"
                  selected={draft.coinSplit.purseIds}
                  onChange={(ids) =>
                    change({
                      ...draft,
                      coinSplit: {
                        ...draft.coinSplit!,
                        purseIds: ids.slice(0, 20),
                        ...(draft.coinSplit!.remainderPurseId &&
                        !ids.includes(draft.coinSplit!.remainderPurseId) &&
                        draft.coinSplit!.remainderRule !== "party-fund"
                          ? { remainderPurseId: undefined }
                          : {}),
                      },
                    })
                  }
                />
                <SplitRules
                  table={splitTable}
                  encounter
                  isDm
                  projected={false}
                  rule={draft.coinSplit.remainderRule}
                  onRule={(r) => {
                    if (r === "source") return;
                    const { remainderPurseId: _old, ...rest } = draft.coinSplit!;
                    change({ ...draft, coinSplit: { ...rest, remainderRule: r } });
                  }}
                  plan={splitPlan}
                  sourceId={null}
                  recipientIds={draft.coinSplit.purseIds}
                  purseId={draft.coinSplit.remainderPurseId ?? ""}
                  onPurseId={(id) =>
                    change({
                      ...draft,
                      coinSplit: { ...draft.coinSplit!, ...(id ? { remainderPurseId: id } : { remainderPurseId: undefined }) },
                    })
                  }
                />
                {splitPlan ? (
                  <SplitPreview
                    plan={splitPlan}
                    table={splitTable}
                    title="Coin preview"
                    note={
                      draft.coins.pp || draft.coins.ep || draft.coins.sp >= 10 || draft.coins.cp >= 10
                        ? "Platinum, electrum and loose silver or copper become gold, silver and copper in the shares."
                        : undefined
                    }
                  />
                ) : awardCopper > 0 ? (
                  <p className="character-error">{splitProblem}</p>
                ) : null}
              </>
            )}
            <div className="character-toolbar">
              <button onClick={() => change({ ...draft, loot: [...draft.loot, blankLoot()] })}>
                Add custom loot
              </button>
              <button
                onClick={() => {
                  const recipient = detail.purses.find((p) => p.kind === "party")?.id;
                  if (recipient)
                    change({
                      ...draft,
                      coinSplit: undefined,
                      coinPurseId: recipient,
                      loot: draft.loot.map(({ pool: _pool, ...l }) => ({
                        ...l,
                        purseId: recipient,
                      })),
                    });
                  else setError("Create a party fund in this campaign first.");
                }}
              >
                Assign all to party inventory
              </button>
              <button
                className="loot-pool-send-all"
                disabled={!poolFund || !draft.loot.length}
                title={poolFund ? undefined : "Add a party fund before sending items to the treasure pool."}
                onClick={() =>
                  change({
                    ...draft,
                    loot: draft.loot.map((l) => ({ ...l, purseId: "", pool: true })),
                  })
                }
              >
                Send all items to the treasure pool
              </button>
            </div>
            <p className="text-sm">
              Choose a recipient for each item. For contested gear, send it to the treasure pool so
              players can make claims.
            </p>
            <p className="text-sm text-muted">
              “Assign all to party inventory” makes the items ordinary holdings of the party fund.
              “Send all items to the treasure pool” puts them in the party fund <em>and</em> opens
              them for Need / Greed / Pass claims.
              {!poolFund && " The treasure pool needs a party fund in this campaign."}
            </p>
            {pooledItems.length > 0 && poolFundRows.length > 1 && (
              <label>
                Treasure pool fund
                <select
                  value={poolFundId ?? ""}
                  onChange={(e) =>
                    change({
                      ...draft,
                      poolFundId: e.target.value === designatedPartyFund(splitTable) ? undefined : e.target.value,
                    })
                  }
                >
                  {poolFundRows.map((fund) => (
                    <option key={fund.id} value={fund.id}>
                      {fund.name} (party fund{fund.id === designatedPartyFund(splitTable) ? " · campaign default" : ""})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <details>
              <summary>Add items from your current catalog</summary>
              <label>
                Find catalog item
                <input value={lootSearch} onChange={(e) => setLootSearch(e.target.value)} />
              </label>
              <p className="text-sm text-muted">
                Catalog items are copied into the encounter with their notes and value. Your current
                device campaign supplies this catalog.
              </p>
              {catalog
                .filter(
                  (c) => !c.service && c.name.toLowerCase().includes(lootSearch.toLowerCase()),
                )
                .slice(0, 20)
                .map((c) => (
                  <button
                    className="encounter-catalog"
                    key={c.id}
                    onClick={() =>
                      change({
                        ...draft,
                        loot: [
                          ...draft.loot,
                          {
                            ...blankLoot(),
                            name: c.name,
                            unitCopper: c.baseCopper,
                            notes: c.notes,
                            catalogId: c.id,
                          },
                        ],
                      })
                    }
                  >
                    <FantasyIcon entry={c} className="fantasy-inline" />
                    Add {c.name}
                  </button>
                ))}
            </details>
            {draft.loot.length > 0 && (
              <div className="loot-bulk-bar" role="group" aria-label="Selected loot">
                <label className="loot-bulk-all">
                  <input
                    type="checkbox"
                    checked={pickedIds.size === draft.loot.length}
                    ref={(el) => {
                      if (el) el.indeterminate = pickedIds.size > 0 && pickedIds.size < draft.loot.length;
                    }}
                    onChange={(e) => setPicked(e.target.checked ? draft.loot.map((l) => l.id) : [])}
                  />
                  Select all
                </label>
                <span className="loot-bulk-count" aria-live="polite">
                  {pickedIds.size} of {draft.loot.length} selected
                </span>
                <label>
                  Assign selected to…
                  <SearchSelect
                    aria-label="Assign selected to…"
                    value=""
                    disabled={!pickedIds.size}
                    onValueChange={(purseId) => {
                      if (!purseId) return;
                      change({ ...draft, loot: assignLoot(draft.loot, pickedIds, { purseId }) });
                      const name = detail.purses.find((p) => p.id === purseId)?.name ?? "the recipient";
                      setPicked([]);
                      setNotice(
                        `Assigned ${pickedIds.size} ${pickedIds.size === 1 ? "item" : "items"} to ${name}. Save the review, then transfer once.`,
                      );
                    }}
                  >
                    <option value="">Choose recipient</option>
                    {detail.purses.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.kind === "party" ? " · party inventory" : ""}
                      </option>
                    ))}
                  </SearchSelect>
                </label>
                <button
                  className="loot-pool-send-selected"
                  disabled={!poolFund || !pickedIds.size}
                  title={poolFund ? undefined : "Add a party fund before sending items to the treasure pool."}
                  onClick={() => {
                    change({ ...draft, loot: assignLoot(draft.loot, pickedIds, { pool: true }) });
                    setPicked([]);
                    setNotice(
                      `Sent ${pickedIds.size} ${pickedIds.size === 1 ? "item" : "items"} to the treasure pool. Save the review, then transfer once.`,
                    );
                  }}
                >
                  Send selected to treasure pool
                </button>
              </div>
            )}
            {draft.loot.map((l, i) => {
              const update = (patch: Partial<Encounter["loot"][number]>) =>
                change({
                  ...draft,
                  loot: draft.loot.map((r, j) => (i === j ? { ...r, ...patch } : r)),
                });
              return (
                <article
                  className={`loot-review-row${pickedIds.has(l.id) ? " is-picked" : ""}`}
                  key={l.id}
                >
                  <input
                    type="checkbox"
                    className="loot-row-pick"
                    aria-label={`Select ${l.name.trim() || `item ${i + 1}`}`}
                    checked={pickedIds.has(l.id)}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? [...picked.filter((x) => x !== l.id), l.id]
                          : picked.filter((x) => x !== l.id),
                      )
                    }
                  />
                  <FantasyIcon entry={l} size={28} className="loot-row-icon" />
                  <label className="loot-row-name">
                    Item name
                    <input value={l.name} onChange={(e) => update({ name: e.target.value })} />
                  </label>
                  <label className="loot-row-qty">
                    Quantity
                    <input
                      type="number"
                      min="1"
                      value={l.quantity}
                      onChange={(e) => update({ quantity: n(e.target.value) })}
                    />
                  </label>
                  <GpValueInput
                    label="Value each (gp)"
                    copper={l.unitCopper}
                    quantity={l.quantity}
                    onCopper={(unitCopper) => update({ unitCopper })}
                  />
                  <div className="loot-row-recipient">
                    {recipients(
                      l.pool ? POOL_VALUE : l.purseId,
                      (v) =>
                        change({
                          ...draft,
                          loot: draft.loot.map((r, j) => {
                            if (i !== j) return r;
                            const { pool: _pool, ...rest } = r;
                            return v === POOL_VALUE ? { ...rest, purseId: "", pool: true } : { ...rest, purseId: v };
                          }),
                        }),
                      `Recipient for item ${i + 1}`,
                      true,
                      "Recipient",
                    )}
                  </div>
                  <details className="loot-row-details">
                    <summary>
                      Details{l.notes.trim() ? " · has notes" : ""}
                      {itemDetailsLabel(l) ? ` · ${itemDetailsLabel(l)}` : ""}
                      <span className="sr-only"> for item {i + 1}</span>
                    </summary>
                    <label>
                      Value each (cp)
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={l.unitCopper}
                        onChange={(e) => update({ unitCopper: n(e.target.value) })}
                      />
                    </label>
                    <label>
                      Item notes
                      <textarea
                        aria-label={`Notes for item ${i + 1}`}
                        value={l.notes}
                        onChange={(e) => update({ notes: e.target.value })}
                      />
                    </label>
                    {/* Item identification: players are told this record until the DM identifies it. */}
                    <label className="loot-row-unidentified">
                      <input
                        type="checkbox"
                        checked={!!l.unidentified}
                        onChange={(e) => {
                          const { unidentified: _u, ...rest } = l;
                          change({
                            ...draft,
                            loot: draft.loot.map((r, j) =>
                              i !== j ? r : e.target.checked ? { ...rest, unidentified: { name: "Unidentified item" } } : rest,
                            ),
                          });
                        }}
                      />{" "}
                      Award unidentified
                    </label>
                    {l.unidentified ? (
                      <>
                        <label>
                          Name players see
                          <input
                            aria-label={`Name players see for item ${i + 1}`}
                            value={l.unidentified.name}
                            maxLength={120}
                            onChange={(e) => update({ unidentified: { ...l.unidentified!, name: e.target.value } })}
                          />
                        </label>
                        <label>
                          Description players see
                          <textarea
                            aria-label={`Description players see for item ${i + 1}`}
                            value={l.unidentified.description ?? ""}
                            onChange={(e) => {
                              const { description: _d, ...rest } = l.unidentified!;
                              update({ unidentified: e.target.value ? { ...rest, description: e.target.value } : rest });
                            }}
                          />
                        </label>
                        <label>
                          Value players see (cp, empty for unknown)
                          <input
                            type="number"
                            min="0"
                            step="1"
                            aria-label={`Value players see for item ${i + 1}`}
                            value={l.unidentified.value ?? ""}
                            onChange={(e) => {
                              const { value: _v, ...rest } = l.unidentified!;
                              update({ unidentified: e.target.value === "" ? rest : { ...rest, value: n(e.target.value) } });
                            }}
                          />
                        </label>
                      </>
                    ) : null}
                    {/* Award item details: the new holding's charges and attunement (item-details.ts). */}
                    <ItemDetailsFields
                      identification={false}
                      itemName={l.name.trim() || `item ${i + 1}`}
                      value={{
                        ...(l.uses ? { uses: l.uses } : {}),
                        ...(l.requiresAttunement !== undefined ? { requiresAttunement: l.requiresAttunement } : {}),
                      }}
                      onChange={(next) => {
                        const { uses: _u, requiresAttunement: _r, ...rest } = l;
                        change({
                          ...draft,
                          loot: draft.loot.map((r, j) =>
                            i !== j
                              ? r
                              : {
                                  ...rest,
                                  ...(next.uses ? { uses: next.uses } : {}),
                                  ...(next.requiresAttunement !== undefined ? { requiresAttunement: next.requiresAttunement } : {}),
                                },
                          ),
                        });
                      }}
                    />
                    <button
                      onClick={() => {
                        setPicked(picked.filter((x) => x !== l.id));
                        change({
                          ...draft,
                          loot: draft.loot.filter((r) => r.id !== l.id),
                        });
                      }}
                    >
                      Remove item
                    </button>
                  </details>
                </article>
              );
            })}
            {!review && !readOnly && (
              <>
                <h3>Loot tables</h3>
                <p>
                  Each table contributes one selected result when the encounter concludes. Weight
                  controls its chance in an app-generated draw. A manual selection represents a
                  physical roll or DM choice.
                </p>
                <button
                  onClick={() =>
                    change({
                      ...draft,
                      tables: [
                        ...draft.tables,
                        {
                          id: crypto.randomUUID(),
                          name: "Loot table",
                          selected: null,
                          entries: [{ weight: 1, loot: blankLoot() }],
                        },
                      ],
                    })
                  }
                >
                  Attach loot table
                </button>
                {draft.tableLibrary ? (
                  <p className="loot-shelf-note">
                    This is the campaign's shelf of saved loot tables. Its tables can be attached to any encounter from
                    that encounter's Loot & rewards tab; edit or remove them here.
                  </p>
                ) : (
                  <>
                    {savedTables.tables.length > 0 && (
                      <label className="loot-saved">
                        Attach a saved table
                        <select
                          value=""
                          disabled={draft.tables.length >= 20}
                          onChange={(e) => {
                            const saved = savedTables.tables.find((t) => t.id === e.target.value);
                            if (saved) change({ ...draft, tables: [...draft.tables, copyTable(saved)] });
                          }}
                        >
                          <option value="">Choose a saved table</option>
                          {savedTables.tables.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.entries.length} {t.entries.length === 1 ? "result" : "results"}
                              {t.die ? `, d${t.die}` : ""})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <RegionalTableBuilder
                      encounter={draft}
                      journalMarket={journal.market}
                      shops={shops}
                      stock={stock}
                      catalog={catalog}
                      stats={srdStats}
                      onAttach={(table) => draft.tables.length < 20 && change({ ...draft, tables: [...draft.tables, table] })}
                    />
                  </>
                )}
                {savedTables.error && <p role="alert">{savedTables.error}</p>}
                {draft.tables.map((t, ti) => {
                  const update = (patch: Partial<Encounter["tables"][number]>) =>
                    change({
                      ...draft,
                      tables: draft.tables.map((r, i) => (i === ti ? { ...r, ...patch } : r)),
                    });
                  return (
                    <article className="encounter-combatant" key={t.id}>
                      <label>
                        Table name
                        <input value={t.name} onChange={(e) => update({ name: e.target.value })} />
                      </label>
                      <TableDieControls table={t} update={update} />
                      {t.entries.map((entry, ei) => (
                        <div className="encounter-table-entry" key={ei}>
                          <label>
                            Result name
                            <input
                              value={entry.loot.name}
                              onChange={(e) =>
                                update({
                                  selected: null,
                                  entries: t.entries.map((r, i) =>
                                    i === ei
                                      ? {
                                          ...r,
                                          loot: {
                                            ...r.loot,
                                            name: e.target.value,
                                          },
                                        }
                                      : r,
                                  ),
                                })
                              }
                            />
                          </label>
                          <label>
                            Weight <small className="loot-range">{entryRanges(t)[ei]}</small>
                            <input
                              type="number"
                              min="1"
                              value={entry.weight}
                              onChange={(e) =>
                                update({
                                  selected: null,
                                  entries: t.entries.map((r, i) =>
                                    i === ei ? { ...r, weight: n(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          </label>
                          <label>
                            Quantity
                            <input
                              type="number"
                              min="1"
                              value={entry.loot.quantity}
                              onChange={(e) =>
                                update({
                                  selected: null,
                                  entries: t.entries.map((r, i) =>
                                    i === ei
                                      ? {
                                          ...r,
                                          loot: {
                                            ...r.loot,
                                            quantity: n(e.target.value),
                                          },
                                        }
                                      : r,
                                  ),
                                })
                              }
                            />
                          </label>
                          <button
                            onClick={() =>
                              update({
                                selected: null,
                                entries: t.entries.filter((_, i) => i !== ei),
                              })
                            }
                          >
                            Remove result
                          </button>
                        </div>
                      ))}
                      <div className="character-toolbar">
                        <button
                          onClick={() =>
                            update({
                              selected: null,
                              entries: [...t.entries, { weight: 1, loot: blankLoot() }],
                            })
                          }
                        >
                          Add result
                        </button>
                        <label>
                          Add catalog result
                          <SearchSelect
                            value=""
                            onValueChange={(selectedValue) => {
                              const c = catalog.find((c) => c.id === selectedValue);
                              if (c)
                                update({
                                  selected: null,
                                  entries: [
                                    ...t.entries,
                                    {
                                      weight: 1,
                                      loot: {
                                        ...blankLoot(),
                                        name: c.name,
                                        unitCopper: c.baseCopper,
                                        notes: c.notes,
                                        catalogId: c.id,
                                      },
                                    },
                                  ],
                                });
                            }}
                          >
                            <option value="">Choose catalog item</option>
                            {catalog
                              .filter((c) => !c.service)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </SearchSelect>
                        </label>
                      </div>
                      <label>
                        Selected result (physical roll or DM choice)
                        <SearchSelect
                          value={t.selected ?? ""}
                          onValueChange={(selectedValue) =>
                            update({
                              selected: selectedValue === "" ? null : n(selectedValue),
                            })
                          }
                        >
                          <option value="">Not resolved</option>
                          {t.entries.map((r, i) => (
                            <option key={i} value={i}>
                              {i + 1}. {r.loot.name} × {r.loot.quantity}
                            </option>
                          ))}
                        </SearchSelect>
                      </label>
                      {manual && (
                        <label>
                          Physical table total (1–
                          {t.entries.reduce((sum, row) => sum + row.weight, 0)})
                          <input
                            aria-label={`${t.name} physical table total`}
                            type="number"
                            step="1"
                            min="1"
                            max={t.entries.reduce((sum, row) => sum + row.weight, 0)}
                            value={tableTotals[t.id] ?? ""}
                            onChange={(e) =>
                              setTableTotals({ ...tableTotals, [t.id]: e.target.value })
                            }
                          />
                        </label>
                      )}
                      <div className="character-toolbar">
                        <button
                          disabled={
                            dirty ||
                            !!pendingRoll.current ||
                            (manual && !(tableTotals[t.id] ?? "").trim())
                          }
                          onClick={() => void roll(t.id)}
                        >
                          {manual ? "Record physical loot-table roll" : "Roll saved loot table"}
                        </button>
                        {!draft.tableLibrary && (
                          <button
                            type="button"
                            disabled={savedTables.busy}
                            onClick={() =>
                              void savedTables.save(t).then((ok) => ok && setNotice(`"${t.name}" is saved for reuse under ${SHELF_NAME}.`))
                            }
                          >
                            Save for reuse
                          </button>
                        )}
                        <button
                          onClick={() =>
                            change({
                              ...draft,
                              tables: draft.tables.filter((r) => r.id !== t.id),
                            })
                          }
                        >
                          Remove table
                        </button>
                      </div>
                    </article>
                  );
                })}
              </>
            )}
            {review && (
              <div className="encounter-award">
                <h3>Transfer reviewed loot</h3>
                <p>
                  Check each recipient and the total. Confirming updates the campaign inventory and
                  ledger together and saves one receipt. The stored receipt prevents this encounter
                  from awarding twice, including after a connection failure: if a transfer is
                  unconfirmed, check the encounter receipt and connection status before retrying,
                  keep this review open and don’t create a second award.
                </p>
                <section
                  aria-label="Recipient award preview"
                  className="encounter-recipient-preview"
                >
                  <h4>Recipient preview</h4>
                  {awardPreview.recipients.map((recipient) => (
                    <article key={recipient.id}>
                      <strong>{recipient.name}</strong>
                      {recipient.coins && <p>Coins: {formatCoins(recipient.coins)}</p>}
                      {recipient.items.length > 0 && (
                        <ul>
                          {recipient.items.map((item) => (
                            <li key={item.id}>
                              {item.name} × {item.quantity}
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  ))}
                  {awardPreview.pool && (
                    <article className="loot-pool-preview">
                      <strong>Treasure pool · {awardPreview.pool.fund?.name ?? "no party fund"}</strong>
                      <ul>
                        {awardPreview.pool.items.map((item) => (
                          <li key={item.id}>
                            {item.name} × {item.quantity}
                          </li>
                        ))}
                      </ul>
                      <p className="text-sm text-muted">
                        Party members can mark Need, Greed or Pass as soon as the transfer finishes.
                      </p>
                    </article>
                  )}
                  {!awardPreview.recipients.length &&
                    !awardPreview.pool &&
                    !awardPreview.unresolved.length &&
                    !awardPreview.unresolvedCoins && (
                      <p>No coins or items are attached to this award.</p>
                    )}
                  {awardPreview.unresolvedCoins && (
                    <p className="character-error">Coins need an existing recipient.</p>
                  )}
                  {awardPreview.unresolved.length > 0 && (
                    <ul>
                      {awardPreview.unresolved.map((item, index) => (
                        <li key={item.id}>
                          Unassigned item: {item.name} × {item.quantity}. Choose its recipient above
                          (item {draft.loot.findIndex((row) => row.id === item.id) + 1 || index + 1}
                          ).
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <EncounterXpChooser
                  key={`${detail.id}-review-xp`}
                  combatants={draft.combatants}
                  encounterName={draft.name}
                  table={splitTable}
                  mode={detail.xpMode ?? "xp"}
                  onChange={setXpChoice}
                />
                <div className="encounter-readiness" aria-label="Before transferring">
                  {readiness.transfer.length ? (
                    <>
                      <strong>Before transferring</strong>
                      <ul>
                        {readiness.transfer.map((reason, index) => (
                          <li key={index}>{reason}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p>
                      Ready to transfer this saved review. Campaign permissions and recipients are
                      checked again when you confirm.
                    </p>
                  )}
                  {!currentContext && detail.code !== "personal" && detail.code !== "device" && (
                    <p>
                      Current campaign turn and pending actions are checked by the server; resume
                      this room to see their live status here.
                    </p>
                  )}
                </div>
                <p className="text-sm text-muted">
                  Transfer from the bar at the bottom of the screen. It stays in view while you
                  review.
                </p>
              </div>
            )}
          </div>
        )}
      </fieldset>
      {tab === "rolls" && (
        <div className="encounter-panel">
          <h3>
            <FantasyIcon ui="Dice" size={26} /> Encounter rolls
          </h3>
          <p>
            Physical results are labeled Manual. Virtual rolls are generated and recorded by the
            app. Changing the source changes your device’s Roll mode setting. Apply results to
            initiative, HP and gameplay yourself.
          </p>
          <fieldset disabled={busy || readOnly || review || dirty} className="encounter-fieldset">
            <div className="encounter-grid">
              <label>
                Roll label
                <input value={rollLabel} onChange={(e) => setRollLabel(e.target.value)} />
              </label>
              <label>
                Dice formula
                <input
                  placeholder="1d20+3"
                  value={formula}
                  onChange={(e) => setFormula(e.target.value)}
                />
              </label>
              <label>
                Roll source
                <select
                  aria-label="Roll source"
                  value={manual ? "manual" : "server"}
                  onChange={(e) => setManual(e.target.value === "manual")}
                >
                  <option value="manual">Manual / physical dice</option>
                  <option value="server">App-generated</option>
                </select>
              </label>
              {manual && (
                <label>
                  Manual total
                  <input type="number" value={total} onChange={(e) => setTotal(e.target.value)} />
                </label>
              )}
            </div>
            <button disabled={!!pendingRoll.current} onClick={() => void roll()}>
              {manual ? "Record manual roll" : "Roll dice"}
            </button>
          </fieldset>
          {pendingRoll.current && (
            <button disabled={busy} onClick={() => void roll(undefined, true)}>
              Retry pending roll
            </button>
          )}
          <ol className="encounter-rolls">
            {rolls.map((r) => (
              <li key={r.seq}>
                <div>
                  <strong>{r.label}</strong>
                  <span>
                    {r.source === "manual" ? "Manual" : "App-generated"} · {r.formula} ·{" "}
                    {new Date(r.at).toLocaleString()}
                  </span>
                </div>
                <strong>{r.resultName || r.total}</strong>
              </li>
            ))}
          </ol>
          {!rolls.length && <p>No rolls recorded yet.</p>}
          {moreRolls && (
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await encounterRequest<{
                    rolls: Roll[];
                    more: boolean;
                  }>("encounters/log", { id, before: rolls.at(-1)?.seq });
                  setRolls([...rolls, ...r.rolls]);
                  setMoreRolls(r.more);
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Older rolls
            </button>
          )}
        </div>
      )}
      {tab === "loot" && review && (
        // Design D1: the total, who gets what and the one transfer stay in view while reviewing.
        <section className="loot-review-footer" aria-label="Loot transfer">
          <div className="loot-review-footer-summary">
            <strong>
              Total {formatCopper(awardCopper + lootValueCopper(draft.loot))}
            </strong>
            <small className="loot-review-footer-coins">
              {formatCopper(awardCopper)} coins · {draft.loot.length}{" "}
              {draft.loot.length === 1 ? "item" : "items"} worth{" "}
              {formatCopper(lootValueCopper(draft.loot))}
            </small>
            <small className="loot-review-footer-recipients">{recipientSummary(awardPreview)}</small>
            {(readiness.transfer.length > 0 || xpChoice.problem) && (
              <small className="loot-review-footer-reason">{readiness.transfer[0] ?? xpChoice.problem}</small>
            )}
          </div>
          <div className="loot-review-footer-actions">
            {dirty && (
              <button
                disabled={locked}
                onClick={() => void action("save", { encounter: draft })}
              >
                Save review
              </button>
            )}
            <button
              className="loot-review-transfer"
              disabled={readiness.transfer.length > 0 || !!xpChoice.problem}
              onClick={async () => {
                if (
                  await requestConfirm({
                    title: "Transfer the reviewed loot?",
                    body: `The reviewed loot from “${draft.name}” goes to the selected campaign inventories.${
                      xpChoice.input?.unit === "xp"
                        ? ` ${xpChoice.input.total.toLocaleString("en-US")} XP goes to the chosen characters' sheets.`
                        : xpChoice.input
                          ? " The chosen characters' sheets each mark a milestone."
                          : ""
                    }`,
                    confirmLabel: "Transfer loot",
                  })
                )
                  void action("award", xpChoice.input ? { xp: xpChoice.input } : {});
              }}
            >
              Transfer loot once
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Same canonical editor/loot review, hosted inside the map's persistent panel. */
/** Item value in gold with a live echo (design D8/#11). Copper stays the stored unit. */
function GpValueInput({
  label,
  copper,
  quantity,
  onCopper,
}: {
  label: string;
  copper: number;
  quantity: number;
  onCopper: (copper: number) => void;
}) {
  // What the DM is typing, until they leave the field; otherwise the stored copper in gold.
  const [raw, setRaw] = useState<string | null>(null);
  const echoId = useId();
  const parsed = raw === null ? copper : parseGpValue(raw);
  return (
    <div className="loot-row-value">
      <label>
        {label}
        <input
          inputMode="decimal"
          autoComplete="off"
          aria-describedby={echoId}
          aria-invalid={parsed === null}
          value={raw ?? gpInputText(copper)}
          onChange={(e) => {
            setRaw(e.target.value);
            const next = parseGpValue(e.target.value);
            if (next !== null && next !== copper) onCopper(next);
          }}
          onBlur={() => setRaw(null)}
        />
      </label>
      <small id={echoId} className="loot-row-echo" aria-live="polite">
        {parsed === null
          ? "Enter gold (250 or 2.5) or coins (2 gp 5 sp), up to 10,000 gp."
          : valueEcho(parsed, quantity)}
      </small>
    </div>
  );
}

export function EncounterMapEditor({id}:{id:string}) {
  const seat=useSeat();
  if(seat.role!=='dm')return <p>Only the DM can manage this encounter.</p>;
  return <EncounterEditor id={id} onDirty={()=>{}} onSaved={()=>{}}/>;
}
