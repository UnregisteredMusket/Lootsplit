import { SavedTick } from "@/components/saved-tick";
import { SearchSelect } from "@/components/search-select";
import { FantasyIcon } from "@/components/fantasy-icon";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { Dices } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Open5eBrowser } from "@/components/open5e-browser";
import { NameGenerator } from "@/components/name-generator";
import { BookHarvest } from "@/components/book-harvest";
import { RemoveButton } from "@/components/quire-ui";
import { Shell } from "@/components/shell";
import { Button, Segmented, TextInput } from "@/components/ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { CATEGORIES, LEXEME_KINDS, RARITIES, labelOf } from "@/lib/quire/labels";
import { formatCopper, parsePrice } from "@/lib/quire/money";
import { useDollarText, usePrefs } from "@/lib/quire/prefs";
import { useSeat } from "@/lib/quire/seat";
import { useReferenceAccess } from "@/lib/quire/use-reference-access";
import { randomPerson, randomPlace, randomShopTitle } from "@/lib/quire/names";
import type { CatalogItem, ItemCategory, ItemRarity, LexemeKind } from "@/lib/quire/types";
import { nameListsOf, usableInGenerators } from "@/lib/quire/generator-settings";
import { ShopTypesPane } from "@/components/shop-types-editor";

export const Route = createFileRoute("/catalog")({
  component: CatalogPage,
});

type Pane = "goods" | "types" | "names" | "book" | "open5e";

function CatalogPage() {
  const seat = useSeat();
  const lookup = useReferenceAccess(),
    access = lookup.access();
  const [pane, setPane] = useState<Pane>(seat.role === "player" ? "open5e" : "goods");
  const locationSearch = useRouterState({ select: (state) => state.location.searchStr });
  useEffect(() => {
    const p = new URLSearchParams(locationSearch).get("pane");
    if (["goods", "types", "names", "book", "open5e"].includes(p || "")) setPane(p as Pane);
  }, [locationSearch]);
  const dm = seat.role === "dm";
  const activePane = !dm && (pane === "goods" || pane === "book" || pane === "types") ? "open5e" : pane;
  return (
    <Shell>
      <h1 className="font-display text-4xl tracking-tight">Catalog</h1>
      <p className="mt-2 max-w-prose text-sm text-muted">
        {dm
          ? "Your item collection, open rules, and names for your world. Review the item name, source and price before sending it to a shop."
          : "Searchable, read-only references for your adventure."}
      </p>
      {!dm && !access.allowed ? (
        <p role="status" className="mt-4">
          {access.reason}
        </p>
      ) : (
        <>
          <div className="mt-4">
            <Segmented
              label="Catalog section"
              value={activePane}
              onChange={setPane}
              options={[
                ...(dm ? [{ value: "goods" as Pane, label: "Items" }] : []),
                ...(dm ? [{ value: "types" as Pane, label: "Shop types" }] : []),
                { value: "open5e", label: "Open5e" },
                { value: "names", label: "Names" },
                ...(dm ? [{ value: "book" as Pane, label: "Book" }] : []),
              ]}
            />
          </div>
          {activePane === "goods" && dm ? <GoodsPane /> : null}
          {activePane === "types" && dm ? <ShopTypesPane /> : null}
          {activePane === "names" ? (
            dm ? (
              <NamesPane />
            ) : (
              <div className="mt-6">
                <NameGenerator />
              </div>
            )
          ) : null}
          {activePane === "open5e" ? <Open5eBrowser /> : null}
          {activePane === "book" && dm ? <BookHarvest /> : null}
        </>
      )}
    </Shell>
  );
}

function GoodsPane() {
  const { ready, catalog, saveGood, deleteGood, addGoods, invent, restoreGoods } = useEconomy();
  // The "Saved" tick beside the price that was just saved (design D9).
  const [savedId, setSavedId] = useState<string | null>(null);
  const savedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(savedTimer.current), []);
  const { prefs, ready: prefsReady } = usePrefs();
  const dollars = useDollarText();
  const seeded = useRef(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ItemCategory | "all">("all");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [rarity, setRarity] = useState<ItemRarity>("common");
  const [kind, setKind] = useState<ItemCategory>("general");
  const [forGenerators, setForGenerators] = useState(true);
  const [inventCategory, setInventCategory] = useState<ItemCategory>("general");
  const [count, setCount] = useState(4);
  const [flags, setFlags] = useState({
    common: true,
    uncommon: false,
    rare: false,
    magic: false,
  });

  useEffect(() => {
    if (!prefsReady || seeded.current) return;
    seeded.current = true;
    setFlags({
      common: prefs.carryCommon,
      uncommon: prefs.carryUncommon,
      rare: prefs.carryRare,
      magic: prefs.carryMagic,
    });
    setCount(prefs.inventCount);
  }, [prefs, prefsReady]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!needle) return true;
      return item.name.toLowerCase().includes(needle);
    });
  }, [catalog, query, category]);

  function add(event: FormEvent) {
    event.preventDefault();
    const copper = parsePrice(price);
    if (!name.trim() || copper === null) return;
    const item: CatalogItem = {
      id: crypto.randomUUID(),
      name: name.trim(),
      category: kind,
      rarity,
      baseCopper: copper,
      notes: "",
      origin: "hand",
      service: false,
      ...(forGenerators ? {} : { generator: false as const }),
    };
    // Fields clear only once the item is saved; an error keeps them for a retry.
    void addGoods([item]).then(
      (added) => {
        if (added > 0) {
          setName("");
          setPrice("");
        }
      },
      (error: unknown) =>
        toast.error(error instanceof Error ? error.message : "That item could not be added."),
    );
  }

  return (
    <div className="mt-6">
      {!ready ? <p className="text-muted">Opening the catalog…</p> : null}
      <form className="flex flex-col gap-2" onSubmit={add}>
        <TextInput
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New item"
          aria-label="New item"
        />
        <div className="grid grid-cols-2 gap-2">
          <TextInput
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="List price, 2 gp"
            aria-label="List price"
          />
          <SearchSelect
            aria-label="Category"
            value={kind}
            onValueChange={(selectedValue) => setKind(selectedValue as ItemCategory)}
          >
            {CATEGORIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SearchSelect>
        </div>
        <SearchSelect
          aria-label="Rarity"
          value={rarity}
          onValueChange={(selectedValue) => setRarity(selectedValue as ItemRarity)}
        >
          {RARITIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SearchSelect>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={forGenerators}
            onChange={(event) => setForGenerators(event.target.checked)}
          />
          Use in generators (shops and other generated drafts may include it)
        </label>
        <Button type="submit" variant="secondary">
          Add to the catalog
        </Button>
      </form>
      {/* Folded so the item list starts near the top on phones (UI audit C1, 2026-12-09). */}
      <details className="catalog-generate mt-6 rounded-lg border border-border p-4">
        <summary>
          <h2 className="font-display text-2xl tracking-tight">Generate items</h2>
          <p className="mt-1 text-sm text-muted">
            Generated items with list prices. No PDF required.
          </p>
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <SearchSelect
            aria-label="Generated category"
            value={inventCategory}
            onValueChange={(selectedValue) => setInventCategory(selectedValue as ItemCategory)}
          >
            {CATEGORIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SearchSelect>
          <div className="grid grid-cols-2 gap-2">
            {RARITIES.map((option) => (
              <label key={option.value} className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={flags[option.value]}
                  onChange={() =>
                    setFlags((current) => ({
                      ...current,
                      [option.value]: !current[option.value],
                    }))
                  }
                />
                {option.label}
              </label>
            ))}
          </div>
          <label className="text-sm text-muted">
            How many
            <input
              inputMode="numeric"
              value={count}
              onChange={(event) =>
                setCount(Math.min(12, Math.max(1, Math.floor(Number(event.target.value) || 1))))
              }
              className="mt-1 min-h-11 w-full rounded-sm border border-border bg-subtle px-3 text-base text-fg"
            />
          </label>
          <Button onClick={() => void invent(inventCategory, flags, count)}>Generate</Button>
        </div>
      </details>
      <div className="mt-6 grid gap-2 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <TextInput
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find an item"
          aria-label="Find an item"
        />
        <SearchSelect
          aria-label="Filter category"
          value={category}
          onValueChange={(selectedValue) => setCategory(selectedValue as ItemCategory | "all")}
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SearchSelect>
      </div>
      <p className="mt-3 text-sm text-muted">{shown.length} shown</p>
      <ul className="mt-2 border-y border-border lg:grid lg:grid-cols-2 lg:gap-x-8 lg:border-y-0">
        {shown.map((item) => (
          <li key={item.id} className="border-b border-border py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">
                <span className="block">
                  <FantasyIcon entry={item} className="fantasy-inline" />
                  {item.name}
                </span>
                <span className="text-sm text-muted">
                  <FantasyIcon
                    entry={{ category: item.category }}
                    categoryOnly
                    size={20}
                    className="fantasy-inline"
                  />
                  {labelOf(CATEGORIES, item.category)} · {item.rarity}
                  {dollars(item.baseCopper) ? ` · ${dollars(item.baseCopper)}` : ""}
                  {item.origin === "pdf"
                    ? " · from a book"
                    : item.origin === "open5e"
                      ? " · Open5e"
                      : ""}
                </span>
              </span>
            </div>
            {item.origin === "open5e" ? (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer min-h-8 text-muted">
                  Description & source
                </summary>
                <p className="whitespace-pre-wrap break-words">{item.notes}</p>
              </details>
            ) : null}
            <div className="mt-2 flex items-center gap-2">
              <TextInput
                aria-label={`List price of ${item.name}`}
                defaultValue={formatCopper(item.baseCopper)}
                key={`${item.id}-${item.baseCopper}`}
                onBlur={(event) => {
                  const copper = parsePrice(event.target.value);
                  if (copper !== null && copper !== item.baseCopper)
                    void saveGood({ ...item, baseCopper: copper }).then((ok) => {
                      if (!ok) return;
                      setSavedId(item.id);
                      window.clearTimeout(savedTimer.current);
                      savedTimer.current = window.setTimeout(() => setSavedId(null), 2500);
                    });
                }}
              />
              <label className="flex min-h-11 shrink-0 items-center gap-1 text-sm" title="Use in generators">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  aria-label={`Use ${item.name} in generators`}
                  checked={usableInGenerators(item)}
                  onChange={(event) => {
                    const { generator: _generator, ...rest } = item;
                    void saveGood(event.target.checked ? rest : { ...rest, generator: false });
                  }}
                />
                Generators
              </label>
              {savedId === item.id ? <SavedTick saved /> : null}
              <RemoveButton
                className="shrink-0"
                label="Remove"
                title={`Remove ${item.name}?`}
                body="This removes it from the catalog. Shops that already stock it keep it until you edit them."
                onRemove={() => void deleteGood(item.id)}
              />
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="mt-4 text-sm text-muted" onClick={() => void restoreGoods()}>
        Restore starter items
      </button>
    </div>
  );
}

function NamesPane() {
  const { lexicon, addNames, deleteName, renameNameList, removeNameList } = useEconomy();
  const [kind, setKind] = useState<LexemeKind | "all">("all");
  const [listFilter, setListFilter] = useState("");
  const [name, setName] = useState("");
  const [addKind, setAddKind] = useState<LexemeKind>("person");
  const [list, setList] = useState("");
  const [many, setMany] = useState("");
  const [renaming, setRenaming] = useState("");
  const lists = nameListsOf(lexicon);
  const shown = lexicon.filter(
    (row) =>
      (kind === "all" || row.kind === kind) &&
      (listFilter === "" || (listFilter === NO_LIST ? !row.list : row.list === listFilter)),
  );
  const listed = list.trim() ? { list: list.trim().slice(0, 60) } : {};

  function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    void addNames([{ name: name.trim(), kind: addKind, bookId: "", notes: "", ...listed }]).then(() =>
      setName(""),
    );
  }

  function saveMany() {
    const rows = many
      .split(/\r?\n/)
      .map((line) => line.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 2000)
      .map((line) => ({ name: line, kind: addKind, bookId: "", notes: "", ...listed }));
    if (!rows.length) return;
    void addNames(rows).then((added) => {
      toast.success(`Saved ${added} name${added === 1 ? "" : "s"}${listed.list ? ` to ${listed.list}` : ""}.`);
      setMany("");
    });
  }

  function roll() {
    if (addKind === "person") setName(randomPerson());
    else if (addKind === "shop") setName(randomShopTitle("mixed", "", Math.random));
    else setName(randomPlace());
  }

  return (
    <div className="mt-6">
      <NameGenerator />
      <h2 className="mb-3 font-display text-2xl">Saved names</h2>
      <p className="mb-3 text-sm text-muted">
        Generators use these names. Put names in a name list (for a culture, a city or a campaign)
        and a generator can draw from just that list.
      </p>
      <form className="flex flex-col gap-2" onSubmit={save}>
        <div className="flex gap-2">
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            aria-label="Name"
          />
          <Button
            type="button"
            variant="secondary"
            className="shrink-0 px-3"
            aria-label="Randomize name"
            onClick={roll}
          >
            <Dices className="size-4" />
          </Button>
        </div>
        <SearchSelect
          aria-label="Name kind"
          value={addKind}
          onValueChange={(selectedValue) => setAddKind(selectedValue as LexemeKind)}
        >
          {LEXEME_KINDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SearchSelect>
        <TextInput
          value={list}
          onChange={(event) => setList(event.target.value)}
          placeholder="Name list (optional), e.g. Jungle villages"
          aria-label="Name list"
          list="name-list-options"
          maxLength={60}
        />
        <datalist id="name-list-options">
          {lists.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        <Button type="submit" variant="secondary">
          Save name
        </Button>
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer">Add many names at once</summary>
          <textarea
            aria-label="Names, one per line"
            className="mt-2 min-h-32 w-full rounded-sm border border-border bg-subtle p-3 text-base text-fg"
            placeholder={"One name per line\nThey are saved as the kind and list above"}
            value={many}
            onChange={(event) => setMany(event.target.value)}
          />
          <Button type="button" variant="secondary" className="mt-2" onClick={saveMany}>
            Save these names
          </Button>
        </details>
      </form>
      {lists.length > 0 ? (
        <section className="mt-6" aria-label="Name lists">
          <h3 className="font-display text-xl">Name lists</h3>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {lists.map((option) => {
              const count = lexicon.filter((row) => row.list === option).length;
              return (
                <li key={option} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  {renaming === option ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const next = String(new FormData(event.currentTarget).get("to") ?? "");
                        void renameNameList(option, next).then(() => setRenaming(""));
                      }}
                    >
                      <TextInput name="to" defaultValue={option} aria-label={`New name for ${option}`} maxLength={60} />
                      <Button type="submit" variant="secondary">
                        Rename
                      </Button>
                    </form>
                  ) : (
                    <span>
                      {option} <span className="text-sm text-muted">({count})</span>
                    </span>
                  )}
                  <span className="flex gap-2">
                    {renaming !== option ? (
                      <Button variant="secondary" onClick={() => setRenaming(option)}>
                        Rename
                      </Button>
                    ) : null}
                    <RemoveButton
                      label="Remove list"
                      title={`Remove the name list ${option}?`}
                      body={`Its ${count} saved name${count === 1 ? "" : "s"} are removed too. Shops and NPCs already named from it keep their names.`}
                      onRemove={() => void removeNameList(option)}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        <SearchSelect
          aria-label="Filter names"
          value={kind}
          onValueChange={(selectedValue) => setKind(selectedValue as LexemeKind | "all")}
        >
          <option value="all">All kinds</option>
          {LEXEME_KINDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SearchSelect>
        <SearchSelect
          aria-label="Filter by name list"
          value={listFilter}
          onValueChange={(selectedValue) => setListFilter(selectedValue)}
        >
          <option value="">All name lists</option>
          <option value={NO_LIST}>Not in a list</option>
          {lists.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SearchSelect>
      </div>
      {shown.length === 0 ? (
        <p className="mt-4 text-muted">
          No names yet. Use the dice button, or import them from a PDF.
        </p>
      ) : null}
      <ul className="mt-3 divide-y divide-border border-y border-border">
        {shown.map((row) => (
          <li key={row.id} className="flex items-baseline justify-between gap-3 py-3">
            <span>
              <span className="block">{row.name}</span>
              <span className="text-sm text-muted">
                {labelOf(LEXEME_KINDS, row.kind)}
                {row.list ? ` · ${row.list}` : ""}
              </span>
            </span>
            <RemoveButton
              label="Remove"
              title={`Remove ${row.name}?`}
              body="The name is removed from the list. Shops that already use it are not renamed."
              onRemove={() => void deleteName(row.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

const NO_LIST = "\u0000none";
