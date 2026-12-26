import { createFileRoute, notFound } from "@tanstack/react-router";
import { ItemPage } from "@/components/website/items";
import { bookPrice } from "@/lib/website/item-economy";
import { loadSrdSection } from "@/lib/quire/srd-reference";
import { loadPublicItem } from "@/lib/website/public-item-detail";
/** The site's name follows the title while the whole still fits a search result's line. */
const brand = (title: string) => (title.length <= 50 ? `${title} \u00b7 Lootsplitter` : title);
// One item of the public look-up. An unknown name is a real 404 (and noindex).
export const Route = createFileRoute("/items/$item")({
  loader: async ({ params }) => {
    const detail = await loadPublicItem(params.item, loadSrdSection);
    if (!detail) throw notFound();
    return detail;
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ name: "robots", content: "noindex" }] };
    const { item } = loaderData;
    const price = bookPrice(item);
    const rarity = item.rarity ? `${item.rarity.replace(/\b\w/g, (c) => c.toUpperCase())}, ` : "";
    return {
      meta: [
        { title: brand(item.copper ? `${item.name} price (5E): ${rarity}${price}` : `${item.name} (5E): ${rarity}${price.toLowerCase()}`) },
        {
          name: "description",
          content: item.copper
            ? `${item.name} costs ${price} in 5E. See what a shop would charge in your world: shop wealth, season, war, shortage and what 1 gp is worth.`
            : `${item.name} in 5E: ${item.group}${item.rarity ? `, ${item.rarity}` : ""}. The System Reference Document gives it no single price.`,
        },
      ],
    };
  },
  component: function ItemRoute() {
    return <ItemPage detail={Route.useLoaderData()} />;
  },
});
