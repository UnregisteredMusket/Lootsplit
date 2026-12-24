import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { MapBuilder } from "@/components/map-builder/map-builder";

// Map builder (owner, 2026-12-24); /map-builder for a new map, /map-builder?map=<id> to edit one.
export const Route = createFileRoute("/map-builder")({ component: MapBuilderPage });

function MapBuilderPage() {
  const map = useRouterState({ select: (s) => (s.location.search as { map?: unknown }).map });
  return (
    <Shell>
      <MapBuilder mapId={typeof map === "string" ? map : undefined} />
    </Shell>
  );
}
