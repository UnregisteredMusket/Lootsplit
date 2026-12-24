import { publicPageHead } from "@/lib/deployment/public-urls.mjs";
import { createFileRoute } from "@tanstack/react-router";
import { ItemsPage } from "@/components/website/items";
import { PUBLIC_ITEMS } from "@/lib/website/public-items";
// Public item look-up: every SRD item with its book price. Item pages are at /items/$item.
export const Route = createFileRoute("/items/")({
  head: () => publicPageHead("/items"),
  component: () => <ItemsPage items={PUBLIC_ITEMS} />,
});
