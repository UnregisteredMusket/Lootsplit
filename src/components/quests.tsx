/**
 * Quest log screens (docs/QUESTS.md; mockups approved by the owner on 2026-10-25). "Quests" for
 * the DM and "Quest log" for players at /features/quests, the Desk card, the player Home card, the
 * NPC strip, the Here group and the "Quest updated" toast. Every change is one DM-only `quest-*`
 * command (or a player's private `journal-note`); nothing here moves coins or items.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, Dices, EyeOff, Lock, Map as MapIcon, Pin, Plus, Trash2, X } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { PlayerQuestRenown, QuestGiverFaction, QuestRenownEditor, QuestRenownOffer } from "@/components/quest-renown";
import { FantasyIcon } from "@/components/fantasy-icon";
import { Button, Field, Modal, Switch, TextArea, TextInput, Select } from "@/components/ui";
import { useEconomy, useCommandId } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { characterVisible } from "@/lib/quire/character-position";
import { questAudienceCharacters, questCharacter, questsOf } from "@/lib/quire/quests";
import { previewQuestAs } from "@/lib/quire/quest-preview";
import { emptyCloudTable } from "@/lib/quire/cloud";
import { MAX_QUEST_OBJECTIVES, MAX_QUEST_OTHER_GIVERS, QUEST_TEXT, type Quest, type QuestAudience, type QuestDraft } from "@/lib/quire/quests-schema";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { activeGroups, groupInfo, groupMembers, MAIN_GROUP, partySplit } from "@/lib/quire/party-groups";
import { formatCopper } from "@/lib/quire/money";
import {
  audienceLabel,
  giverName,
  giverNames,
  otherGiverNames,
  nextObjective,
  npcQuests,
  objectiveProgress,
  placeName,
  questMapHref,
  questStateKey,
  questsByTab,
  questUpdated,
  readQuestState,
  revealed,
  stampLabel,
  questDraft,
  linkableMapPins,
  noteOwner,
  type QuestTab,
} from "@/lib/quire/quest-view";
import type { CloudTable } from "@/lib/quire/cloud";
import { cn } from "@/lib/cn";
import { useKeptQuestDrafts, useQuestCommand, useQuestState } from "@/components/quest-hooks";
import { dropQuestDraft, keepQuestDraft, keptQuestDrafts, NEW_QUEST_DRAFT } from "@/lib/quire/quest-drafts";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { useRouter } from "@tanstack/react-router";
import { appLinkDestination } from "@/lib/quire/feature-navigation";
import { ConnectionsEditor, QuestConnections, QuestWebView } from "@/components/quest-connections-view";
import { QuestImport } from "@/components/quest-import";
import { QuestGeneratorPanel } from "@/components/quest-generator-panel";
import { questConnections } from "@/lib/quire/quest-connections";

type Table = Pick<CloudTable, "purses" | "journal" | "ledger">;

function useQuestTable(): Table & { ready: boolean } {
  const economy = useEconomy();
  return useMemo(
    () => ({ purses: economy.purses, journal: economy.journal as Table["journal"], ledger: economy.ledger, ready: economy.ready }),
    [economy.purses, economy.journal, economy.ledger, economy.ready],
  );
}
/** Client-side navigation (never a document reload, so the title screen never replays). */
function useGo() {
  const router = useRouter();
  return (href: string) => {
    const url = appLinkDestination(href, router.state.location.href);
    void router.navigate({ to: url.pathname as never, search: router.options.parseSearch!(url.search) as never, hash: url.hash.slice(1) });
  };
}
const questHref = (id?: string) => `/features/quests${id ? `?quest=${encodeURIComponent(id)}` : ""}`;

function Chip({ children, tone = "plain", icon }: { children: ReactNode; tone?: "plain" | "main" | "new" | "hidden" | "done" | "failed"; icon?: ReactNode }) {
  return (
    <span className={`quest-chip ${tone}`}>
      {icon}
      {children}
    </span>
  );
}
function ObjectiveMark({ state, hidden }: { state: string; hidden?: boolean }) {
  return (
    <span
      className={cn("quest-mark", state, hidden && "hidden-objective")}
      aria-hidden="true"
    />
  );
}
const stateWord = (state: string) => (state === "done" ? "Done" : state === "failed" ? "Failed" : "Open");

// ---------------------------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------------------------

export function QuestsScreen({ initialQuest }: { initialQuest?: string }) {
  const seat = useSeat();
  return seat.role === "dm" ? <DmQuests initialQuest={initialQuest} /> : <PlayerQuestLog initialQuest={initialQuest} />;
}

function QuestRow({
  q,
  t,
  selected,
  onOpen,
  updated,
  followed,
  unsaved,
  pick,
  onDelete,
}: {
  q: Quest;
  t: Table;
  selected: boolean;
  onOpen: () => void;
  updated?: boolean;
  followed?: boolean;
  /** The DM has edits to this quest that are kept but not saved. */
  unsaved?: boolean;
  /** Drafts: a tick box to choose this draft for Delete selected. */
  pick?: { checked: boolean; onChange: (checked: boolean) => void };
  /** Drafts: delete this one (asks first). */
  onDelete?: () => void;
}) {
  const seat = useSeat();
  const next = nextObjective(q);
  const where = placeName(t, next?.locationId ?? q.locationIds[0]);
  return (
    <li className={cn(pick && "quest-row-pickable")}>
      {pick && (
        <label className="quest-row-pick">
          <input type="checkbox" checked={pick.checked} aria-label={`Select ${q.title}`} onChange={(e) => pick.onChange(e.target.checked)} />
        </label>
      )}
      <button type="button" className={cn("quest-row", selected && "selected")} aria-current={selected ? "true" : undefined} onClick={onOpen}>
        <FantasyIcon ui="scroll" size={30} className="quest-row-icon" />
        <span className="quest-row-body">
          <strong>{q.title}</strong>
          {next ? <span className="quest-row-next">{next.text}</span> : null}
          <span className="quest-chips">
            {q.main && <Chip tone="main">Main</Chip>}
            {q.category && <Chip>{q.category}</Chip>}
            {updated && <Chip tone="new">Updated</Chip>}
            {unsaved && <Chip tone="new">Unsaved</Chip>}
            {followed && <Chip icon={<Pin size={12} aria-hidden="true" />}>Following</Chip>}
            {seat.role === "dm" || q.audience.kind === "characters" ? <Chip>{audienceLabel(t, q, seat)}</Chip> : null}
            {where && <Chip>{where}</Chip>}
          </span>
        </span>
        <span aria-hidden="true" className="quest-row-chevron">›</span>
      </button>
      {onDelete && (
        <button type="button" className="quest-row-delete" aria-label={`Delete ${q.title}`} title="Delete draft" onClick={onDelete}>
          <Trash2 size={18} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count: number }[] }) {
  return (
    <div className="quest-tabs" role="tablist" aria-label="Quest lists">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}>
          {o.label} <span>{o.count}</span>
        </button>
      ))}
    </div>
  );
}

// --- Player ---------------------------------------------------------------------------------

/** A quest's essentials in the connections map's panel (a player's quests are already projected). */
function WebQuestDetail({ q, t, dm = false }: { q: Quest; t: Table; dm?: boolean }) {
  const giver = giverNames(t, q);
  const progress = objectiveProgress(q);
  const open = q.objectives.filter((o) => o.state === "open" && (dm || !o.hidden));
  const where = placeName(t, q.locationIds[0]);
  return (
    <div className="quest-web-detail">
      {(giver || where) && <p className="quest-muted">{[giver && `From ${giver}`, where].filter(Boolean).join(" · ")}</p>}
      {q.summary ? <p>{q.summary}</p> : dm ? <p className="quest-muted">Nothing for players to read yet.</p> : null}
      {progress.total > 0 && (
        <p className="quest-muted">
          Objectives: {progress.done} of {progress.total} done
        </p>
      )}
      {open.length > 0 && (
        <ul className="quest-web-objectives">
          {open.slice(0, 5).map((o) => (
            <li key={o.id}>
              {o.text}
              {o.hidden ? " (hidden from players)" : ""}
            </li>
          ))}
          {open.length > 5 && <li className="quest-muted">and {open.length - 5} more</li>}
        </ul>
      )}
      {q.rewardText && <p className="quest-muted">Reward: {q.rewardText}</p>}
    </div>
  );
}

/** List or connections view (shown once any quest this seat can read is connected). */
function ViewToggle({ value, onChange }: { value: "list" | "web"; onChange: (v: "list" | "web") => void }) {
  return (
    <div className="quest-view-toggle" role="group" aria-label="Show quests as">
      <button type="button" aria-pressed={value === "list"} onClick={() => onChange("list")}>
        List
      </button>
      <button type="button" aria-pressed={value === "web"} onClick={() => onChange("web")}>
        Connections
      </button>
    </div>
  );
}
const hasConnections = (quests: Quest[]) => {
  const ids = new Set(quests.map((q) => q.id));
  return quests.some((q) => q.after?.some((a) => ids.has(a.questId)));
};

function PlayerQuestLog({ initialQuest }: { initialQuest?: string }) {
  const t = useQuestTable();
  const seat = useSeat();
  const { state, follow, markSeen } = useQuestState();
  const tabs = questsByTab(t);
  const [tab, setTab] = useState<"play" | "done" | "failed">("play");
  const [selected, setSelected] = useState(initialQuest ?? "");
  const [view, setView] = useState<"list" | "web">("list");
  const all = questsOf(t);
  const quest = all.find((q) => q.id === selected);
  useEffect(() => {
    if (quest) markSeen(quest);
  }, [quest?.id, quest?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t.ready) return <p className="text-muted">Loading…</p>;
  const mine = t.purses.filter((p) => seat.purseIds.includes(p.id) && p.kind === "character");
  if (quest)
    return (
      <div className="quest-screen">
        <button type="button" className="quest-back" onClick={() => setSelected("")}>
          ← Quest log
        </button>
        <PlayerQuestDetail q={quest} t={t} all={all} onOpen={setSelected} updated={questUpdated(state, quest)} following={state.follow === quest.id} onFollow={() => follow(state.follow === quest.id ? undefined : quest.id)} />
      </div>
    );
  const followed = all.find((q) => q.id === state.follow && q.status === "active");
  const list = tabs[tab];
  return (
    <div className="quest-screen">
      <p className="eyebrow">{mine.map((p) => p.name).join(", ") || "Your character"}</p>
      {hasConnections(all) && <ViewToggle value={view} onChange={setView} />}
      {view === "web" && hasConnections(all) ? (
        <QuestWebView quests={all} onOpen={(id) => { setSelected(id); setView("list"); }} renderDetail={(q) => <WebQuestDetail q={q} t={t} />} />
      ) : (
      <>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "play", label: "Active", count: tabs.play.length },
          { value: "done", label: "Done", count: tabs.done.length },
          { value: "failed", label: "Failed", count: tabs.failed.length },
        ]}
      />
      {tab === "play" && followed ? <FollowingCard q={followed} t={t} open={() => setSelected(followed.id)} /> : null}
      {list.length ? (
        <ul className="quest-list">
          {list.map((q) => (
            <QuestRow key={q.id} q={q} t={t} selected={false} onOpen={() => setSelected(q.id)} updated={questUpdated(state, q)} followed={state.follow === q.id} />
          ))}
        </ul>
      ) : (
        <p className="quest-empty">
          {tab === "play"
            ? "No quests yet. When your DM shares a quest with you, it appears here."
            : tab === "done"
              ? "No finished quests yet."
              : "No failed quests."}
        </p>
      )}
      </>
      )}
    </div>
  );
}

function FollowingCard({ q, t, open }: { q: Quest; t: Table; open: () => void }) {
  const visible = q.objectives.filter((o) => !o.hidden);
  const lastDone = [...visible].reverse().find((o) => o.state !== "open");
  const next = nextObjective(q);
  const seat = useSeat();
  const showOnMap = questMapHref(t, q, seat);
  return (
    <section className="quest-following" aria-label={`Following: ${q.title}`}>
      <span className="quest-following-tag">Following</span>
      <p className="eyebrow">{q.main ? "Main quest" : "Quest"}</p>
      <h2>{q.title}</h2>
      <ul className="quest-objectives compact">
        {[lastDone, next].filter(Boolean).map((o) => (
          <li key={o!.id} className={o!.state}>
            <ObjectiveMark state={o!.state} />
            <span>
              <span className="quest-objective-text">{o!.text}</span>
              {o!.locationId && <small>{placeName(t, o!.locationId)}</small>}
            </span>
          </li>
        ))}
      </ul>
      <div className="quest-actions">
        {showOnMap && (
          <AppLink className="quick-action" href={showOnMap}>
            <MapIcon size={16} aria-hidden="true" /> Show on map
          </AppLink>
        )}
        <button type="button" className="quest-link" onClick={open}>
          Open quest →
        </button>
      </div>
    </section>
  );
}

function PlayerQuestDetail({ q, t, all, onOpen, updated, following, onFollow }: { q: Quest; t: Table; all: Quest[]; onOpen: (id: string) => void; updated: boolean; following: boolean; onFollow: () => void }) {
  const seat = useSeat();
  const giver = giverName(t, q);
  const giverNpc = t.journal?.world?.npcs.find((n) => n.id === q.giverNpcId);
  const progress = objectiveProgress(q);
  const showOnMap = questMapHref(t, q, seat);
  const seenBefore = useRef(readQuestState(questStateKey(seat)).seen[q.id]);
  return (
    <article className="quest-detail">
      <div className="quest-chips">
        <Chip tone={q.status === "completed" ? "done" : q.status === "failed" ? "failed" : "plain"}>
          {q.status === "active" ? "Active" : q.status === "completed" ? "Done" : "Failed"}
        </Chip>
        {q.main && <Chip tone="main">Main</Chip>}
        {q.category && <Chip>{q.category}</Chip>}
        {q.arc && <Chip>{q.arc}</Chip>}
        {updated && <Chip tone="new">Updated</Chip>}
        {q.audience.kind === "characters" && <Chip>{audienceLabel(t, q, seat)}</Chip>}
      </div>
      <h2 className="quest-title">{q.title}</h2>
      {giver && (
        <div className="quest-giver">
          <span>
            <strong>{giver}</strong>
            {giverNpc && <small>{placeName(t, giverNpc.locationId)}</small>}
          </span>
          <AppLink className="quick-action" href={`/features/npcs?npc=${encodeURIComponent(q.giverNpcId!)}`}>
            Talk
          </AppLink>
        </div>
      )}
      {otherGiverNames(t, q).map((g) => {
        const npc = t.journal?.world?.npcs.find((n) => n.id === g.id);
        return (
          <div className="quest-giver" key={g.id}>
            <span>
              <strong>{g.name}</strong>
              <small>{[giver ? "Also gives this quest" : "Gives this quest", npc && placeName(t, npc.locationId)].filter(Boolean).join(" · ")}</small>
            </span>
            <AppLink className="quick-action" href={`/features/npcs?npc=${encodeURIComponent(g.id)}`}>
              Talk
            </AppLink>
          </div>
        );
      })}
      <QuestGiverFaction quest={q} />
      {q.summary && <p className="quest-summary">{q.summary}</p>}
      <div className="quest-actions">
        {q.status === "active" && (
          <Button variant={following ? "secondary" : "primary"} aria-pressed={following} onClick={onFollow}>
            <Pin size={16} aria-hidden="true" /> {following ? "Following" : "Follow this quest"}
          </Button>
        )}
        {showOnMap && (
          <AppLink className="quick-action" href={showOnMap}>
            <MapIcon size={16} aria-hidden="true" /> Show on map
          </AppLink>
        )}
      </div>
      <section aria-label="Objectives">
        <h3 className="quest-heading">
          Objectives
          {progress.total ? <small>{progress.done} of {progress.total} done</small> : null}
        </h3>
        <ul className="quest-objectives">
          {q.objectives.map((o) => {
            const fresh = seenBefore.current !== undefined && (o.changedAt ?? 0) > seenBefore.current && o.state === "open";
            return (
              <li key={o.id} className={cn(o.state, fresh && "fresh")}>
                <ObjectiveMark state={o.state} />
                <span>
                  <span className="quest-objective-text">{o.text}</span>
                  <small>
                    {fresh && <Chip tone="new">New</Chip>}
                    {o.optional && "Optional · "}
                    {o.state !== "open" ? `${stateWord(o.state)}${o.sessionId ? ` · ${stampLabel(t, { sessionId: o.sessionId })}` : ""}` : ""}
                    {o.locationId ? ` ${placeName(t, o.locationId)}` : ""}
                  </small>
                </span>
              </li>
            );
          })}
          {!q.objectives.length && <li className="quest-empty">No objectives yet.</li>}
        </ul>
      </section>
      {(q.rewardText || q.rewardLinks.length > 0) && (
        <section className="quest-reward" aria-label="Reward">
          <strong>Reward promised</strong>
          {q.rewardText && <p>{q.rewardText}</p>}
          {q.rewardLinks.map((l) => (
            <Chip key={`${l.kind}:${l.id}`} tone="done">
              Linked: {l.label ?? "Receipt"}
            </Chip>
          ))}
          <small>Your DM pays rewards when the quest is done.</small>
        </section>
      )}
      {q.renownRewards?.length ? (
        <section className="quest-reward" aria-label="Renown">
          <PlayerQuestRenown quest={q} purseIds={seat.purseIds} />
        </section>
      ) : null}
      <QuestConnections quests={all} quest={q} onOpen={onOpen} />
      <Chronicle q={q} t={t} />
      <MyNotes q={q} />
    </article>
  );
}

function Chronicle({ q, t, dm = false, heading = true }: { q: Quest; t: Table; dm?: boolean; heading?: boolean }) {
  const lines = [...q.log].reverse();
  return (
    <section aria-label="Chronicle">
      {heading && <h3 className="quest-heading">Chronicle</h3>}
      {lines.length ? (
        <ol className="quest-chronicle">
          {lines.map((l) => (
            <li key={l.id} className={l.shared ? "" : "dm-only"}>
              <small>
                {stampLabel(t, l)}
                {dm ? (l.shared ? " · shared with players" : " · DM only") : ""}
              </small>
              <p>{l.text}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="quest-empty">Nothing written yet.</p>
      )}
    </section>
  );
}

/** Private journal entries linked to the quest (owner decision D5). */
function MyNotes({ q }: { q: Quest }) {
  const { journal, purses: economyPurses } = useEconomy();
  const seat = useSeat();
  const { busy, run } = useQuestCommand();
  const [text, setText] = useState("");
  const { commandId, renew } = useCommandId(`${q.id}:${text}`);
  // The note belongs to one of this seat's characters who know the quest.
  const own = noteOwner(q, seat.purseIds, economyPurses);
  const notes = (journal.entries ?? []).filter((e) => e.questId === q.id && e.visibility === "player");
  if (!own) return null;
  return (
    <section aria-label="My notes">
      <h3 className="quest-heading">
        My notes <small>Private · only you see these</small>
      </h3>
      {notes.map((n) => (
        <p key={n.id} className="quest-note">
          {n.text}
        </p>
      ))}
      <Field label="Add a private note">
        <TextArea value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Button
        className="mt-2"
        variant="secondary"
        disabled={busy || !text.trim()}
        onClick={async () => {
          const ok = await run(
            { id: commandId, kind: "journal-note", title: `Notes · ${q.title}`.slice(0, 100), text: text.trim(), visibility: "player", purseId: own, reportIds: [], questId: q.id },
            "Note saved. Only you can read it.",
          );
          if (ok) {
            setText("");
            renew();
          }
        }}
      >
        Save note
      </Button>
    </section>
  );
}

// --- DM -------------------------------------------------------------------------------------

function DmQuests({ initialQuest }: { initialQuest?: string }) {
  const t = useQuestTable();
  const tabs = questsByTab(t);
  const all = questsOf(t);
  const initial = all.find((q) => q.id === initialQuest);
  const [tab, setTab] = useState<QuestTab>(initial ? questTabOf(initial) : "play");
  // `?quest=new` (the command palette's New quest) opens the editor for a new draft.
  const [selected, setSelected] = useState<string>(initialQuest === "new" ? "" : (initialQuest ?? ""));
  const [creating, setCreating] = useState(initialQuest === "new");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "web">("list");
  // Drafts chosen for Delete selected, and the drafts waiting in the confirm sheet.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<Quest[] | null>(null);
  const [generating, setGenerating] = useState(false);
  // Unsaved edits are kept by quest while the DM looks at Connections or at another quest: those
  // are navigation, not a decision to discard. A kept draft of a quest that no longer exists goes.
  const { key: draftsKey, kept } = useKeptQuestDrafts();
  const ready = t.ready;
  useEffect(() => {
    if (!ready) return;
    for (const id of Object.keys(kept)) if (id !== NEW_QUEST_DRAFT && !all.some((q) => q.id === id)) dropQuestDraft(draftsKey, id);
  }, [ready, kept, all, draftsKey]);
  const open = (id: string) => {
    setCreating(false);
    setSelected(id);
    setView("list");
  };
  const quest = all.find((q) => q.id === selected);
  const questTabNow = quest ? questTabOf(quest) : undefined;
  useEffect(() => {
    if (questTabNow) setTab(questTabNow);
  }, [questTabNow]);
  if (!t.ready) return <p className="text-muted">Loading…</p>;
  const shown = tabs[tab].filter((q) =>
    `${q.title} ${q.category ?? ""} ${q.arc ?? ""} ${giverNames(t, q)} ${q.locationIds.map((id) => placeName(t, id)).join(" ")}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase()),
  );
  const detail = creating ? (
    <QuestEditor
      key="new"
      t={t}
      keepKey={draftsKey}
      onSaved={(id) => {
        setCreating(false);
        setSelected(id);
        setTab("drafts");
      }}
      onCancel={() => setCreating(false)}
    />
  ) : quest ? (
    <QuestEditor key={quest.id} t={t} quest={quest} keepKey={draftsKey} onSaved={() => undefined} onDeleted={() => setSelected("")} onOpenQuest={open} />
  ) : null;
  return (
    <div className={cn("quest-screen dm", (detail ? "has-detail" : ""))}>
      {deleting && (
        <DeleteDrafts
          drafts={deleting}
          close={() => setDeleting(null)}
          onDeleted={(ids) => {
            setPicked(new Set([...picked].filter((id) => !ids.includes(id))));
            if (ids.includes(selected)) setSelected("");
          }}
        />
      )}
      <div className="quest-toolbar">
        <ViewToggle value={view} onChange={setView} />
        <QuestImport onImported={() => { setTab("drafts"); setView(hasConnections(questsOf(t)) ? "web" : "list"); }} />
        <Button onClick={() => { setCreating(true); setSelected(""); setView("list"); }}>
          <Plus size={16} aria-hidden="true" /> New quest
          {kept[NEW_QUEST_DRAFT] && !(creating && view === "list") ? <Chip tone="new">Unsaved</Chip> : null}
        </Button>
        <Button variant="secondary" aria-expanded={generating} onClick={() => setGenerating(!generating)}>
          <Dices size={16} aria-hidden="true" /> Generate a quest
        </Button>
      </div>
      {generating && (
        <QuestGeneratorPanel
          table={t}
          onCreated={(id) => {
            setGenerating(false);
            setTab("drafts");
            open(id);
          }}
        />
      )}
      {view === "web" ? (
        <QuestWebView quests={all} dm onOpen={open} renderDetail={(q) => <WebQuestDetail q={q} t={t} dm />} />
      ) : (
      <div className="quest-columns">
        <div className={cn("quest-list-column", detail && "quest-hide-phone")}>
          <label className="block">
            <span className="sr-only">Search quests, givers, places</span>
            <TextInput placeholder="Search quests, givers, places" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "play", label: "In play", count: tabs.play.length },
              { value: "drafts", label: "Drafts", count: tabs.drafts.length },
              { value: "done", label: "Done", count: tabs.done.length },
              { value: "failed", label: "Failed", count: tabs.failed.length },
              { value: "archived", label: "Archived", count: tabs.archived.length },
            ]}
          />
          {tab === "drafts" && tabs.drafts.length > 0 && (
            <DraftSelection
              shown={shown}
              drafts={tabs.drafts}
              picked={picked}
              setPicked={setPicked}
              onDelete={setDeleting}
            />
          )}
          {shown.length ? (
            <ul className="quest-list">
              {shown.map((q) => (
                <QuestRow
                  key={q.id}
                  q={q}
                  t={t}
                  selected={q.id === selected && !creating}
                  unsaved={q.id in kept}
                  onOpen={() => open(q.id)}
                  {...(tab === "drafts"
                    ? {
                        pick: {
                          checked: picked.has(q.id),
                          onChange: (on: boolean) => {
                            const next = new Set(picked);
                            if (on) next.add(q.id);
                            else next.delete(q.id);
                            setPicked(next);
                          },
                        },
                        onDelete: () => setDeleting([q]),
                      }
                    : {})}
                />
              ))}
            </ul>
          ) : (
            <p className="quest-empty">
              {tab === "drafts"
                ? "No drafts. New quests start here, visible only to you."
                : tab === "play"
                  ? "No quests in play. Write one with New quest, then choose who knows about it."
                  : "Nothing here."}
            </p>
          )}
          <p className="quest-hint">Players see only quests you reveal to them. DM notes and hidden objectives are never sent.</p>
        </div>
        {detail && (
          <div className="quest-detail-column">
            <button type="button" className="quest-back quest-phone-only" onClick={() => { setCreating(false); setSelected(""); }}>
              ← Quests
            </button>
            {detail}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
const questTabOf = (q: Quest): QuestTab => (q.archived ? "archived" : q.status === "completed" ? "done" : q.status === "failed" ? "failed" : revealed(q) ? "play" : "drafts");

const emptyDraft = (): QuestDraft => ({ title: "", summary: "", category: "", arc: "", after: [], locationIds: [], markers: [], areas: [], objectives: [] });
/** "Also given by": up to five more quest-givers (protocol 38), listed under the giver. */
function OtherGivers({ npcs, draft, set }: { npcs: Array<{ id: string; name: string; visible?: boolean }>; draft: QuestDraft; set: (patch: Partial<QuestDraft>) => void }) {
  const others = draft.otherGiverNpcIds ?? [];
  const choices = npcs.filter((n) => n.id !== draft.giverNpcId && !others.includes(n.id));
  if (!draft.giverNpcId && !others.length) return null;
  return (
    <div className="quest-other-givers" role="group" aria-label="Also given by">
      {others.map((id) => {
        const npc = npcs.find((n) => n.id === id);
        return (
          <span key={id} className="quest-chip">
            {npc?.name ?? "Unknown NPC"}
            <button type="button" aria-label={`Remove ${npc?.name ?? "this NPC"} as a quest giver`} onClick={() => set({ otherGiverNpcIds: others.filter((x) => x !== id) })}>
              <X size={12} aria-hidden />
            </button>
          </span>
        );
      })}
      {others.length < MAX_QUEST_OTHER_GIVERS && choices.length > 0 && (
        <Select aria-label="Also given by" value="" onChange={(e) => e.target.value && set({ otherGiverNpcIds: [...others, e.target.value] })}>
          <option value="">Also given by…</option>
          {choices.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
              {n.visible ? "" : " (hidden from players)"}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}

function QuestEditor({ t, quest, onSaved, onCancel, onDeleted, giverNpcId, onOpenQuest, keepKey }: { t: Table; quest?: Quest; onSaved: (id: string) => void; onCancel?: () => void; onDeleted?: () => void; giverNpcId?: string; onOpenQuest?: (id: string) => void; /** The Quests screen: keep unsaved edits under this key while the editor is away. */ keepKey?: string }) {
  const seat = useSeat();
  const keepId = quest?.id ?? NEW_QUEST_DRAFT;
  // What this form shows with nothing typed: the saved quest, or an empty new one.
  const [blank] = useState<QuestDraft>(() => (quest ? questDraft(quest) : { ...emptyDraft(), ...(giverNpcId ? { giverNpcId } : {}) }));
  // Edits kept from before this editor was last removed (another view, another quest, a reload).
  const [restored, setRestored] = useState(() => (keepKey ? keptQuestDrafts(keepKey)[keepId] : undefined));
  const [draft, setDraft] = useState<QuestDraft>(() => restored?.draft ?? blank);
  const [sheet, setSheet] = useState<"" | "reveal" | "close" | "receipt" | "entry" | "preview" | "delete">("");
  const { busy, run } = useQuestCommand();
  const saveKey = JSON.stringify({ draft, revision: quest?.revision ?? null });
  const { commandId: saveId, renew } = useCommandId(saveKey);
  const npcs = t.journal?.world?.npcs ?? [];
  const allQuests = questsOf(t);
  const leadsTo = quest ? questConnections(allQuests, quest.id).after : [];
  const market = readMarketLocations(t.journal?.market);
  const dirty = !quest || JSON.stringify(questDraft(quest)) !== JSON.stringify(draft);
  // Something here is typed and not saved. (A new quest is always "dirty" so it can be saved;
  // it is unsaved work only once something was typed.)
  const draftJson = JSON.stringify(draft);
  const unsaved = quest ? dirty : draftJson !== JSON.stringify(blank);
  // What was last saved from this form, or given up: never kept again, even if the editor is
  // removed before the saved quest arrives.
  const settled = useRef<string | null>(null);
  const keepNow = useRef(() => undefined as void);
  keepNow.current = () => {
    if (!keepKey) return;
    if (unsaved && settled.current !== draftJson) keepQuestDraft(keepKey, keepId, { draft, revision: quest?.revision ?? null, at: Date.now() });
    else dropQuestDraft(keepKey, keepId);
  };
  useEffect(() => {
    // Shortly after each change, and at once when the editor is removed.
    const timer = setTimeout(() => keepNow.current(), 300);
    return () => clearTimeout(timer);
  }, [draftJson, unsaved]);
  useEffect(() => () => keepNow.current(), []);
  // A newer revision from another device: adopt it unless this form has unsaved edits.
  const lastRevision = useRef(quest?.revision);
  useEffect(() => {
    if (quest && quest.revision !== lastRevision.current) {
      lastRevision.current = quest.revision;
      if (!dirty) setDraft(questDraft(quest));
    }
  }, [quest?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<QuestDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setObjective = (id: string, patch: Partial<QuestDraft["objectives"][number]>) =>
    set({ objectives: draft.objectives.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const save = async () => {
    const ok = await run(
      { id: saveId, kind: "quest-save", questId: quest?.id ?? null, revision: quest?.revision ?? null, quest: draft },
      quest ? (revealed(quest) ? "Quest saved. Players who know it see the change." : "Draft saved.") : "Quest drafted. Only you can see it.",
    );
    if (ok) {
      // Saved: only now does this form's kept draft go.
      settled.current = draftJson;
      if (keepKey) dropQuestDraft(keepKey, keepId);
      setRestored(undefined);
      renew();
      onSaved(quest?.id ?? saveId);
    }
    return ok;
  };
  // The explicit way to give up unsaved edits; navigation never does it.
  const discard = async () => {
    if (unsaved && !(await requestConfirm({ title: quest ? "Discard unsaved quest changes?" : "Discard this unsaved quest?", tone: "discard" }))) return false;
    settled.current = draftJson;
    if (keepKey) dropQuestDraft(keepKey, keepId);
    setRestored(undefined);
    setDraft(quest ? questDraft(quest) : blank);
    return true;
  };
  const state = (id: string) => quest?.objectives.find((o) => o.id === id);
  const locationOptions = market.locations.map((l) => ({ id: l.id, label: placeName(t, l.id) }));
  // Existing map pins (markers and record placements) a quest or objective can be tied to.
  const pinOptions = (t.journal?.world?.maps ?? []).flatMap((m) =>
    linkableMapPins(t, m).map((p) => ({ ...p, label: `${m.name} · ${p.label}` })),
  );
  return (
    <article className="quest-editor" aria-label={quest ? `Edit ${quest.title}` : "New quest"}>
      <header className="quest-editor-header">
        <h2 className="quest-title">{quest ? quest.title : "New quest"}</h2>
        {quest && (
          <div className="quest-chips">
            {quest.main && <Chip tone="main">Main</Chip>}
            {keepKey && unsaved && <Chip tone="new">Unsaved</Chip>}
            <Chip>{audienceLabel(t, quest, seat)}</Chip>
            <Chip>{quest.archived ? "Archived" : quest.status === "active" ? (revealed(quest) ? "In play" : "Draft") : stateWord(quest.status === "completed" ? "done" : "failed")}</Chip>
          </div>
        )}
        {quest && (
          <div className="quest-actions">
            <Button variant="secondary" onClick={() => setSheet("preview")}>View as player</Button>
            <Button variant="secondary" onClick={() => setSheet("reveal")}>{revealed(quest) ? "Who knows…" : "Reveal…"}</Button>
            <Button variant="secondary" onClick={() => setSheet("close")}>{quest.status === "active" ? "Close quest…" : "Reopen…"}</Button>
          </div>
        )}
      </header>
      {restored && unsaved && (
        <p className="quest-muted" role="status" data-testid="quest-restored">
          Your unsaved changes were restored.
          {quest && restored.revision !== quest.revision ? " This quest changed after these edits were made. Saving replaces the newer version." : ""}
        </p>
      )}
      <div className="quest-editor-grid">
        <div>
          <Field label="Quest name">
            <TextInput value={draft.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Switch checked={!!draft.main} onChange={(main) => set({ main: main || undefined })} label="Main quest" hint="Listed first for everyone who can see it." />
          <div className="quest-type-arc">
            <Field label="Type" hint="Your own label: Side quest, Heroic Feat, Raid… Players who know the quest see it.">
              <TextInput value={draft.category ?? ""} maxLength={40} list="quest-categories" onChange={(e) => set({ category: e.target.value })} />
            </Field>
            <Field label="Arc or chapter" hint="The connections view lays arcs out in order. Players who know the quest see it.">
              <TextInput value={draft.arc ?? ""} maxLength={60} list="quest-arcs" onChange={(e) => set({ arc: e.target.value })} />
            </Field>
            <datalist id="quest-categories">
              {[...new Set(allQuests.flatMap((q) => (q.category ? [q.category] : [])))].map((c) => <option key={c} value={c} />)}
            </datalist>
            <datalist id="quest-arcs">
              {[...new Set(allQuests.flatMap((q) => (q.arc ? [q.arc] : [])))].map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <Field label="Given by">
            <Select
              value={draft.giverNpcId ?? ""}
              onChange={(e) =>
                set({
                  giverNpcId: e.target.value || undefined,
                  otherGiverNpcIds: (draft.otherGiverNpcIds ?? []).filter((id) => id !== e.target.value),
                })
              }
            >
              <option value="">Nobody in particular</option>
              {npcs.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                  {n.visible ? "" : " (hidden from players)"}
                </option>
              ))}
            </Select>
          </Field>
          <OtherGivers npcs={npcs} draft={draft} set={set} />
          <Field label="Where" hint="Players see this place only if they can see the quest.">
            <Select
              value={draft.locationIds[0] ?? ""}
              onChange={(e) => set({ locationIds: e.target.value ? [e.target.value, ...draft.locationIds.slice(1).filter((id) => id !== e.target.value)] : draft.locationIds.slice(1) })}
            >
              <option value="">No place</option>
              {locationOptions.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </Select>
          </Field>
          {pinOptions.length > 0 && (
            <Field label="Map pin" hint="Its quest marker shows beside that pin. Add more pins and radius areas from the map's Quests tool.">
              <Select
                value={draft.markers[0] ? `${draft.markers[0].mapId}|${draft.markers[0].markerId}` : ""}
                onChange={(e) => {
                  const [mapId, markerId] = e.target.value.split("|");
                  const rest = draft.markers.slice(1).filter((m) => !(m.mapId === mapId && m.markerId === markerId));
                  set({ markers: mapId && markerId ? [{ mapId, markerId }, ...rest] : rest });
                }}
              >
                <option value="">No map pin</option>
                {pinOptions.map((p) => (
                  <option key={`${p.mapId}|${p.markerId}`} value={`${p.mapId}|${p.markerId}`}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="What the players read">
            <TextArea value={draft.summary} maxLength={2000} onChange={(e) => set({ summary: e.target.value })} />
          </Field>
          <section aria-label="Objectives">
            <h3 className="quest-heading">
              Objectives
              <button
                type="button"
                className="quest-link"
                disabled={draft.objectives.length >= MAX_QUEST_OBJECTIVES}
                onClick={() => set({ objectives: [...draft.objectives, { id: crypto.randomUUID(), text: "" }] })}
              >
                <Plus size={14} aria-hidden="true" /> Add objective
              </button>
            </h3>
            <ul className="quest-objectives editing">
              {draft.objectives.map((o, index) => {
                const stored = state(o.id);
                const known = !!quest && revealed(quest) && !!stored && !stored.hidden;
                return (
                  <li key={o.id} className={stored?.state ?? "open"}>
                    <ObjectiveMark state={stored?.state ?? "open"} hidden={o.hidden} />
                    <div className="quest-objective-edit">
                      <TextInput aria-label={`Objective ${index + 1}`} value={o.text} maxLength={QUEST_TEXT.objective} onChange={(e) => setObjective(o.id, { text: e.target.value })} />
                      <div className="quest-objective-options">
                        <label>
                          <input type="checkbox" checked={!!o.hidden} onChange={(e) => setObjective(o.id, { hidden: e.target.checked || undefined })} /> Hidden from players
                        </label>
                        <label>
                          <input type="checkbox" checked={!!o.optional} onChange={(e) => setObjective(o.id, { optional: e.target.checked || undefined })} /> Optional
                        </label>
                        <select aria-label={`Place for objective ${index + 1}`} value={o.locationId ?? ""} onChange={(e) => setObjective(o.id, { locationId: e.target.value || undefined })}>
                          <option value="">No place</option>
                          {locationOptions.map((l) => (
                            <option key={l.id} value={l.id}>{l.label}</option>
                          ))}
                        </select>
                        {pinOptions.length > 0 && (
                          <select
                            aria-label={`Map pin for objective ${index + 1}`}
                            value={o.marker ? `${o.marker.mapId}|${o.marker.markerId}` : ""}
                            onChange={(e) => {
                              const [mapId, markerId] = e.target.value.split("|");
                              setObjective(o.id, { marker: mapId && markerId ? { mapId, markerId } : undefined });
                            }}
                          >
                            <option value="">No map pin</option>
                            {pinOptions.map((p) => (
                              <option key={`${p.mapId}|${p.markerId}`} value={`${p.mapId}|${p.markerId}`}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        )}
                        {!known && (
                          <button type="button" className="quest-link" onClick={() => set({ objectives: draft.objectives.filter((x) => x.id !== o.id), areas: draft.areas.filter((a) => a.objectiveId !== o.id) })}>
                            Remove
                          </button>
                        )}
                      </div>
                      {o.hidden && <Chip tone="hidden" icon={<EyeOff size={12} aria-hidden="true" />}>Hidden from players</Chip>}
                      {stored && quest && !dirty && <ObjectiveActions quest={quest} id={o.id} />}
                      {stored && stored.state !== "open" && (
                        <small className="quest-muted">{stateWord(stored.state)}{stored.sessionId ? ` · ${stampLabel(t, { sessionId: stored.sessionId })}` : ""}</small>
                      )}
                    </div>
                  </li>
                );
              })}
              {!draft.objectives.length && <li className="quest-empty">No objectives yet.</li>}
            </ul>
            {quest && dirty && draft.objectives.some((o) => state(o.id)) && <p className="quest-muted">Save your edits to mark objectives done or failed.</p>}
          </section>
        </div>
        <div>
          <ConnectionsEditor quests={allQuests} selfId={quest?.id} value={draft.after ?? []} onChange={(after) => set({ after })} />
          {leadsTo.length > 0 && (
            <p className="quest-leads-to">
              Leads to:{" "}
              {leadsTo.map((l, i) => (
                <span key={l.quest.id}>
                  {i > 0 && ", "}
                  <button type="button" className="quest-link" onClick={() => onOpenQuest?.(l.quest.id)}>
                    {l.quest.title}
                  </button>
                </span>
              ))}
            </p>
          )}
          <section className="quest-box" aria-label="Reward">
            <Field label="Promised reward (players read this)">
              <TextArea value={draft.rewardText ?? ""} maxLength={QUEST_TEXT.reward} rows={2} onChange={(e) => set({ rewardText: e.target.value || undefined })} />
            </Field>
            <p className="quest-muted">
              Writing a reward moves no money. Pay it with Encounters → Loot & rewards or{" "}
              <AppLink href="/party?action=add">Add loot</AppLink>, then link the receipt here.
            </p>
            {quest && (
              <>
                {quest.rewardLinks.map((l) => (
                  <span key={`${l.kind}:${l.id}`} className="quest-linked">
                    <Chip tone="done">Linked: {l.label ?? l.id}</Chip>
                    <RemoveLink quest={quest} link={l} />
                  </span>
                ))}
                <Button variant="secondary" onClick={() => setSheet("receipt")}>Link a receipt</Button>
              </>
            )}
          </section>
          {quest && <QuestRenownOffer quest={quest} />}
          {quest && <QuestRenownEditor quest={quest} />}
          <section className="quest-box dm-notes">
            <p className="quest-lock">
              <Lock size={14} aria-hidden="true" /> DM notes · never sent to players
            </p>
            <TextArea aria-label="DM notes" value={draft.dmNotes ?? ""} maxLength={QUEST_TEXT.dmNotes} onChange={(e) => set({ dmNotes: e.target.value || undefined })} />
          </section>
          {quest && (
            <>
              <h3 className="quest-heading">
                <span>Chronicle</span>
                <button type="button" className="quest-link" onClick={() => setSheet("entry")}>
                  <Plus size={14} aria-hidden="true" /> Add entry
                </button>
              </h3>
              <Chronicle q={quest} t={t} dm heading={false} />
            </>
          )}
        </div>
      </div>
      <footer className="quest-editor-footer">
        {onCancel && (
          <Button
            variant="ghost"
            onClick={async () => {
              // On the Quests screen Cancel is the way to give up a new quest, so it asks first
              // when something was typed. Elsewhere it closes the form as before.
              if (!keepKey || (await discard())) onCancel();
            }}
          >
            Cancel
          </Button>
        )}
        {quest && keepKey && unsaved && (
          <Button variant="ghost" disabled={busy} onClick={() => void discard()}>
            Discard changes
          </Button>
        )}
        {quest && !revealed(quest) && quest.revealedAt === undefined && (
          <Button variant="ghost" onClick={() => setSheet("delete")}>Delete draft</Button>
        )}
        {quest && quest.revealedAt !== undefined && <ArchiveButton quest={quest} />}
        <Button variant="secondary" disabled={busy || !dirty || !draft.title.trim()} onClick={() => void save()}>
          {quest ? "Save" : "Save draft"}
        </Button>
        {quest && (
          <Button
            disabled={busy || !draft.title.trim()}
            onClick={async () => {
              if (dirty && !(await save())) return;
              setSheet("reveal");
            }}
          >
            <Bell size={16} aria-hidden="true" /> {revealed(quest) ? "Save & tell players…" : "Save & reveal…"}
          </Button>
        )}
      </footer>
      {quest && sheet === "reveal" && <RevealSheet t={t} quest={quest} close={() => setSheet("")} />}
      {quest && sheet === "close" && <CloseSheet quest={quest} close={() => setSheet("")} />}
      {quest && sheet === "receipt" && <ReceiptSheet t={t} quest={quest} close={() => setSheet("")} />}
      {quest && sheet === "entry" && <EntrySheet quest={quest} close={() => setSheet("")} />}
      {quest && sheet === "preview" && (
        <Modal open onOpenChange={(o) => !o && setSheet("")} title="What players see">
          <PlayerPreview quest={quest} />
        </Modal>
      )}
      {quest && sheet === "delete" && <DeleteDraft quest={quest} close={() => setSheet("")} onDeleted={onDeleted} />}
    </article>
  );
}

function ObjectiveActions({ quest, id }: { quest: Quest; id: string }) {
  const { busy, run } = useQuestCommand();
  const o = quest.objectives.find((x) => x.id === id)!;
  const act = (action: "open" | "done" | "failed" | "reveal" | "hide", ok: string) =>
    run({ id: `${quest.id}:${id}:${action}:${quest.revision}`, kind: "quest-objective", questId: quest.id, revision: quest.revision, objectiveId: id, action }, ok);
  return (
    <div className="quest-objective-actions">
      {o.state !== "done" && <button type="button" className="quest-link" disabled={busy} onClick={() => void act("done", "Objective done.")}>Mark done</button>}
      {o.state !== "failed" && <button type="button" className="quest-link" disabled={busy} onClick={() => void act("failed", "Objective failed.")}>Mark failed</button>}
      {o.state !== "open" && <button type="button" className="quest-link" disabled={busy} onClick={() => void act("open", "Objective reopened.")}>Reopen</button>}
      {o.hidden && revealed(quest) && <button type="button" className="quest-link" disabled={busy} onClick={() => void act("reveal", "Objective revealed to the players who know this quest.")}>Reveal</button>}
    </div>
  );
}
function RemoveLink({ quest, link }: { quest: Quest; link: Quest["rewardLinks"][number] }) {
  const { busy, run } = useQuestCommand();
  return (
    <button
      type="button"
      className="map-icon-button"
      aria-label={`Unlink ${link.label ?? "receipt"}`}
      disabled={busy}
      onClick={() => void run({ id: `${quest.id}:unlink:${link.id}:${quest.revision}`, kind: "quest-link-reward", questId: quest.id, revision: quest.revision, link: { kind: link.kind, id: link.id }, remove: true }, "Receipt unlinked. Nothing was paid or refunded.")}
    >
      <X size={14} />
    </button>
  );
}
function ArchiveButton({ quest }: { quest: Quest }) {
  const { busy, run } = useQuestCommand();
  return (
    <Button
      variant="ghost"
      disabled={busy}
      onClick={() => void run({ id: `${quest.id}:archive:${quest.revision}`, kind: "quest-archive", questId: quest.id, revision: quest.revision, archived: !quest.archived }, quest.archived ? "Quest restored." : "Quest archived. It is kept in your records.")}
    >
      {quest.archived ? "Restore from archive" : "Archive"}
    </Button>
  );
}
/** Drafts tab: select all shown, Delete selected, Delete all drafts. */
function DraftSelection({
  shown,
  drafts,
  picked,
  setPicked,
  onDelete,
}: {
  shown: Quest[];
  drafts: Quest[];
  picked: Set<string>;
  setPicked: (next: Set<string>) => void;
  onDelete: (drafts: Quest[]) => void;
}) {
  // Only drafts still in the list count (one may have been revealed or deleted elsewhere).
  const chosen = drafts.filter((q) => picked.has(q.id));
  const allShown = shown.length > 0 && shown.every((q) => picked.has(q.id));
  return (
    <div className="quest-draft-bar" role="group" aria-label="Select drafts">
      <label className="quest-draft-all">
        <input
          type="checkbox"
          checked={allShown}
          disabled={!shown.length}
          onChange={(e) => {
            const next = new Set(picked);
            for (const q of shown) {
              if (e.target.checked) next.add(q.id);
              else next.delete(q.id);
            }
            setPicked(next);
          }}
        />
        Select all{shown.length < drafts.length ? " shown" : ""}
      </label>
      <Button variant="secondary" disabled={!chosen.length} onClick={() => onDelete(chosen)}>
        <Trash2 size={16} aria-hidden="true" /> Delete selected{chosen.length ? ` (${chosen.length})` : ""}
      </Button>
      <Button variant="ghost" onClick={() => onDelete(drafts)}>
        Delete all drafts ({drafts.length})
      </Button>
    </div>
  );
}

/** Deletes one or more never-revealed drafts in one all-or-nothing command, after asking. */
function DeleteDrafts({ drafts, close, onDeleted }: { drafts: Quest[]; close: () => void; onDeleted: (ids: string[]) => void }) {
  const { busy, run } = useQuestCommand();
  // One command ID per confirm sheet, with the revisions as listed: a retry deletes nothing twice.
  const [id] = useState(() => `drafts-delete-${crypto.randomUUID()}`);
  const [snapshot] = useState(() => drafts.map((q) => ({ questId: q.id, revision: q.revision })));
  const one = drafts.length === 1;
  return (
    <Modal open onOpenChange={(o) => !o && close()} title={one ? "Delete this draft?" : `Delete ${drafts.length} drafts?`}>
      <p>
        {one ? `Nobody has seen “${drafts[0]!.title}”.` : "Nobody has seen these drafts."} Deleting removes {one ? "it" : "them"} for good, with {one ? "its" : "their"} DM notes and connections.
      </p>
      {!one && (
        <ul className="quest-delete-list">
          {drafts.slice(0, 8).map((q) => (
            <li key={q.id}>{q.title}</li>
          ))}
          {drafts.length > 8 && <li className="quest-muted">and {drafts.length - 8} more</li>}
        </ul>
      )}
      <div className="quest-sheet-footer">
        <Button variant="secondary" onClick={close}>Keep {one ? "it" : "them"}</Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            if (await run({ id, kind: "quest-delete-drafts", drafts: snapshot }, one ? "Draft deleted." : `${drafts.length} drafts deleted.`)) {
              onDeleted(snapshot.map((d) => d.questId));
              close();
            }
          }}
        >
          {one ? "Delete draft" : `Delete ${drafts.length} drafts`}
        </Button>
      </div>
    </Modal>
  );
}

function DeleteDraft({ quest, close, onDeleted }: { quest: Quest; close: () => void; onDeleted?: () => void }) {
  const { busy, run } = useQuestCommand();
  return (
    <Modal open onOpenChange={(o) => !o && close()} title="Delete this draft?">
      <p>Nobody has seen “{quest.title}”. Deleting it removes the draft for good.</p>
      <div className="quest-sheet-footer">
        <Button variant="secondary" onClick={close}>Keep it</Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            if (await run({ id: `${quest.id}:delete:${quest.revision}`, kind: "quest-delete", questId: quest.id, revision: quest.revision }, "Draft deleted.")) {
              close();
              onDeleted?.();
            }
          }}
        >
          Delete draft
        </Button>
      </div>
    </Modal>
  );
}

function RevealSheet({ t, quest, close }: { t: Table; quest: Quest; close: () => void }) {
  const characters = t.purses.filter((p) => questCharacter(t, p) && characterVisible(t, p));
  const [kind, setKind] = useState<QuestAudience["kind"]>(quest.audience.kind === "none" ? "party" : quest.audience.kind);
  const [picked, setPicked] = useState<string[]>(quest.audience.kind === "characters" ? quest.audience.purseIds : []);
  const firstReveal = !revealed(quest);
  const [message, setMessage] = useState(firstReveal);
  const { busy, run } = useQuestCommand();
  const audience: QuestAudience = kind === "characters" ? { kind, purseIds: picked } : { kind };
  const { commandId } = useCommandId(JSON.stringify({ audience, message, revision: quest.revision }));
  const groups = partySplit(t) ? [MAIN_GROUP, ...activeGroups(t).map((g) => g.id)] : [];
  const names = picked.map((id) => t.purses.find((p) => p.id === id)?.name ?? "").filter(Boolean);
  const hidden = quest.objectives.filter((o) => o.hidden).length;
  const giver = giverNames(t, quest);
  const label =
    kind === "none" ? "Keep as a draft" : kind === "party" ? "Reveal to the party" : `Reveal to ${picked.length} character${picked.length === 1 ? "" : "s"}`;
  return (
    <Modal open onOpenChange={(o) => !o && close()} title="Who knows about it?">
      <p className="quest-muted">Only the people you choose see this quest, its open objectives and shared chronicle entries.</p>
      <div className="quest-radios" role="radiogroup" aria-label="Who knows about it">
        {(
          [
            ["none", "Nobody yet", firstReveal ? "Keep it as a draft." : "Hide it again. What they read stays in their memory, not in the app."],
            ["party", "The whole party", "Every party character, and anyone who joins later."],
            ["characters", "Chosen characters", groups.length ? "Pick a group to tick its members." : "Pick who knows."],
          ] as const
        ).map(([value, title, hint]) => (
          <label key={value} className={cn("quest-radio", kind === value && "selected")}>
            <input type="radio" name="quest-audience" checked={kind === value} onChange={() => setKind(value)} />
            <span>
              <strong>{title}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </div>
      {kind === "characters" && (
        <div className="quest-pick">
          {groups.length > 0 && (
            <div className="quest-chips" role="group" aria-label="Groups">
              {groups.map((ref) => {
                const info = groupInfo(t, ref);
                const members = groupMembers(t as CloudTable, ref).filter((p) => characters.some((c) => c.id === p.id)).map((p) => p.id);
                return (
                  <button key={ref} type="button" className="quest-chip" onClick={() => setPicked([...new Set([...picked, ...members])])}>
                    {info.letter} · {info.name}
                  </button>
                );
              })}
            </div>
          )}
          <div className="quest-checks">
            {characters.map((p) => (
              <label key={p.id}>
                <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
                {p.name}
              </label>
            ))}
          </div>
        </div>
      )}
      {kind !== "none" && (
        <div className="quest-preview">
          <p className="eyebrow">{kind === "party" ? "The party will see" : names.length ? `${names.join(" and ")} will see` : "Choose who will see it"}</p>
          <strong>{quest.title}</strong>
          <p className="quest-muted">
            {quest.objectives.filter((o) => !o.hidden).length} objectives · reward: {quest.rewardText ? quest.rewardText : "none promised"}
            {giver ? ` · given by ${giver}` : ""}. Your DM notes{hidden ? ` and ${hidden} hidden objective${hidden === 1 ? "" : "s"}` : ""} stay with you.
          </p>
        </div>
      )}
      {kind !== "none" && (
        <label className="quest-message">
          <input type="checkbox" checked={message} onChange={(e) => setMessage(e.target.checked)} />
          Also send {kind === "party" ? "each of them" : "them"} a private message: “New quest: {quest.title}”
        </label>
      )}
      <div className="quest-sheet-footer">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button
          disabled={busy || (kind === "characters" && !picked.length) || (kind === "none" && !revealed(quest))}
          onClick={async () => {
            if (
              await run(
                { id: commandId, kind: "quest-reveal", questId: quest.id, revision: quest.revision, audience, ...(kind !== "none" && message ? { message: true, text: `New quest: ${quest.title}`.slice(0, 1000) } : {}) },
                kind === "none" ? "Hidden from players again." : "Revealed. They see it in their quest log.",
              )
            )
              close();
          }}
        >
          {label}
        </Button>
      </div>
    </Modal>
  );
}

function CloseSheet({ quest, close }: { quest: Quest; close: () => void }) {
  const reopening = quest.status !== "active";
  const [status, setStatus] = useState<"completed" | "failed">("completed");
  const [text, setText] = useState("");
  const [message, setMessage] = useState(false);
  const { busy, run } = useQuestCommand();
  const target = reopening ? "active" : status;
  const { commandId } = useCommandId(JSON.stringify({ target, text, message, revision: quest.revision }));
  return (
    <Modal open onOpenChange={(o) => !o && close()} title={reopening ? "Reopen this quest?" : "Close this quest"}>
      {!reopening && (
        <div className="quest-radios" role="radiogroup" aria-label="Outcome">
          {(["completed", "failed"] as const).map((s) => (
            <label key={s} className={cn("quest-radio", status === s && "selected")}>
              <input type="radio" name="quest-close" checked={status === s} onChange={() => setStatus(s)} />
              <span>
                <strong>{s === "completed" ? "Completed" : "Failed"}</strong>
                <small>{s === "completed" ? "Moves to Done for everyone who knows it." : "Moves to Failed. Players still see what happened."}</small>
              </span>
            </label>
          ))}
        </div>
      )}
      <Field label={reopening ? "Why it reopens (shared with players)" : "Closing entry (shared with players)"}>
        <TextArea value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      </Field>
      {revealed(quest) && (
        <label className="quest-message">
          <input type="checkbox" checked={message} onChange={(e) => setMessage(e.target.checked)} /> Also message the players who know it
        </label>
      )}
      {!reopening && (
        <p className="quest-muted">
          Closing pays nothing. Pay the reward with <AppLink href="/party?action=add">Add loot</AppLink> or an encounter award, then link the receipt.
        </p>
      )}
      {!reopening && status === "completed" && quest.renownRewards?.length && quest.renownAppliedAt === undefined ? (
        <p className="quest-muted" data-testid="quest-close-renown">
          Completing applies this quest's {quest.renownRewards.length === 1 ? "renown reward" : `${quest.renownRewards.length} renown rewards`} now, with the Favor the gains earn.
        </p>
      ) : null}
      <div className="quest-sheet-footer">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button
          disabled={busy}
          onClick={async () => {
            if (await run({ id: commandId, kind: "quest-close", questId: quest.id, revision: quest.revision, status: target, ...(text.trim() ? { text: text.trim() } : {}), ...(message ? { message: true } : {}) }, reopening ? "Quest reopened." : status === "completed" ? "Quest completed. Award the reward separately, then link its receipt to the quest." : "Quest marked failed."))
              close();
          }}
        >
          {reopening ? "Reopen quest" : status === "completed" ? "Mark completed" : "Mark failed"}
        </Button>
      </div>
    </Modal>
  );
}

function EntrySheet({ quest, close }: { quest: Quest; close: () => void }) {
  const [text, setText] = useState("");
  const [shared, setShared] = useState(revealed(quest));
  const [message, setMessage] = useState(false);
  const { busy, run } = useQuestCommand();
  const { commandId } = useCommandId(JSON.stringify({ text, shared, message, revision: quest.revision }));
  return (
    <Modal open onOpenChange={(o) => !o && close()} title="Add a chronicle entry">
      <Field label="Entry">
        <TextArea value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Switch checked={shared} onChange={setShared} label="Shared with players" hint={shared ? "Players who know the quest read it." : "A DM-only line; never sent to players."} />
      {shared && revealed(quest) && (
        <label className="quest-message">
          <input type="checkbox" checked={message} onChange={(e) => setMessage(e.target.checked)} /> Also message them
        </label>
      )}
      <p className="quest-muted">Stamped with the current session and campaign day.</p>
      <div className="quest-sheet-footer">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button
          disabled={busy || !text.trim()}
          onClick={async () => {
            if (await run({ id: commandId, kind: "quest-log", questId: quest.id, revision: quest.revision, text: text.trim(), shared, ...(message ? { message: true } : {}) }, shared ? "Entry added." : "DM note added."))
              close();
          }}
        >
          Add entry
        </Button>
      </div>
    </Modal>
  );
}

/** Receipts that already exist: encounter awards, ledger lines and treasure-pool resolutions. */
function ReceiptSheet({ t, quest, close }: { t: Table; quest: Quest; close: () => void }) {
  const { busy, run } = useQuestCommand();
  const linked = new Set(quest.rewardLinks.map((l) => `${l.kind}:${l.id}`));
  const awards = new Map<string, { id: string; label: string; at: number }>();
  for (const l of t.ledger ?? [])
    if (l.award?.receiptId && !awards.has(l.award.receiptId))
      awards.set(l.award.receiptId, { id: l.award.receiptId, label: l.summary.replace(/:.*$/, ""), at: l.at });
  const options = [
    ...[...awards.values()].map((a) => ({ kind: "encounter-award" as const, id: a.id, label: `Encounter award · ${a.label}`, at: a.at })),
    ...(t.journal?.events ?? []).filter((e) => e.lootResolution).map((e) => ({ kind: "loot-resolution" as const, id: e.lootResolution!.id, label: `Treasure pool · ${e.summary}`, at: e.at })),
    ...(t.ledger ?? []).filter((l) => !l.award).map((l) => ({ kind: "ledger" as const, id: l.id, label: `${t.purses.find((p) => p.id === l.purseId)?.name ?? "Account"} · ${l.summary} · ${formatCopper(l.copper)}`, at: l.at })),
  ]
    .filter((o) => !linked.has(`${o.kind}:${o.id}`))
    .sort((a, b) => b.at - a.at)
    .slice(0, 60);
  return (
    <Modal open onOpenChange={(o) => !o && close()} title="Link a receipt">
      <p className="quest-muted">Linking shows players what was paid. It never pays, moves or refunds anything.</p>
      {options.length ? (
        <ul className="quest-receipts">
          {options.map((o) => (
            <li key={`${o.kind}:${o.id}`}>
              <span>{o.label}</span>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  if (await run({ id: `${quest.id}:link:${o.kind}:${o.id}`, kind: "quest-link-reward", questId: quest.id, revision: quest.revision, link: { kind: o.kind, id: o.id } }, "Receipt linked."))
                    close();
                }}
              >
                Link
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No receipts this session yet. Pay the reward first, then link it here.</p>
      )}
    </Modal>
  );
}

/**
 * "View as player": the real player projection for one character (quest-preview.ts), so the DM
 * sees exactly what that device receives. A draft is shown as if revealed to the party.
 */
function PlayerPreview({ quest }: { quest: Quest }) {
  const economy = useEconomy();
  const full = useMemo(
    () =>
      ({
        ...emptyCloudTable(),
        purses: economy.purses,
        holdings: economy.holdings,
        shops: economy.shops,
        ledger: economy.ledger,
        journal: economy.journal,
      }) as CloudTable,
    [economy.purses, economy.holdings, economy.shops, economy.ledger, economy.journal],
  );
  const viewers = questAudienceCharacters(full, quest);
  const [viewer, setViewer] = useState(viewers[0]?.id ?? "");
  const current = viewers.some((p) => p.id === viewer) ? viewer : (viewers[0]?.id ?? "");
  const preview = useMemo(() => (current ? previewQuestAs(full, quest.id, current) : null), [full, quest.id, current]);
  if (!viewers.length) return <p className="quest-muted">No player character can see this quest yet.</p>;
  const q = preview?.quest;
  const t = preview?.table;
  return (
    <div className="quest-detail preview">
      {!revealed(quest) && <p className="quest-muted">Nobody can see this draft yet. Shown as if you revealed it to the party.</p>}
      {viewers.length > 1 && (
        <Field label="See it as">
          <Select value={current} onChange={(e) => setViewer(e.target.value)}>
            {viewers.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </Field>
      )}
      {!q || !t ? (
        <p className="quest-muted">This character cannot see the quest.</p>
      ) : (
        <>
          <h2 className="quest-title">{q.title}</h2>
          {giverNames(t, q) && <p><strong>{giverNames(t, q)}</strong></p>}
          {q.summary && <p className="quest-summary">{q.summary}</p>}
          <ul className="quest-objectives">
            {q.objectives.map((o) => (
              <li key={o.id} className={o.state}>
                <ObjectiveMark state={o.state} />
                <span>
                  <span className="quest-objective-text">{o.text}</span>
                  {o.locationId && <small>{placeName(t, o.locationId)}</small>}
                </span>
              </li>
            ))}
          </ul>
          <QuestGiverFaction quest={q} />
          {q.rewardText && <p>Reward: {q.rewardText}</p>}
          {q.rewardLinks.map((l) => (
            <Chip key={`${l.kind}:${l.id}`} tone="done">Linked: {l.label ?? "Receipt"}</Chip>
          ))}
          <PlayerQuestRenown quest={q} purseIds={[current]} />
          <Chronicle q={q} t={t} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Entry points elsewhere
// ---------------------------------------------------------------------------------------------

/** Desk → Current session: quests in play (owner decision D8). */
export function DeskQuestsGlance() {
  const t = useQuestTable();
  const seat = useSeat();
  if (!t.ready) return null;
  const tabs = questsByTab(t);
  return (
    <div className="quest-glance">
      <h3>
        Quests in play <small>{tabs.play.length}{tabs.drafts.length ? ` · ${tabs.drafts.length} draft${tabs.drafts.length === 1 ? "" : "s"}` : ""}</small>
      </h3>
      {tabs.play.slice(0, 3).map((q) => (
        <AppLink key={q.id} href={questHref(q.id)} className="quest-glance-row">
          <span>
            <strong>{q.title}</strong>
            <small>{[nextObjective(q)?.text, audienceLabel(t, q, seat)].filter(Boolean).join(" · ")}</small>
          </span>
          {q.main && <Chip tone="main">Main</Chip>}
        </AppLink>
      ))}
      {!tabs.play.length && <p>No quests in play.</p>}
      <AppLink className="information-action" href={questHref()}>
        Open Quests →
      </AppLink>
    </div>
  );
}

/** Player Home: the followed quest and a text link with the updated count (decision D9). */
export function PlayerQuestHome() {
  const t = useQuestTable();
  const go = useGo();
  const { state } = useQuestState();
  if (!t.ready) return null;
  const quests = questsOf(t).filter((q) => !q.archived);
  const followed = quests.find((q) => q.id === state.follow && q.status === "active");
  const updated = quests.filter((q) => questUpdated(state, q)).length;
  return (
    <>
      {followed && <FollowingCard q={followed} t={t} open={() => go(questHref(followed.id))} />}
      <AppLink className="settings-link" href={questHref()}>
        Quest log{quests.length ? ` · ${updated ? `${updated} updated` : `${quests.filter((q) => q.status === "active").length} active`}` : ""} →
      </AppLink>
    </>
  );
}

/** NPC card: "Quests from <NPC>"; the DM also sees drafts and "New quest from <NPC>". */
export function NpcQuestStrip({ npcId, name }: { npcId: string; name: string }) {
  const t = useQuestTable();
  const seat = useSeat();
  const dm = seat.role === "dm";
  const [creating, setCreating] = useState(false);
  if (!t.ready) return null;
  const quests = npcQuests(t, npcId, seat);
  if (!quests.length && !dm) return null;
  return (
    <section className="quest-npc-strip" aria-label={`Quests from ${name}`}>
      <h3>Quests from {name}</h3>
      {quests.map((q) => (
        <AppLink key={q.id} href={questHref(q.id)} className="quest-glance-row">
          <span>
            <strong>{q.title}</strong>
            <small>{revealed(q) ? (nextObjective(q)?.text ?? stateWord(q.status === "completed" ? "done" : q.status === "failed" ? "failed" : "open")) : "Draft · only you"}</small>
          </span>
        </AppLink>
      ))}
      {dm &&
        (creating ? (
          <QuestEditor t={t} giverNpcId={npcId} onSaved={() => setCreating(false)} onCancel={() => setCreating(false)} />
        ) : (
          <button type="button" className="quest-link" onClick={() => setCreating(true)}>
            <Plus size={14} aria-hidden="true" /> New quest from {name}
          </button>
        ))}
    </section>
  );
}

