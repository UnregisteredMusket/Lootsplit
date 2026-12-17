import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { CampaignMaps } from "@/components/campaign-map";
// `record=kind:id` shows a record on the map (anyone; the map checks permissions). Presentation
// only: it changes no campaign data and no one else's camera.
const bounded = (value: unknown, limit: number) =>
  typeof value === "string" ? value.slice(0, limit) : undefined;
export const Route = createFileRoute("/maps")({
  validateSearch: (
    s: Record<string, unknown>,
  ): { map?: string; record?: string; place?: string; plan?: string; quest?: string; here?: string } => ({
    map: bounded(s.map, 150),
    record: bounded(s.record, 170),
    // `place=kind:id`: the DM's "Place on map". Players opening it get the plain map.
    place: bounded(s.place, 170),
    // `plan=party` or `plan=ship:<propertyId>` opens the route planner (journey planner).
    plan: bounded(s.plan, 170),
    // `quest=<id>` opens the Quests panel on that quest and frames its pins and areas (the
    // seat's own projected quests only).
    quest: bounded(s.quest, 150),
    // `here=services` opens the Here sheet on its Services filter (the compass's Services
    // selection, access audit 2026-12-17); any other value opens the sheet unfiltered.
    here: bounded(s.here, 20),
  }),
  component: () => (
    <Shell>
      <CampaignMaps />
    </Shell>
  ),
});
