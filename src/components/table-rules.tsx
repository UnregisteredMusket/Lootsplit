import { useWorldTable } from "@/lib/quire/use-world-table";
import { SplitRuleSetting } from "./map-zones-editor";
import { FollowViewSettings } from "./map-follow-view";

/** Event that opens Settings & Management, optionally at one group (`detail.group`). */
export const OPEN_MANAGEMENT = "lootsplit:open-management";
export const openTableRules = () => window.dispatchEvent(new CustomEvent(OPEN_MANAGEMENT, { detail: { group: "Table rules" } }));

/**
 * Settings & Management › Table rules (DM): the campaign-wide play rules that used to sit in each
 * map's Players & display (map review round 4, owner 2026-12-24: "Go with your proposals"). They
 * apply to every map, so they live with the campaign's other settings. The same components and
 * commands as before; nothing about the rules changed.
 */
export function TableRules() {
  const table = useWorldTable();
  return (
    <div className="table-rules">
      <p className="text-sm text-muted">
        Changes here affect this campaign. Review the rule and its effect on players before saving.
      </p>
      <SplitRuleSetting table={table} />
      <FollowViewSettings table={table} dm scope="" />
    </div>
  );
}
