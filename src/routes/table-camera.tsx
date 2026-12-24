import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TableCamera } from "@/components/table-camera";

// Table camera, phase 1 prototype (owner, 2026-12-24). Owner-only; see the component for details.
export const Route = createFileRoute("/table-camera")({ component: TableCameraPage });

function TableCameraPage() {
  // The map menu's Table camera… opens on that map (/table-camera?map=<id>).
  const map = useRouterState({ select: (s) => (s.location.search as { map?: unknown }).map });
  return (
    <Shell>
      <h1 className="font-display text-4xl tracking-tight">Table camera</h1>
      <p className="mt-2 max-w-prose text-muted">
        Prototype. Take a photo of your table, line it up with a map's grid, and approve the token moves it finds.
      </p>
      <div className="mt-6">
        <TableCamera mapId={typeof map === "string" ? map : undefined} />
      </div>
    </Shell>
  );
}
