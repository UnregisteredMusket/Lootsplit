// A player's Encounter screen (owner, 2026-12-18): the running encounter's turn order, round and
// turn, with or without a battle map. Players see names; their own HP; an enemy's rough state or
// HP numbers only if the DM shows them; and an enemy's name shakes once when it takes damage.
// When the DM asks for initiative, each player enters their own total here (or rolls it in
// Virtual Mode). Everything shown is the seat's own copy from the server (encounter-view.ts).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getCloudTable, getServerCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { usePrefs } from "@/lib/quire/prefs";
import { readEncounterView, type EncounterViewEntry } from "@/lib/quire/encounter-view";
import { modifier } from "@/lib/characters/model.mjs";
import { HpBar } from "@/components/control-panel/readouts";
import { AppLink } from "@/components/app-link";
import { FantasyIcon } from "@/components/fantasy-icon";
import { AbilityRow, ActionPoints, SlotPips } from "@/components/encounters/turn-screen";
import { SIDE_LABEL, SIDE_MARK, sideOf } from "@/lib/encounters/tracker";
import { ENCOUNTER_VIRTUAL_MODE } from "@/lib/encounters/turn";
import "./encounters/encounter-improvements.css";

/** The entries a seat answers an initiative call for: its own characters without a total yet. */
export function awaitedInitiative(
  view: ReturnType<typeof readEncounterView>,
  purseIds: readonly string[],
): EncounterViewEntry[] {
  if (!view?.call) return [];
  const rolls = view.call.rolls;
  return view.entries.filter((e) => e.purseId && purseIds.includes(e.purseId) && rolls[e.purseId] === undefined);
}

export function PlayerEncounter() {
  const { journal, purses, commandOutcome } = useEconomy();
  const seat = useSeat();
  const { prefs } = usePrefs();
  // Initiative is sent only in a live room (it is never staged as a turn-based draft).
  const cloud = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const view = readEncounterView((journal as { encounterView?: unknown }).encounterView);
  const [totals, setTotals] = useState<Record<string, string>>({}),
    [error, setError] = useState(""),
    [sending, setSending] = useState("");
  // An enemy's name shakes once for each new hit; the first sight of an encounter shakes nothing.
  const seen = useRef<Map<string, number> | null>(null);
  const [shaking, setShaking] = useState<string[]>([]);
  const hits = view ? view.entries.map((e) => `${e.id}:${e.hitAt ?? 0}`).join("|") : "";
  useEffect(() => {
    if (!view) {
      seen.current = null;
      return;
    }
    const now = new Map(view.entries.map((e) => [e.id, e.hitAt ?? 0]));
    const before = seen.current;
    seen.current = now;
    if (!before) return;
    const fresh = [...now].filter(([id, at]) => at > (before.get(id) ?? 0)).map(([id]) => id);
    if (!fresh.length) return;
    setShaking(fresh);
    const timer = setTimeout(() => setShaking([]), 700);
    return () => clearTimeout(timer);
  }, [hits]); // eslint-disable-line react-hooks/exhaustive-deps

  if (seat.role === "dm")
    return (
      <section className="player-encounter" aria-label="Encounter">
        <h1>Encounter</h1>
        <p>
          This is the players' screen. You run the encounter from the Battle tracker.{" "}
          {view ? "An encounter is being shown to players now." : "No encounter is being shown to players."}
        </p>
        <AppLink className="settings-link" href="/encounters">
          Open Encounters →
        </AppLink>
      </section>
    );
  if (!view)
    return (
      <section className="player-encounter" aria-label="Encounter">
        <h1>Encounter</h1>
        <p>No encounter is running. When your DM starts one, the turn order appears here.</p>
      </section>
    );
  const order = view.entries;
  const activeAt = order.findIndex((e) => e.id === view.activeId);
  const upNext = activeAt >= 0 && order.length > 1 ? order[(activeAt + 1) % order.length] : null;
  const mine = (e: EncounterViewEntry) => !!e.purseId && seat.purseIds.includes(e.purseId);
  const awaited = awaitedInitiative(view, seat.purseIds);
  const submit = async (purseId: string, initiative: number) => {
    setSending(purseId);
    setError("");
    try {
      await commandOutcome({ id: crypto.randomUUID(), kind: "encounter-initiative", purseId, initiative });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That initiative could not be sent.");
    } finally {
      setSending("");
    }
  };
  return (
    <section className="player-encounter" aria-label="Encounter">
      <div className="player-encounter-head">
        <h1>Encounter</h1>
        <span className="player-encounter-round">Round {view.round}</span>
      </div>
      {activeAt >= 0 && mine(order[activeAt]) && <p className="player-encounter-turn">It is your turn.</p>}
      {upNext && mine(upNext) && !mine(order[activeAt]) && <p className="player-encounter-turn">You're next.</p>}
      {awaited.length > 0 && cloud.live && (
        <div className="player-encounter-call" role="group" aria-label="Initiative">
          <strong>Your DM asks for initiative.</strong>
          {awaited.map((e) => {
            const sheet = purses.find((p) => p.id === e.purseId)?.sheet;
            const bonus = sheet ? modifier(sheet.scores?.dex ?? 10) + (sheet.initiative ?? 0) : 0;
            const text = totals[e.purseId!] ?? "";
            const total = Number(text);
            return (
              <div key={e.id} className="player-encounter-call-row">
                <label>
                  Initiative for {e.name}
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder="Your total"
                    value={text}
                    onChange={(ev) => setTotals((all) => ({ ...all, [e.purseId!]: ev.target.value }))}
                  />
                </label>
                {ENCOUNTER_VIRTUAL_MODE && prefs.rollMode === "virtual" && (
                  <button
                    type="button"
                    disabled={sending === e.purseId}
                    onClick={() => void submit(e.purseId!, 1 + Math.floor(Math.random() * 20) + bonus)}
                  >
                    Roll 1d20{bonus ? (bonus > 0 ? `+${bonus}` : bonus) : ""}
                  </button>
                )}
                <button
                  type="button"
                  disabled={sending === e.purseId || text === "" || !Number.isInteger(total) || Math.abs(total) > 1000}
                  onClick={() => void submit(e.purseId!, total)}
                >
                  Send initiative
                </button>
              </div>
            );
          })}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {/* Your own turn, to look at only (owner, 2026-12-18): the DM runs it. The count comes
          from the server only while the turn is yours; the scores and AC are your own sheet's. */}
      {view.turn && activeAt >= 0 && mine(order[activeAt]) && (() => {
        const me = order[activeAt];
        const sheet = purses.find((p) => p.id === me.purseId)?.sheet;
        const foes = order.filter((e) => sideOf(e) !== sideOf(me));
        return (
          <div className="turn-screen is-readonly">
            <section className="turn-targets" aria-label="Enemies">
              <div className="turn-tiles">
                {foes.map((e) => (
                  <div
                    key={e.id}
                    className={`turn-tile side-${sideOf(e)}${e.shown === "Defeated" || (e.shown === "hp" && e.hp === 0) ? " is-defeated" : ""}`}
                  >
                    <strong className={shaking.includes(e.id) ? "is-hit" : undefined}>{e.name}</strong>
                    {e.shown === "hp" && <HpBar hp={e.hp} max={e.maxHp} />}
                    {e.shown && <small>{e.shown === "hp" ? `${e.hp} / ${e.maxHp}` : e.shown}</small>}
                  </div>
                ))}
              </div>
            </section>
            <section className="turn-display side-ally" aria-label="Current turn">
              <div className="turn-head">
                <span className="combat-portrait turn-portrait">
                  <FantasyIcon entry={{ name: me.name, kind: "creatures" }} size={56} />
                </span>
                <div className="turn-name">
                  <h4>{me.name}</h4>
                  {me.shown === "hp" && <HpBar hp={me.hp} max={me.maxHp} />}
                  {me.shown === "hp" && (
                    <small>
                      {me.hp} / {me.maxHp} HP
                    </small>
                  )}
                </div>
                <dl className="turn-facts">
                  <div>
                    <dt>AC</dt>
                    <dd>{sheet?.ac ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Initiative</dt>
                    <dd>{me.initiative ?? "—"}</dd>
                  </div>
                </dl>
              </div>
              <AbilityRow scores={sheet?.scores ?? null} />
              <ActionPoints rules={view.turn.rules} spent={view.turn.spent} />
              {(sheet?.slots ?? []).some((s) => s.max > 0) && (
                <div className="turn-slots" role="group" aria-label="Spell slots">
                  <h5>Spell slots</h5>
                  {[...(sheet?.slots ?? [])]
                    .filter((s) => s.max > 0)
                    .sort((a, b) => a.level - b.level)
                    .map((s) => (
                      <div key={s.level} className="turn-slot">
                        <span>
                          Level {s.level} <SlotPips slot={s} />
                        </span>
                      </div>
                    ))}
                </div>
              )}
              <p className="turn-count">Your DM runs your turn here; this is to look at.</p>
            </section>
          </div>
        );
      })()}
      <ol className="player-encounter-order" aria-label="Turn order">
        {order.map((e) => {
          const own = mine(e);
          const active = e.id === view.activeId;
          const defeated = e.shown === "Defeated" || (e.shown === "hp" && e.hp === 0);
          return (
            <li
              key={e.id}
              className={`player-encounter-row side-${sideOf(e)}${active ? " is-active" : ""}${own ? " is-own" : ""}${defeated ? " is-defeated" : ""}`}
              aria-current={active ? "true" : undefined}
            >
              <span className="combat-side" role="img" aria-label={SIDE_LABEL[sideOf(e)]}>
                {SIDE_MARK[sideOf(e)]}
              </span>
              <span className="combat-portrait">
                <FantasyIcon entry={{ name: e.name, kind: "creatures" }} size={32} />
              </span>
              <span className="player-encounter-name">
                <strong className={shaking.includes(e.id) ? "is-hit" : undefined}>{e.name}</strong>
                {e.shown === "hp" && <HpBar hp={e.hp} max={e.maxHp} />}
                {active && <small>Current turn</small>}
              </span>
              <span className="combat-hp">
                {e.shown === "hp" ? `${e.hp} / ${e.maxHp}` : (e.shown ?? "")}
                {own && <small>You</small>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Wherever a player is in the app, the DM's call for initiative reaches them once as a notice
 * that opens the Encounter screen. Nothing is shown to the DM, or once the player has answered.
 */
export function InitiativeCallNotice() {
  const { journal } = useEconomy();
  const seat = useSeat();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const view = readEncounterView((journal as { encounterView?: unknown }).encounterView);
  const callId = seat.role === "dm" || !awaitedInitiative(view, seat.purseIds).length ? "" : (view?.call?.id ?? "");
  useEffect(() => {
    if (!callId) {
      toast.dismiss("initiative-call");
      return;
    }
    if (pathname === "/encounter") return;
    toast("Your DM asks for initiative.", {
      id: "initiative-call",
      duration: 60000,
      action: { label: "Enter initiative", onClick: () => void navigate({ to: "/encounter" }) },
    });
  }, [callId, pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
