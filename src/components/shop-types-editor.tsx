import { useState } from "react";
import { SearchSelect } from "@/components/search-select";
import { RemoveButton } from "@/components/quire-ui";
import { Button, TextInput } from "@/components/ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { CATEGORIES, labelOf } from "@/lib/quire/labels";
import {
  ITEM_CATEGORIES,
  nameListsOf,
  shopTypeAllows,
  type ShopType,
} from "@/lib/quire/generator-settings";
import type { ItemCategory } from "@/lib/quire/types";

const blank = (): ShopType => ({ id: crypto.randomUUID(), name: "", categories: [], itemIds: [] });

/**
 * Catalog → Shop types (owner, 2026-12-08): the campaign's own kinds of shop for the shop
 * generator. A type draws from chosen catalog categories plus hand-picked items (only items with
 * "Use in generators" ticked) and may name its shops and keepers from saved-name lists.
 */
export function ShopTypesPane() {
  const { shopTypes, saveShopTypes, catalog, lexicon } = useEconomy();
  const [draft, setDraft] = useState<ShopType | null>(null);
  const [error, setError] = useState("");
  const lists = nameListsOf(lexicon);

  async function store(rows: ShopType[]) {
    setError("");
    return saveShopTypes(rows);
  }

  return (
    <div className="mt-6">
      <h2 className="font-display text-2xl">Shop types</h2>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Your own kinds of shop for Market → Create a shop, such as a jungle outfitter or a temple
        reliquary. A type stocks from the catalog categories and items you choose. Items with
        &quot;Use in generators&quot; cleared are never stocked.
      </p>
      {!draft ? (
        <Button className="mt-4" onClick={() => setDraft(blank())}>
          New shop type
        </Button>
      ) : null}
      {draft ? (
        <ShopTypeForm
          key={draft.id}
          value={draft}
          lists={lists}
          catalog={catalog}
          error={error}
          onCancel={() => setDraft(null)}
          onSave={async (next) => {
            const exists = shopTypes.some((t) => t.id === next.id);
            const rows = exists ? shopTypes.map((t) => (t.id === next.id ? next : t)) : [...shopTypes, next];
            if (await store(rows)) setDraft(null);
          }}
        />
      ) : null}
      {shopTypes.length === 0 && !draft ? (
        <p className="mt-4 text-muted">No shop types yet. The built-in kinds are always there.</p>
      ) : null}
      <ul className="mt-4 divide-y divide-border border-y border-border" aria-label="Your shop types">
        {shopTypes.map((type) => {
          const count = catalog.filter((item) => shopTypeAllows(type, item)).length;
          return (
            <li key={type.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block">{type.name}</span>
                <span className="text-sm text-muted">
                  {[...type.categories.map((c) => labelOf(CATEGORIES, c)), type.itemIds.length ? `${type.itemIds.length} chosen item${type.itemIds.length === 1 ? "" : "s"}` : ""]
                    .filter(Boolean)
                    .join(", ")}
                  {` · ${count} catalog item${count === 1 ? "" : "s"} available`}
                  {type.shopNameList ? ` · shop names from ${type.shopNameList}` : ""}
                  {type.keeperNameList ? ` · keepers from ${type.keeperNameList}` : ""}
                </span>
              </span>
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => setDraft(type)} aria-label={`Edit ${type.name}`}>
                  Edit
                </Button>
                <RemoveButton
                  label="Remove"
                  title={`Remove the shop type ${type.name}?`}
                  body="Shops already created with it keep their stock; only the generator choice goes."
                  onRemove={() => void store(shopTypes.filter((t) => t.id !== type.id))}
                />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ShopTypeForm({
  value,
  lists,
  catalog,
  error,
  onCancel,
  onSave,
}: {
  value: ShopType;
  lists: string[];
  catalog: ReturnType<typeof useEconomy>["catalog"];
  error: string;
  onCancel: () => void;
  onSave: (next: ShopType) => Promise<void>;
}) {
  const [type, setType] = useState<ShopType>(value);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(error);
  const usable = catalog.filter((item) => item.generator !== false);
  const toggle = (category: ItemCategory) =>
    setType({
      ...type,
      categories: type.categories.includes(category)
        ? type.categories.filter((c) => c !== category)
        : [...type.categories, category],
    });
  const setList = (key: "shopNameList" | "keeperNameList", list: string) => {
    const next = { ...type };
    if (list) next[key] = list;
    else delete next[key];
    setType(next);
  };
  return (
    <form
      className="mt-4 flex flex-col gap-3 rounded-lg border border-border p-4"
      aria-label="Shop type editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!type.name.trim()) return setProblem("Give the shop type a name.");
        if (!type.categories.length && !type.itemIds.length)
          return setProblem("Choose at least one category or item.");
        setBusy(true);
        void onSave({ ...type, name: type.name.trim() }).finally(() => setBusy(false));
      }}
    >
      <label className="text-sm">
        Name
        <TextInput
          aria-label="Shop type name"
          maxLength={80}
          value={type.name}
          onChange={(event) => setType({ ...type, name: event.target.value })}
          placeholder="Jungle outfitter"
        />
      </label>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Catalog categories it stocks</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ITEM_CATEGORIES.map((category) => (
            <label key={category} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={type.categories.includes(category)}
                onChange={() => toggle(category)}
              />
              {labelOf(CATEGORIES, category)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="text-sm">
        <span className="font-medium">Items it may always stock</span>
        <SearchSelect
          aria-label="Add a catalog item to this shop type"
          value=""
          onValueChange={(id) =>
            id && !type.itemIds.includes(id) && setType({ ...type, itemIds: [...type.itemIds, id] })
          }
        >
          <option value="">Add an item from the catalog</option>
          {usable
            .filter((item) => !type.itemIds.includes(item.id))
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
        </SearchSelect>
        {type.itemIds.length ? (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Chosen items">
            {type.itemIds.map((id) => {
              const item = catalog.find((row) => row.id === id);
              return (
                <li key={id} className="loot-chip">
                  {item?.name ?? "Removed item"}
                  {item?.generator === false ? " (not in generators)" : ""}{" "}
                  <button
                    type="button"
                    aria-label={`Remove ${item?.name ?? "item"} from this shop type`}
                    onClick={() => setType({ ...type, itemIds: type.itemIds.filter((x) => x !== id) })}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">
          Shop names from
          <select
            aria-label="Shop names from"
            className="mt-1 min-h-11 w-full rounded-sm border border-border bg-subtle px-3 text-base text-fg"
            value={type.shopNameList ?? ""}
            onChange={(event) => setList("shopNameList", event.target.value)}
          >
            <option value="">All saved shop names</option>
            {lists.map((list) => (
              <option key={list} value={list}>
                {list}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Keeper names from
          <select
            aria-label="Keeper names from"
            className="mt-1 min-h-11 w-full rounded-sm border border-border bg-subtle px-3 text-base text-fg"
            value={type.keeperNameList ?? ""}
            onChange={(event) => setList("keeperNameList", event.target.value)}
          >
            <option value="">All saved person names</option>
            {lists.map((list) => (
              <option key={list} value={list}>
                {list}
              </option>
            ))}
          </select>
        </label>
      </div>
      {problem ? <p role="alert">{problem}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save shop type"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
