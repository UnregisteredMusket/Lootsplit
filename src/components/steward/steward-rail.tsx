/**
 * The rail of the Steward's Desk frame (Concept A of the owner's desktop design review,
 * 2027-01-02; rule and groups: src/lib/quire/desk-frame.ts). A computer only, and only while this
 * device's switch is on: the classic sidebar in shell.tsx is untouched and stays the default.
 *
 * Top to bottom: the mark, the campaign and role, the seven main screens one to a row, four
 * groups that hold every other screen the classic sidebar lists, then Settings & Management and
 * My account. One row is highlighted: the screen that is open.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { AppLink } from "@/components/app-link";
import { FantasyIcon } from "@/components/fantasy-icon";
import { openGroupsFrom, STEWARD_GROUPS_KEY, type StewardGroup, type StewardGroupId, type StewardLink } from "@/lib/quire/desk-frame";
import "./steward.css";

export function StewardRail({
  dm,
  seatKnown,
  campaignName,
  mark,
  groups,
  current,
  onCampaign,
  onSettings,
  children,
}: {
  dm: boolean;
  seatKnown: boolean;
  campaignName: string;
  /** The link home with the app's mark and name (the shell owns both). */
  mark: ReactNode;
  groups: StewardGroup[];
  /** The group row that is the open screen, if one is. */
  current: { group: StewardGroupId; link: StewardLink } | undefined;
  onCampaign: () => void;
  onSettings: () => void;
  /** The seven main screens, drawn by the shell with its own links and badges. */
  children: ReactNode;
}) {
  // The groups this person opened, kept on this device. The group of the open screen is always open.
  const [opened, setOpened] = useState<StewardGroupId[]>([]);
  useEffect(() => {
    try {
      setOpened(openGroupsFrom(localStorage.getItem(STEWARD_GROUPS_KEY)));
    } catch {
      // Not remembered on this device.
    }
  }, []);
  const toggle = (id: StewardGroupId, open: boolean) => {
    const next = open ? [...opened.filter((g) => g !== id), id] : opened.filter((g) => g !== id);
    setOpened(next);
    try {
      localStorage.setItem(STEWARD_GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Kept for this visit.
    }
  };
  // Closing the group of the open screen is allowed for this visit: it reopens when the screen changes.
  const [closedCurrent, setClosedCurrent] = useState("");
  const currentKey = current ? `${current.group}:${current.link.id}` : "";
  // A short window scrolls the rows: keep the open screen's row in view when it changes.
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (currentKey) rail.current?.querySelector(".steward-sub.is-current")?.scrollIntoView({ block: "nearest" });
  }, [currentKey]);
  return (
    <aside ref={rail} className="steward-rail">
      <div className="steward-mark">{mark}</div>
      <div className="steward-campaign">
        <p className="steward-eyebrow">
          <span>Campaign</span>
          {seatKnown && <span className="steward-role">{dm ? "Dungeon master" : "Player"}</span>}
        </p>
        <button
          type="button"
          className="campaign-switcher steward-switcher"
          onClick={onCampaign}
          // The accessible name keeps the visible campaign name (WCAG 2.5.3 label in name).
          aria-label={`Select campaign: ${campaignName}`}
          aria-haspopup="dialog"
        >
          <span>{campaignName}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="steward-eyebrow">Play</p>
      {/* The same names the classic sidebar gives these two lists. The seven main screens stay
          put; a short window scrolls the groups under them. */}
      <nav className="steward-main" aria-label="Sections">
        {children}
      </nav>
      <div className="steward-scroll">
        <nav className="steward-groups" aria-label="Campaign features">
          {groups.map((group) => {
            const holdsCurrent = current?.group === group.id;
            const open = holdsCurrent ? closedCurrent !== currentKey : opened.includes(group.id);
            const panel = `steward-group-${group.id}`;
            return (
              <div key={group.id} className="steward-group" data-open={open || undefined}>
                <button
                  type="button"
                  className="steward-row steward-group-toggle"
                  aria-expanded={open}
                  aria-controls={panel}
                  onClick={() => {
                    if (holdsCurrent) setClosedCurrent(open ? currentKey : "");
                    else toggle(group.id, !open);
                  }}
                >
                  <FantasyIcon ui={group.icon} size={22} />
                  <span className="steward-row-label">{group.label}</span>
                  {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                </button>
                <div id={panel} className="steward-sublist" hidden={!open}>
                  {group.links.map((row) => {
                    const here = holdsCurrent && current?.link.id === row.id;
                    return (
                      <AppLink
                        key={row.id}
                        href={row.href}
                        exactCurrent
                        className={here ? "steward-sub is-current" : "steward-sub"}
                        aria-current={here ? "page" : undefined}
                      >
                        {row.label}
                      </AppLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </div>
      <div className="steward-foot">
        <button type="button" className="steward-row steward-settings" aria-haspopup="dialog" onClick={onSettings}>
          <FantasyIcon ui="Settings" size={22} />
          <span className="steward-row-label">Settings & Management</span>
        </button>
        <div className="steward-foot-links">
          <AppLink href="/account">My account</AppLink>
          <AppLink href="/welcome">Website & downloads ↗</AppLink>
        </div>
      </div>
    </aside>
  );
}
