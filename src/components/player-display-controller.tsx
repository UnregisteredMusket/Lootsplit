import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { MonitorPlay } from "lucide-react";
import { Button, Field, Modal, Select } from "./ui";
import { useSeat } from "@/lib/quire/seat";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { readWorld } from "@/lib/quire/world-schema";
import { activeCampaignId } from "@/lib/quire/campaign-context";
import { getCloudTable } from "@/lib/quire/cloud-client";
import { readTabletopSession, projectTabletopMap } from "@/lib/quire/tabletop";
import { diceForDisplay, onDice } from "@/lib/dice/dice-events";
import { DISPLAY_DICE_KIND, displayShowsRoll } from "@/lib/dice/display-dice";
import { encounterDetailPoller } from "@/lib/encounters/detail-poller";
import { localEncounterRequest } from "@/lib/encounters/local";
import { signedInAccountRequest } from "@/lib/account/client";
import { subscribeWorkspaceChanges } from "@/lib/quire/workspace-events";
import { useSiteOwner } from "@/lib/account/use-site-owner";
import { deckLink, deckLinkWanted, subscribeDeckLinkWanted } from "@/lib/deck-link/browser";
import type { DeckLinkStatus } from "@/lib/deck-link/link";
import {
  DISPLAY_VIEWS,
  defaultDisplaySettings,
  displayChannelName,
  displayViewNames,
  isDisplayView,
  openPlayerDisplay,
  projectPlayerDisplay,
  type DisplayEncounter,
  type DisplayLists,
  type DisplaySettings,
} from "@/lib/quire/player-display";

type Request = { mapId?: string; encounterId?: string };
const DISPLAY_REQUEST = "lootsplit:player-display";
const NO_LISTS: DisplayLists = {};
/** The site owner's Stream Deck link (deck-link/protocol.ts), in the words shown beside it. */
const deckStatusText: Record<DeckLinkStatus, string> = {
  off: "off",
  permission: "your browser will ask before it connects",
  blocked: "blocked in this browser’s site settings for Lootsplitter",
  connecting: "connecting",
  waiting: "not found on this computer; trying again",
  connected: "connected",
};
const MapVisibilityPublisher = lazy(() =>
  import("./map-visibility-publisher").then((module) => ({
    default: module.MapVisibilityPublisher,
  })),
);
export function PlayerDisplayButton({
  mapId,
  encounterId,
  icon = false,
}: Request & { icon?: boolean }) {
  const dm = useSeat().role === "dm",
    table = useWorldTable();
  if (!dm || !readTabletopSession(table).tvEnabled || import.meta.env.VITE_MOBILE === "true")
    return null;
  const launch = () =>
    window.dispatchEvent(
      new CustomEvent<Request>(DISPLAY_REQUEST, { detail: { mapId, encounterId } }),
    );
  return icon ? (
    <button
      type="button"
      className="header-icon"
      aria-label="Player display"
      title="Player display"
      onClick={launch}
    >
      <MonitorPlay size={23} aria-hidden="true" />
    </button>
  ) : (
    <Button aria-label="Player display" onClick={launch}>
      <MonitorPlay size={18} aria-hidden="true" />
      Player display
    </Button>
  );
}
export function PlayerDisplayProvider({ children }: { children: ReactNode }) {
  const seat = useSeat(),
    table = useWorldTable(),
    campaignId = activeCampaignId();
  return (
    <>
      {children}
      {seat.role === "dm" && table.journal.world?.maps.some((map) => map.tabletop) && (
        <Suspense fallback={null}>
          <MapVisibilityPublisher />
        </Suspense>
      )}
      <DisplaySession
        key={`${campaignId}:${seat.openedAt}:${seat.role}:${getCloudTable().code}`}
        dm={seat.role === "dm"}
      />
    </>
  );
}
function DisplaySession({ dm }: { dm: boolean }) {
  const table = useWorldTable(),
    campaignId = activeCampaignId(),
    code = getCloudTable().joined ? getCloudTable().code : "device";
  const enabled = dm && readTabletopSession(table).tvEnabled;
  const [open, setOpen] = useState(false),
    [settings, setSettings] = useState<DisplaySettings>(defaultDisplaySettings),
    [detail, setDetail] = useState<DisplayEncounter | null>(null),
    [encounters, setEncounters] = useState<Array<{ id: string; code: string; name: string }>>([]),
    [error, setError] = useState(""),
    [connected, setConnected] = useState(false),
    [detailError, setDetailError] = useState(""),
    [onlineNotice, setOnlineNotice] = useState("");
  const [artwork, setArtwork] = useState({ key: "", image: "" }),
    [mapError, setMapError] = useState(""),
    [lists, setLists] = useState<DisplayLists>(NO_LISTS);
  const channel = useRef<BroadcastChannel | null>(null),
    channelId = useRef(""),
    lastSeen = useRef(0);
  const frame = useRef<ReturnType<typeof projectPlayerDisplay> | null>(null);
  frame.current = enabled ? projectPlayerDisplay(table, detail, settings, code, lists) : null;
  // The Party and Market views read the players' own view of the campaign (player-display-views.ts).
  // It is projected only while one of them is showing, and loaded only then.
  const listView =
    enabled && !settings.paused && (settings.view === "party" || settings.view === "market")
      ? settings.view
      : null;
  useEffect(() => {
    if (!listView) {
      setLists(NO_LISTS);
      return;
    }
    let cancelled = false;
    void import("@/lib/quire/player-display-views")
      .then(({ displayLists }) => {
        if (!cancelled) setLists(displayLists(table, listView));
      })
      .catch(() => {
        // The view stays empty ("The DM is preparing the display") rather than showing stale rows.
        if (!cancelled) setLists(NO_LISTS);
      });
    return () => {
      cancelled = true;
    };
    // The table object is new on every render; its parts change only when the campaign does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listView, table.journal, table.purses, table.shops, table.holdings, table.listings]);
  const maps = readWorld(table.journal.world).maps.filter((m) => m.visible);
  const sourceMap = maps.find((map) => map.id === settings.mapId),
    presentationMap = sourceMap
      ? projectTabletopMap(table, sourceMap, { role: "player", purseIds: [] }, true)
      : undefined,
    media = presentationMap?.tabletop?.media,
    artworkKey = JSON.stringify([
      campaignId,
      code,
      sourceMap?.id,
      sourceMap?.tabletop?.revision,
      media?.id,
      media?.sha256,
    ]);
  if (frame.current?.map && artwork.key === artworkKey && media)
    frame.current.map.image = artwork.image;
  useEffect(() => {
    if (!enabled || settings.paused || !media || !sourceMap) return;
    let cancelled = false;
    setMapError("");
    void (async () => {
      const { loadMapAsset, mapAssetBlob } = await import("@/lib/quire/map-assets"),
        { mapPresentationRaster } = await import("@/lib/quire/map-media"),
        bundle = await loadMapAsset(sourceMap.id, media),
        image = media.mime.startsWith("image/")
          ? await mapPresentationRaster(await mapAssetBlob(bundle))
          : bundle.manifest.preview;
      if (!cancelled) setArtwork({ key: artworkKey, image });
    })().catch((error) => {
      if (!cancelled)
        setMapError(
          error instanceof Error
            ? error.message
            : "Player map could not update. It remains concealed.",
        );
    });
    return () => {
      cancelled = true;
    };
    // Only authorized media identity/epoch changes prepare new pixel frames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, settings.paused, artworkKey]);
  function update(patch: Partial<DisplaySettings>) {
    setSettings((s) => ({ ...s, ...patch }));
  }
  useEffect(() => {
    if (!enabled || !open) return;
    let cancelled = false;
    type Library = { encounters: Array<{ id: string; code: string; name: string }> };
    let onlineFailed = false;
    Promise.all([
      localEncounterRequest<Library>("encounters"),
      signedInAccountRequest<Library>("encounters").catch((e: unknown): Library => {
        // Keep the device fallback, but say that online encounters are missing.
        if ((e as { name?: string } | null)?.name !== "AbortError") onlineFailed = true;
        return { encounters: [] };
      }),
    ])
      .then((rows) => {
        if (!cancelled) {
          setEncounters(rows.flatMap((r) => r.encounters).filter((e) => e.code === code));
          setOnlineNotice(
            onlineFailed
              ? "Online encounters are unavailable right now; showing encounters saved on this device."
              : "",
          );
        }
      })
      .catch((e) => {
        if (!cancelled) setError(String(e.message));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, open, code]);
  useEffect(() => {
    setDetail(null);
    setDetailError("");
    if (!enabled || !settings.encounterId) return;
    let cancelled = false;
    const id = settings.encounterId;
    // One shared poll with the map Initiative panel (encounterDetailPoller). Like the other
    // pollers, it does not poll for the hidden settings panel and catches up on return; a
    // launched display (often a separate tab, which hides this one) still needs updates.
    const unsubscribePoll = encounterDetailPoller.subscribe(id, {
      intervalMs: 2000,
      wanted: () => !!channel.current || (open && document.visibilityState !== "hidden"),
      onResult: (value) => {
        const next = value as DisplayEncounter;
        if (cancelled || activeCampaignId() !== campaignId) return;
        setDetail((previous) =>
          next.code !== code
            ? null
            : previous?.id === next.id &&
                previous.revision === next.revision &&
                previous.status === next.status
              ? previous
              : next,
        );
        setDetailError(next.code === code ? "" : "Choose an encounter from this campaign.");
      },
      onError: (e) => {
        if (cancelled) return;
        setDetail(null);
        setDetailError(e instanceof Error ? e.message : "Encounter unavailable.");
      },
    });
    const unsubscribe = subscribeWorkspaceChanges(() => encounterDetailPoller.refresh(id));
    return () => {
      cancelled = true;
      unsubscribePoll();
      unsubscribe();
    };
  }, [settings.encounterId, campaignId, code, enabled, open]);
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      setSettings(defaultDisplaySettings);
      return;
    }
    const timer = window.setInterval(() => {
      if (channel.current && frame.current && activeCampaignId() === campaignId)
        channel.current.postMessage("alive");
      setConnected(lastSeen.current > Date.now() - 6000);
    }, 1000);
    return () => {
      clearInterval(timer);
      channel.current?.postMessage({
        ...frame.current,
        paused: true,
        map: null,
        encounter: null,
        loot: null,
        // The last frame blanks the display, so it carries no view and no list either.
        view: undefined,
        party: undefined,
        market: undefined,
      });
      channel.current?.close();
      channel.current = null;
    };
  }, [enabled, campaignId]);
  useEffect(() => {
    if (channel.current && frame.current) channel.current.postMessage(frame.current);
  }, [table.journal, table.purses, detail, settings, artwork, lists]);
  // Stream Deck link (site owner only, and only on a device where he turned it on in My account):
  // a plugin on this computer may choose the view, and is told the view and whether the display
  // is off, blanked, waiting for its window or live. Nothing else crosses (deck-link/protocol.ts).
  const linkWanted = useSyncExternalStore(subscribeDeckLinkWanted, deckLinkWanted, () => false);
  const linkAllowed = linkWanted && dm && import.meta.env.VITE_MOBILE !== "true";
  const owner = useSiteOwner(linkAllowed);
  const linked = linkAllowed && owner === true;
  const linkStatus = useSyncExternalStore(
    (listener) => deckLink().subscribe(listener),
    () => deckLink().status(),
    () => "off" as const,
  );
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  useEffect(() => {
    if (!linked) return;
    // Held only while this is the owner's DM window: leaving the campaign, taking a player's
    // seat, turning the link off or signing out lets go, and the connection closes.
    const release = deckLink().hold();
    const unsubscribe = deckLink().onCommand((command) => {
      // Ignored while the display is off for this campaign: the plugin is told "off" instead.
      if (enabledRef.current)
        setSettings((s) => (s.view === command.view ? s : { ...s, view: command.view }));
    });
    return () => {
      unsubscribe();
      deckLink().report({ view: "all", display: "off" });
      release();
    };
  }, [linked]);
  useEffect(() => {
    if (!linked) return;
    deckLink().report({
      view: settings.view,
      display: !enabled ? "off" : settings.paused ? "blank" : connected ? "live" : "waiting",
    });
  }, [linked, enabled, settings.view, settings.paused, connected]);
  // 3D dice (owner choice 2026-11-06): players' rolls this window throws also go to a connected
  // display, if it is a party character's roll the whole table may see (display-dice.ts).
  // A blanked display stays blank: no dice while the DM has it paused.
  const tableRef = useRef(table),
    pausedRef = useRef(settings.paused);
  tableRef.current = table;
  pausedRef.current = settings.paused;
  useEffect(() => {
    if (!enabled) return;
    return onDice((roll, origin) => {
      // Players' rolls only: the DM's own rolls may be secret checks (privacy review 2026-11-06).
      if (origin !== "table") return;
      if (!channel.current || pausedRef.current || Date.now() - lastSeen.current > 6000) return;
      if (!displayShowsRoll(tableRef.current, roll.characterId)) return;
      channel.current.postMessage({ kind: DISPLAY_DICE_KIND, roll: diceForDisplay(roll) });
    });
  }, [enabled]);
  function launch(tab: boolean) {
    if (!enabled) return;
    setError("");
    try {
      if (!channel.current) {
        channelId.current = crypto.randomUUID();
        channel.current = new BroadcastChannel(displayChannelName(channelId.current));
        channel.current.onmessage = (e) => {
          if (e.data === "ready" || e.data === "ping") {
            lastSeen.current = Date.now();
            setConnected(true);
            if (e.data === "ready" && frame.current) channel.current?.postMessage(frame.current);
          }
        };
      }
      openPlayerDisplay(channelId.current, tab);
      // The shared poll may have been idle (settings closed, no display yet): read now.
      if (settings.encounterId) encounterDetailPoller.refresh(settings.encounterId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Display unavailable in this browser.");
    }
  }
  useEffect(() => {
    if (!enabled) return;
    const show = (event: Event) => {
      const request = (event as CustomEvent<Request>).detail;
      if (!request) return;
      setError("");
      setSettings((s) => ({
        ...s,
        ...(request.mapId ? { mapId: request.mapId } : {}),
        ...(request.encounterId && request.encounterId !== s.encounterId
          ? {
              encounterId: request.encounterId,
              combatantIds: [],
              showLoot: false,
              showHp: false,
              showConditions: false,
            }
          : {}),
      }));
      setOpen(true);
    };
    window.addEventListener(DISPLAY_REQUEST, show);
    return () => window.removeEventListener(DISPLAY_REQUEST, show);
  }, [enabled]);
  return (
    <>
      {enabled && (
        <Modal open={open} onOpenChange={setOpen} title="Player display">
          <div className="space-y-4">
            <p>
              Send a player-safe map and tracker to a TV or second screen. Keep the DM window open.
              Choose Blank display to clear the TV. Open Player display from the desktop website;
              the Android app can’t open it.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => launch(false)}>Open player window</Button>
              <Button onClick={() => launch(true)}>Open player tab</Button>
              <Button onClick={() => update({ paused: !settings.paused })}>
                {settings.paused ? "Show display" : "Blank display"}
              </Button>
            </div>
            <p role="status">
              {settings.paused
                ? "Display blanked"
                : connected
                  ? "Player display connected"
                  : "Waiting for player display"}
            </p>
            <Field label="Show on the display">
              <Select
                aria-label="Display view"
                value={settings.view}
                onChange={(e) => {
                  if (isDisplayView(e.target.value)) update({ view: e.target.value });
                }}
              >
                {DISPLAY_VIEWS.map((view) => (
                  <option key={view} value={view}>
                    {displayViewNames[view]}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-sm text-muted">
              Party lists the player characters travelling with the party, by name. Market lists the
              shops and services players can use where the party is. Neither shows coins, items,
              stock or prices. While the party is split into groups, Market is empty and Party names
              no place, because each group is shown only its own place.
            </p>
            {linked && (
              <p role="status" data-testid="deck-link-status">
                Stream Deck: {deckStatusText[linkStatus]}.{" "}
                {linkStatus !== "connected" && linkStatus !== "connecting" && (
                  <Button onClick={() => void deckLink().start(true)}>Connect</Button>
                )}
              </p>
            )}
            <Field label="Shared map">
              <Select
                aria-label="Display map"
                value={settings.mapId}
                onChange={(e) => {
                  const map = maps.find((m) => m.id === e.target.value);
                  update({
                    mapId: e.target.value,
                    ...(map?.encounterId && map.encounterId !== settings.encounterId
                      ? {
                          encounterId: map.encounterId,
                          combatantIds: [],
                          showLoot: false,
                          showHp: false,
                          showConditions: false,
                        }
                      : {}),
                  });
                }}
              >
                <option value="">No map</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-sm text-muted">
              Show on the TV? The TV shows the whole map image without extra fog of war. Check it for
              secret rooms and DM notes before sharing, and choose which combatants to reveal. Only
              maps marked visible to players can be selected. DM-only markers and tokens are
              excluded.
            </p>
            <Field label="Campaign encounter">
              <Select
                aria-label="Display encounter"
                value={settings.encounterId}
                onChange={(e) =>
                  update({
                    encounterId: e.target.value,
                    combatantIds: [],
                    showLoot: false,
                    showHp: false,
                    showConditions: false,
                  })
                }
              >
                <option value="">No encounter</option>
                {encounters.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </Select>
            </Field>
            {onlineNotice && <p role="status">{onlineNotice}</p>}
            {detailError && <p role="alert">{detailError}</p>}
            {mapError && <p role="alert">{mapError}</p>}
            {detail && detail.code === code && (
              <fieldset className="space-y-2">
                <legend>Combatants to reveal</legend>
                <p className="text-sm text-muted">
                  New combatants stay hidden until selected. Only saved encounter changes appear.
                </p>
                {detail.body.combatants.map((c) => (
                  <label key={c.id} className="flex gap-2">
                    <input
                      type="checkbox"
                      checked={settings.combatantIds.includes(c.id)}
                      onChange={(e) =>
                        update({
                          combatantIds: e.target.checked
                            ? [...settings.combatantIds, c.id]
                            : settings.combatantIds.filter((id) => id !== c.id),
                        })
                      }
                    />
                    {c.name}
                  </label>
                ))}
                <Check
                  label="Show exact HP"
                  value={settings.showHp}
                  set={(v) => update({ showHp: v })}
                />
                <Check
                  label="Show conditions"
                  value={settings.showConditions}
                  set={(v) => update({ showConditions: v })}
                />
                <Check
                  label="Show confirmed awarded loot"
                  value={settings.showLoot}
                  set={(v) => update({ showLoot: v })}
                />
                <p className="text-sm text-muted">
                  Loot appears only after Transfer loot once succeeds. Displaying it never awards or
                  moves items or coins. Private notes, stat blocks, prices and recipient finances
                  are excluded.
                </p>
              </fieldset>
            )}
            <div className="flex flex-wrap gap-4">
              <Check label="Show grid" value={settings.grid} set={(v) => update({ grid: v })} />
              <Check
                label="Show shared tokens"
                value={settings.tokens}
                set={(v) => update({ tokens: v })}
              />
            </div>
            <Field label="Rotation">
              <Select
                aria-label="Display rotation"
                value={settings.rotation}
                onChange={(e) => update({ rotation: Number(e.target.value) })}
              >
                {[0, 90, 180, 270].map((n) => (
                  <option key={n} value={n}>
                    {n}°
                  </option>
                ))}
              </Select>
            </Field>
            <Range
              label="Map zoom"
              min={25}
              max={400}
              value={settings.zoom}
              set={(v) => update({ zoom: v })}
            />
            <Range
              label="Horizontal position"
              min={-100}
              max={100}
              value={settings.panX}
              set={(v) => update({ panX: v })}
            />
            <Range
              label="Vertical position"
              min={-100}
              max={100}
              value={settings.panY}
              set={(v) => update({ panY: v })}
            />
            <Field label="Tile size in screen pixels (0 = fit)">
              <input
                aria-label="Tile size in screen pixels"
                className="input"
                type="number"
                min={0}
                max={250}
                value={settings.tilePixels}
                onChange={(e) =>
                  update({ tilePixels: Math.max(0, Math.min(250, Number(e.target.value) || 0)) })
                }
              />
            </Field>
            <p className="text-sm text-muted">
              For physical miniatures, measure a tile on the TV with a ruler and adjust pixel size.
              Keep browser zoom at 100%. Grid calibration uses the map’s saved grid and makes tiles
              square on both axes.
            </p>
            <Button
              onClick={() => update({ zoom: 100, panX: 0, panY: 0, rotation: 0, tilePixels: 0 })}
            >
              Fit map
            </Button>
            <p>
              For HDMI or an extended desktop, move the player window onto the TV and use its
              Fullscreen button. For wireless casting, open the player tab and choose Cast tab in
              your browser’s casting menu. Cast that tab only. Browser and TV support varies.
            </p>
            <p className="text-sm text-muted">
              This is a presentation window on your device, not a player sign-in or remote
              invitation. It stays blank without its controller. Controls and display content are
              kept in memory and reset when this DM window closes or changes campaign.
            </p>
            {error && (
              <p role="alert" className="text-negative">
                {error}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
function Check({
  label,
  value,
  set,
}: {
  label: string;
  value: boolean;
  set: (value: boolean) => void;
}) {
  return (
    <label className="flex gap-2">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
}
function Range({
  label,
  min,
  max,
  value,
  set,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  set: (value: number) => void;
}) {
  return (
    <Field label={`${label}: ${value}`}>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        className="w-full"
      />
    </Field>
  );
}
