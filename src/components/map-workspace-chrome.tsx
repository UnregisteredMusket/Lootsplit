import { ShellMapActions } from "./shell-map-actions";
import { WorkspaceWindows } from "./workspace-windows";
import { useEffect, useRef, useState, useContext, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Search,
  Menu,
  EyeOff,
  SlidersHorizontal,
  X,
  Map as MapIcon,
  ChevronRight,
  MessageSquare,
  Settings,
  UserRound,
  Smartphone,
} from "lucide-react";
import { FantasyIcon } from "./fantasy-icon";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { registerBackHandler } from "@/lib/mobile/back-handlers";
import { mapBackStep, mapExitHref } from "@/lib/quire/map-navigation";
import { AppLink } from "./app-link";
import { MapFrame } from "./map-frame";
import { allowContextChange } from "@/lib/quire/use-draft-guard";
import type { CampaignMap } from "@/lib/quire/world-schema";
import type { MapRecord } from "@/lib/quire/map-signals";

export type MapSearchResult = {
  key: string;
  label: string;
  kind: string;
  context: string;
  mapId: string;
  record?: MapRecord;
};
export function MapWorkspaceChrome({
  map,
  maps,
  navigation,
  results,
  selectResult,
  settingsOpen,
  toggleSettings,
  hidden,
  setHidden,
  parent,
  onBack,
  closePanel,
  compactSearch = false,
  subtitle,
  showPlayers,
  dmMenu,
}: {
  /** The DM's Show players control in the top bar (map review round 2). */
  showPlayers?: ReactNode;
  /** The DM's New map and This map group in the title menu (map review round 2). */
  dmMenu?: (close: () => void) => ReactNode;
  map?: CampaignMap;
  /** Context under the title capsule's name (mockups: the map's place, e.g. "Testville"). */
  subtitle?: string;
  /** The parent map, only when this viewer can open it (otherwise no Back button). */
  parent?: CampaignMap;
  onBack?: () => void;
  /** Closes an open map panel or sheet; returns false when none was open (Android Back). */
  closePanel?: () => boolean;
  /** Phones with the DM setup bar in row 2: search becomes a row-1 icon that opens the field. */
  compactSearch?: boolean;
  maps: CampaignMap[];
  navigation?: ReactNode;
  results: MapSearchResult[];
  selectResult: (result: MapSearchResult) => void;
  settingsOpen: boolean;
  toggleSettings: () => void;
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}) {
  const app = useContext(ShellMapActions);
  const navigate = useNavigate(),
    router = useRouter();
  const exitHref = mapExitHref();
  // Maps reachable from this one (its child scenes and visible links).
  const scenes = map
    ? maps.filter(
        (m) =>
          m.connected?.parentMapId === map.id ||
          map.connected?.links.some(
            (l) => l.targetMapId === m.id && (app?.dm || l.visibility === "party"),
          ),
      )
    : [];
  // The same screens as the tab bar, in its order (Quests included since #513).
  const sections: [string, string, string][] = [
    ...((app?.dm
      ? [
          ["Desk", "/?view=home", "Desk"],
          ["Encounters", "/encounters", "Encounters"],
          ["Party", "/party", "Party"],
        ]
      : [
          ["Home", "/?view=home", "Desk"],
          ["Party & inventory", "/party", "Inventory"],
          ["Campaign", "/share", "Campaign"],
        ]) as [string, string, string][]),
    ["Market", "/market", "Market"],
    ["Quests", "/features/quests", "Quests"],
    ["Library", "/library", "Library"],
    ["Maps", "/maps", "Maps"],
  ];
  const [query, setQuery] = useState(""),
    [searching, setSearching] = useState(false),
    [index, setIndex] = useState(0),
    [menu, setMenu] = useState(false),
    [searchOpen, setSearchOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    searchRoot = useRef<HTMLDivElement>(null);
  const matches = results
    .filter((r) =>
      `${r.label} ${r.kind} ${r.context}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    )
    .slice(0, 40);
  const choose = (result: MapSearchResult) => {
    if (!allowContextChange(() => choose(result))) return;
    selectResult(result);
    setSearching(false);
    setQuery("");
    input.current?.blur();
  };
  useEffect(() => {
    if (searching)
      document.getElementById(`map-result-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [index, searching]);
  useEffect(() => {
    setMenu(false);
    setSearching(false);
    setSearchOpen(false);
    setQuery("");
  }, [map?.id]);
  const parentRef = useRef(parent),
    backRef = useRef(onBack),
    stateRef = useRef({ menu, searching, closePanel, exitHref });
  parentRef.current = parent;
  backRef.current = onBack;
  stateRef.current = { menu, searching, closePanel, exitHref };
  // Android Back: menu/search → open panel → parent map → close the map (same as X).
  useEffect(
    () =>
      registerBackHandler(() => {
        const s = stateRef.current;
        const step = mapBackStep({
          menu: s.menu || s.searching,
          panel: !!s.closePanel && s.closePanel(),
          parent: !!parentRef.current && !!backRef.current,
        });
        if (step === "menu") {
          setMenu(false);
          setSearching(false);
          input.current?.blur();
        } else if (step === "parent") backRef.current!();
        else if (step === "close") {
          const url = new URL(s.exitHref, "https://app.invalid");
          const leave = () =>
            void navigate({
              to: url.pathname as never,
              search: router.options.parseSearch!(url.search) as never,
              hash: url.hash.slice(1),
            });
          if (allowContextChange(leave)) leave();
        }
        return true;
      }),
    [navigate, router],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (e.target as HTMLElement).closest(
          'dialog,[role="dialog"],[role="alertdialog"],.record-select-menu',
        )
      )
        return;
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]'))
        return;
      if (
        (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey) ||
        // Alt+↑ from the top bar, rails or panels; on the map canvas Alt+arrows keep panning.
        (e.key === "ArrowUp" && e.altKey)
      ) {
        if (!parentRef.current) return;
        e.preventDefault();
        backRef.current?.();
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        setHidden(false);
        setSearchOpen(true);
        input.current?.focus();
        requestAnimationFrame(() => input.current?.focus());
      }
      if (e.key.toLowerCase() === "h" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setHidden(!hidden);
      }
      if (e.key === "Escape") {
        setMenu(false);
        setSearching(false);
        if (hidden) setHidden(false);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [hidden, setHidden]);
  return (
    <>
      {hidden ? (
        <button
          className="map-show-interface map-glass map-icon-button"
          aria-label="Show interface"
          title="Show interface (H)"
          onClick={() => setHidden(false)}
        >
          <Menu size={20} />
        </button>
      ) : (
        <>
          <div
            className="map-title-capsule map-glass"
            data-has-back={parent ? "" : undefined}
            data-compact={compactSearch || undefined}
          >
            {parent && onBack && (
              <button
                className="map-back-button"
                aria-label={`Back to ${parent.name}`}
                title={`Back to ${parent.name} (Backspace)`}
                aria-keyshortcuts="Backspace Alt+ArrowUp"
                onClick={onBack}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <button
              className="map-title-button"
              // The visible map name leads the accessible name (WCAG 2.5.3, label in name).
              aria-label={`${parent ? `${parent.name} › ` : ""}${map?.name || "Maps"}, map navigation menu`}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <span>
                {parent && <small className="map-title-parent">{parent.name} › </small>}
                {map?.name || "Maps"}
                {subtitle && <small className="map-title-context"> {subtitle}</small>}
              </span>
              <ChevronDown size={16} />
            </button>
          </div>
          {menu && (
            <section className="map-app-menu map-glass" aria-label="Map and application navigation">
              {/* Redesigned 2026-12-09 (owner): grouped like a journal's contents page. */}
              <header className="map-menu-head">
                <span className="map-menu-crest" aria-hidden="true">
                  <MapIcon size={20} />
                </span>
                <span className="map-menu-title">
                  <small>{parent ? `${parent.name} ›` : "Now viewing"}</small>
                  <strong>{map?.name || "Maps"}</strong>
                  {subtitle && <small>{subtitle}</small>}
                </span>
              </header>
              <button
                className="map-menu-settings"
                aria-expanded={settingsOpen}
                onClick={() => {
                  setMenu(false);
                  toggleSettings();
                }}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
                Map settings
              </button>
              {dmMenu?.(() => setMenu(false))}
              <div className="map-menu-group" role="group" aria-label="This map">
                <h3>Maps</h3>
                {navigation}
                {map && scenes.length > 0 && (
                  <div className="map-connected-scene-list" aria-label="Connected scenes">
                    {scenes.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          choose({
                            key: m.id,
                            label: m.name,
                            kind: "Map",
                            context: map.name,
                            mapId: m.id,
                          });
                          setMenu(false);
                        }}
                      >
                        <MapIcon size={16} aria-hidden="true" />
                        <span>{m.name}</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <nav aria-label="Sections" className="map-menu-sections">
                <h3>Go to</h3>
                <div>
                  {sections.map(([name, href, icon]) => (
                    <AppLink
                      key={name}
                      href={href}
                      aria-current={name === "Maps" ? "page" : undefined}
                    >
                      <FantasyIcon ui={icon} size={28} />
                      <span>{name}</span>
                    </AppLink>
                  ))}
                </div>
              </nav>
              {app && (
                <div className="map-menu-group map-app-actions" role="group" aria-label="Campaign">
                  <h3>Campaign</h3>
                  <button
                    className="map-menu-row"
                    aria-label={`Select campaign: ${app.campaignName}`}
                    onClick={app.openCampaign}
                  >
                    <FantasyIcon ui="Campaign" size={24} />
                    <span>
                      <strong>{app.campaignName}</strong>
                      <small>Switch campaign</small>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  <button
                    className="map-menu-row"
                    aria-label={app.dm ? "Dungeon master. Change role." : "Player. Change role."}
                    disabled={!app.seatKnown}
                    onClick={app.changeRole}
                  >
                    <span className="map-menu-role" data-dm={app.dm || undefined}>
                      {app.dm ? "DM" : "PC"}
                    </span>
                    <span>
                      <strong>{app.dm ? "Dungeon Master" : "Player"}</strong>
                      <small>Change role</small>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  <div className="map-menu-pair">
                    <AppLink href="/share?chat=1">
                      <MessageSquare size={16} aria-hidden="true" />
                      Messages
                      {app.unreadCount ? (
                        <span className="map-menu-badge" aria-label={`${app.unreadCount} unread`}>
                          {app.unreadCount}
                        </span>
                      ) : null}
                    </AppLink>
                    <button aria-label="Settings & Management" onClick={app.openManagement}>
                      <Settings size={16} aria-hidden="true" />
                      Settings & Management
                    </button>
                  </div>
                  <WorkspaceWindows />
                </div>
              )}
              <footer className="map-menu-footer">
                <AppLink href="/account">
                  <UserRound size={16} aria-hidden="true" />
                  My account
                </AppLink>
                <AppLink href="/settings">
                  <Smartphone size={16} aria-hidden="true" />
                  Application settings
                </AppLink>
                <button
                  onClick={() => {
                    setMenu(false);
                    setHidden(true);
                  }}
                >
                  <EyeOff size={16} aria-hidden="true" />
                  Hide interface
                </button>
              </footer>
            </section>
          )}
          <div
            className="map-top-controls"
            data-compact={compactSearch || undefined}
            data-open={searchOpen || undefined}
          >
            <div
              className="map-search map-glass"
              ref={searchRoot}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setSearching(false);
                  if (!query) setSearchOpen(false);
                }
              }}
            >
              <Search size={18} aria-hidden="true" />
              <input
                ref={input}
                role="combobox"
                aria-label="Search maps and places"
                aria-expanded={searching && !!query.trim()}
                aria-autocomplete="list"
                aria-controls="map-search-results"
                aria-activedescendant={
                  searching && query.trim() && matches[index] ? `map-result-${index}` : undefined
                }
                placeholder="Search maps, places and people"
                value={query}
                onFocus={() => setSearching(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIndex(0);
                  setSearching(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setIndex((n) =>
                      Math.max(
                        0,
                        Math.min(matches.length - 1, n + (e.key === "ArrowDown" ? 1 : -1)),
                      ),
                    );
                  }
                  if (e.key === "Enter" && matches[index]) {
                    e.preventDefault();
                    choose(matches[index]);
                  }
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setSearching(false);
                    setSearchOpen(false);
                    input.current?.blur();
                  }
                }}
              />
              {query && (
                <button
                  className="map-icon-button"
                  aria-label="Clear map search"
                  onClick={() => {
                    setQuery("");
                    input.current?.focus();
                  }}
                >
                  <X size={16} />
                </button>
              )}
              {searching && !!query.trim() && (
                <div
                  className="map-search-results map-glass"
                  id="map-search-results"
                  role="listbox"
                  aria-label="Map search results"
                >
                  {matches.map((r, i) => (
                    <button
                      id={`map-result-${i}`}
                      type="button"
                      role="option"
                      aria-selected={index === i}
                      key={r.key}
                      onClick={() => choose(r)}
                    >
                      <strong>{r.label}</strong>
                      <span>
                        {r.kind} · {r.context}
                      </span>
                    </button>
                  ))}
                  {!matches.length && <p>No accessible maps or places found.</p>}
                </div>
              )}
            </div>
          </div>
          <div className="map-top-actions">
            {showPlayers}
            {compactSearch && (
              <button
                className="map-search-toggle map-glass map-icon-button"
                aria-label="Search maps and places"
                title="Search (/)"
                aria-expanded={searchOpen}
                onClick={() => {
                  setSearchOpen(true);
                  requestAnimationFrame(() => input.current?.focus());
                }}
              >
                <Search size={19} />
              </button>
            )}
            <button
              className="map-settings-toggle map-glass map-icon-button"
              aria-label="Map settings"
              title="Map settings"
              aria-expanded={settingsOpen}
              onClick={() => {
                setMenu(false);
                setSearching(false);
                toggleSettings();
              }}
            >
              <SlidersHorizontal size={20} />
            </button>
            <button
              className="map-glass map-icon-button map-hide-button"
              aria-label="Hide interface"
              title="Hide interface (H)"
              onClick={() => setHidden(true)}
            >
              <EyeOff size={19} />
            </button>
            <AppLink
              className="map-glass map-icon-button map-close-button"
              href={exitHref}
              aria-label="Close map"
              title="Close map"
            >
              <X size={20} />
            </AppLink>
          </div>
        </>
      )}
    </>
  );
}
export function MapEmptyWorkspace({
  dm,
  settings,
  travel,
}: {
  dm: boolean;
  settings: ReactNode;
  /** The party's journey for a player whose DM keeps its map private (text only). */
  travel?: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [hidden, setHidden] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (e.target as HTMLElement).closest(
          'dialog,[role="dialog"],[role="alertdialog"],.record-select-menu',
        )
      )
        return;
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <MapFrame title="Maps">
      <MapWorkspaceChrome
        maps={[]}
        results={[]}
        selectResult={() => {}}
        settingsOpen={open}
        toggleSettings={() => setOpen(!open)}
        hidden={hidden}
        setHidden={setHidden}
      />
      <div className={`map-empty-state${travel ? " map-empty-state-travel" : ""}`}>
        <MapIcon size={38} />
        <h2>No map available</h2>
        <p>
          {dm
            ? "Import a map to explore, or open the map builder from the map library to draw one."
            : "The Dungeon Master has not shared an accessible map yet."}
        </p>
        {dm && <button onClick={() => setOpen(true)}>Open map library</button>}
        {travel}
      </div>
      <aside
        hidden={!open || hidden}
        id="map-settings"
        className="map-settings-drawer map-glass"
        aria-label="Map settings"
      >
        <div className="map-panel-heading">
          <strong>Settings</strong>
          <button
            className="map-icon-button"
            aria-label="Close settings"
            onClick={() => setOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        {settings}
      </aside>
    </MapFrame>
  );
}
