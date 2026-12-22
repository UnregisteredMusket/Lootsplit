import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { PlayerEncounter } from "@/components/player-encounter";
import { EncounterLookup } from "@/components/encounters/encounter-lookup";
import { useSeat } from "@/lib/quire/seat";
// The players' Encounter screen (owner, 2026-12-18). The DM's tracker stays at /encounters.
export const Route = createFileRoute("/encounter")({ component: Encounter });
function Encounter() {
  const seat = useSeat();
  return (
    <Shell>
      <PlayerEncounter />
      {/* The DM's look-up is on the Encounters page itself. */}
      {seat.role !== "dm" && <EncounterLookup />}
    </Shell>
  );
}
