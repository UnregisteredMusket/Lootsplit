import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { MarketHome } from "@/components/market/market-home";
import { MarketSettings } from "@/components/market/market-settings";
import { Shell } from "@/components/shell";
import "@/components/shop-counter.css";
import { useSeat } from "@/lib/quire/seat";

export const Route = createFileRoute("/market")({
  validateSearch: (search: Record<string, unknown>): { book: string; view?: "settings" } => ({
    book: typeof search.book === "string" ? search.book : "",
    ...(search.view === "settings" ? { view: "settings" as const } : {}),
  }),
  component: MarketPage,
});

/** Links written before Market settings existed still land on the tool they name. */
const SETTINGS_ANCHORS = new Set(["shop-lists", "market-locations"]);

function MarketPage() {
  const { book, view } = Route.useSearch();
  const navigate = useNavigate();
  const hash = useRouterState({ select: (s) => s.location.hash });
  const dm = useSeat().role === "dm";
  // Market settings is the DM's; a book's "send prices to a shop" link and old anchors open it.
  const settings = dm && (view === "settings" || !!book || SETTINGS_ANCHORS.has(hash));
  return (
    <Shell>
      {settings ? (
        <MarketSettings book={book} onBack={() => void navigate({ to: "/market", search: { book: "" } })} />
      ) : (
        <MarketHome onSettings={() => void navigate({ to: "/market", search: { book: "", view: "settings" } })} />
      )}
    </Shell>
  );
}
