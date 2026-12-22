import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { EncounterWorkspace } from "@/components/encounters/workspace";
import { EncounterLookup } from "@/components/encounters/encounter-lookup";
import { useSeat } from "@/lib/quire/seat";
export const Route = createFileRoute("/encounters")({ component: Encounters });
function Encounters() {
  const seat = useSeat();
  return (
    <Shell>
      <EncounterWorkspace />
      {/* Reference lookup (owner, 2026-12-22): a tab on the edge of the page. Players have theirs on /encounter. */}
      {seat.role === "dm" && <EncounterLookup />}
    </Shell>
  );
}
