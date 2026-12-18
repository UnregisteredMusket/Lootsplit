import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { PlayerEncounter } from "@/components/player-encounter";
// The players' Encounter screen (owner, 2026-12-18). The DM's tracker stays at /encounters.
export const Route = createFileRoute("/encounter")({ component: Encounter });
function Encounter() {
  return (
    <Shell>
      <PlayerEncounter />
    </Shell>
  );
}
