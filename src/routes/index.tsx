import { useEffect } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { PlayerHome } from "@/components/player-home";
import { TestResetButton } from "@/components/test-mode";
import { createFileRoute } from "@tanstack/react-router";
import { DmDesk } from "@/components/control-panel/desk";
import { HomeBoard } from "@/components/home-board";
import { HomeSheet } from "@/components/home-sheet";
import { Shell } from "@/components/shell";
import { useSeat } from "@/lib/quire/seat";
import { usePrefs } from "@/lib/quire/prefs";
import { compassLayout } from "@/lib/quire/compass-prefs";
import { useDesktopLayout } from "@/lib/quire/use-desktop";
import { DmCompassHome, PlayerCompassHome } from "@/components/compass/home";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => ({
    view:
      search.view === "sheet"
        ? ("sheet" as const)
        : search.view === "overview"
          ? ("overview" as const)
          : ("home" as const),
  }),
  component: Home,
});

function Home() {
  const seat = useSeat();
  const { view } = Route.useSearch();
  const navigate=useNavigate(),hash=useRouterState({select:s=>s.location.hash});
  useEffect(()=>{const feature=({journal:"journal",review:seat.role === "dm" ? "review" : "bank","review-inbox":seat.role === "dm" ? "review" : "bank","campaign-finance":"downtime","campaign-operations":"properties"} as Record<string,string>)[hash];if(feature)void navigate({to:"/features/$feature",params:{feature},search:{from:"/?view=overview",code:undefined},replace:true});},[hash,navigate,seat.role]);
  // The compass Home (claude/compass-home-design.md); off is Classic UI mode, a device setting.
  // Desktop is always Classic UI (compassLayout, owner 2026-12-11), as in a browser that says it is a computer (2026-12-12).
  const { prefs, ready } = usePrefs();
  const desktop = useDesktopLayout();
  const compass = compassLayout(prefs, desktop);
  // This device's choice between the compass and Classic UI mode is read first, so the other
  // layout never flashes.
  if (!ready) return <Shell><p className="mt-6 text-muted" role="status">Loading…</p></Shell>;
  if (seat.role === "player" && view !== "overview") {
    return (
      <Shell>
        {view === "sheet" ? <HomeSheet /> : compass ? <PlayerCompassHome /> : <PlayerHome />}
      </Shell>
    );
  }
  return <Shell><TestResetButton />{seat.role === "player" ? <HomeBoard /> : compass && view === "home" ? <DmCompassHome /> : <DmDesk />}</Shell>;
}
