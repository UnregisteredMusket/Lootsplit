import { SearchSelect } from "@/components/search-select";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Dices } from "lucide-react";
import { toast } from "sonner";
import { composeShelf, shelfAllows, suggestedBuyRate, type RarityFlags } from "@/lib/quire/compose";
import { generatedName, nameListsOf, shopTypeCategory } from "@/lib/quire/generator-settings";
import { useEconomy } from "@/lib/quire/economy-context";
import { RARITIES, SHOP_KINDS, WEALTHS } from "@/lib/quire/labels";
import { formatCopper } from "@/lib/quire/money";
import { useDollarText, usePrefs } from "@/lib/quire/prefs";
import {
  randomPerson,
  randomPlace,
  randomShopTitle,
  rngFrom,
} from "@/lib/quire/names";
import type { ShopCategory, Wealth } from "@/lib/quire/types";
import { Button, Select, Slider, TextInput } from "@/components/ui";
import { cn } from "@/lib/cn";
import { StockPages } from "./shop-stock-manager";
import { LocationOptions } from "./market-locations";
import { MarketImageUpload } from "./market-image-upload";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { newShopDefaults, rarityAllowed, settlementMaxRarity } from "@/lib/quire/settlements";

export function ShopComposer() {
  const navigate = useNavigate();
  const { catalog, lexicon, realm, journal, openShelfOutcome, shopTypes } = useEconomy();
  const market = readMarketLocations(journal.market);
  const [locationId, setLocationId] = useState(market.currentLocationId ?? "");
  const [image, setImage] = useState<string>();
  const [imageBusy, setImageBusy] = useState(false);
  const { prefs, ready: prefsReady } = usePrefs();
  const dollars = useDollarText();
  const seeded = useRef(false);
  const shelfRef = useRef<HTMLHeadingElement>(null);
  const [shelfSeed, setShelfSeed] = useState(3);
  const [nameSeed, setNameSeed] = useState(11);
  const [baseCategory, setCategory] = useState<ShopCategory>("general");
  // Custom shop types and name lists (Catalog → Shop types / Names; owner, 2026-12-08).
  const [shopTypeId, setShopTypeId] = useState("");
  const [nameList, setNameList] = useState("");
  const shopType = shopTypes.find((type) => type.id === shopTypeId);
  const category: ShopCategory = shopType ? shopTypeCategory(shopType) : baseCategory;
  const nameLists = nameListsOf(lexicon);
  const listFor = (kind: "shop" | "person" | "place") =>
    nameList || (kind === "shop" ? shopType?.shopNameList : kind === "person" ? shopType?.keeperNameList : undefined);
  const [wealth, setWealth] = useState<Wealth>("modest");
  const [flags, setFlags] = useState<RarityFlags>({
    common: true,
    uncommon: true,
    rare: false,
    magic: false,
  });
  const [priceScale, setPriceScale] = useState(1);
  const [depth, setDepth] = useState(1);
  const [selection, setSelection] = useState<"suggested" | "count" | "all">("suggested");
  const [itemCount, setItemCount] = useState(50);
  const [quantityMode, setQuantityMode] = useState<"suggested" | "fixed" | "unlimited">(
    "suggested",
  );
  const [quantity, setQuantity] = useState(10);
  const [previewPage, setPreviewPage] = useState(0);
  const [sellRate, setSellRate] = useState(1);
  const [buyRate, setBuyRate] = useState(suggestedBuyRate("modest"));
  const [buyTouched, setBuyTouched] = useState(false);
  const [name, setName] = useState("Rope & Tallow");
  const [keeper, setKeeper] = useState("");
  const [place, setPlace] = useState("");
  const [busy, setBusy] = useState(false);
  const draft = JSON.stringify({
    locationId,
    image,
    name,
    keeper,
    place,
    category,
    wealth,
    flags,
    priceScale,
    depth,
    selection,
    itemCount,
    quantityMode,
    quantity,
    sellRate,
    buyRate,
    shelfSeed,
    shopTypeId,
    nameList,
  });
  const baseline = useRef<string | null>(null);
  if (seeded.current && baseline.current === null) baseline.current = draft;
  useDraftGuard(
    !busy && (imageBusy || (baseline.current !== null && draft !== baseline.current)),
    "shop configuration",
  );

  useEffect(() => {
    if (!prefsReady || seeded.current) return;
    seeded.current = true;
    setWealth(prefs.defaultWealth);
    setFlags({
      common: prefs.carryCommon,
      uncommon: prefs.carryUncommon,
      rare: prefs.carryRare,
      magic: prefs.carryMagic,
    });
    setPriceScale(prefs.defaultScale);
    setDepth(prefs.defaultDepth);
    setSellRate(prefs.defaultSell);
    setBuyRate(prefs.defaultBuy);
    setBuyTouched(Math.abs(prefs.defaultBuy - suggestedBuyRate(prefs.defaultWealth)) > 0.02);
    // Settlement tiers: the party's place sets the starting wealth when it has a profile.
    const place = newShopDefaults(journal, locationId);
    if (place) {
      setWealth(place.wealth);
      if (Math.abs(prefs.defaultBuy - suggestedBuyRate(prefs.defaultWealth)) <= 0.02) setBuyRate(place.buyRate);
    }
    // Only the first seeding; later location choices go through chooseLocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs, prefsReady]);
  // What a shop created here starts with (settlement tiers); recomputed as the location changes.
  const placeDefaults = newShopDefaults(journal, locationId || null);
  // Settlement limits (S2): generated stock stops at the place's rarest; hand-added stock never does.
  const rarityCap = settlementMaxRarity(journal, locationId || null);
  const maxRarity = rarityCap?.rarity;

  const lines = useMemo(() => {
    const rng = rngFrom(shelfSeed);
    return composeShelf(
      catalog,
      {
        category,
        wealth,
        flags,
        priceScale,
        depth,
        realm,
        selection,
        itemCount,
        ...(shopType ? { shopType } : {}),
        ...(maxRarity ? { maxRarity } : {}),
        ...(quantityMode === "suggested"
          ? {}
          : { quantity: quantityMode === "unlimited" ? null : quantity }),
      },
      rng,
    );
  }, [
    catalog,
    category,
    wealth,
    flags,
    priceScale,
    depth,
    realm,
    shelfSeed,
    selection,
    itemCount,
    quantityMode,
    quantity,
    maxRarity,
    shopType,
  ]);
  const available = catalog.filter(
    (item) =>
      flags[item.rarity] &&
      rarityAllowed(item.rarity, maxRarity) &&
      shelfAllows(item, { category, ...(shopType ? { shopType } : {}) }),
  ).length;
  const currentPreviewPage = Math.min(previewPage, Math.max(0, Math.ceil(lines.length / 25) - 1));

  const people = lexicon.filter((row) => row.kind === "person");
  const places = lexicon.filter(
    (row) =>
      row.kind === "place" ||
      row.kind === "region" ||
      row.kind === "country" ||
      row.kind === "continent",
  );
  const shopNames = lexicon.filter((row) => row.kind === "shop");

  function roll(kind: "shop" | "person" | "place") {
    const rng = rngFrom(nameSeed);
    if (kind === "shop")
      setName(generatedName(lexicon, "shop", listFor("shop"), () => randomShopTitle(category, place, rng), rng));
    if (kind === "person") setKeeper(generatedName(lexicon, "person", listFor("person"), randomPerson, rng));
    if (kind === "place") setPlace(generatedName(lexicon, "place", listFor("place"), randomPlace, rng));
    setNameSeed((current) => current + 1);
  }

  function shuffleShop() {
    const nextSeed = shelfSeed + 1;
    const rng = rngFrom(nextSeed + 97);
    const nextPlace = generatedName(lexicon, "place", listFor("place"), randomPlace, rng);
    const nextKeeper = generatedName(lexicon, "person", listFor("person"), randomPerson, rng);
    const nextName = generatedName(
      lexicon,
      "shop",
      listFor("shop"),
      () => randomShopTitle(category, nextPlace, rng),
      rng,
    );
    setShelfSeed(nextSeed);
    setPlace(nextPlace);
    setKeeper(nextKeeper);
    setName(nextName);
    shelfRef.current?.scrollIntoView({ block: "nearest" });
  }

  function chooseWealth(next: Wealth) {
    setWealth(next);
    if (!buyTouched) setBuyRate(suggestedBuyRate(next));
  }

  /** A new location: its settlement profile (if any) sets the wealth; nothing else changes. */
  function chooseLocation(next: string) {
    setLocationId(next);
    const place = newShopDefaults(journal, next || null);
    if (place) chooseWealth(place.wealth);
  }

  async function open() {
    if (lines.length === 0) {
      toast("Nothing matched. Turn a rarity on, or add items to the catalog.");
      return;
    }
    setBusy(true);
    try {
      const result = await openShelfOutcome({
        ...(locationId ? { locationId } : {}),
        ...(image ? { image } : {}),
        name,
        keeper,
        place,
        notes: "",
        sellRate,
        buyRate,
        wealth,
        category,
        priceScale,
        lines,
        // Settlement tiers: the place's starting merchant purse and refill, if the DM set them.
        ...(placeDefaults?.merchantPurse !== undefined ? { merchantPurse: placeDefaults.merchantPurse } : {}),
        ...(placeDefaults?.merchantPurseRefill !== undefined
          ? { merchantPurseRefill: placeDefaults.merchantPurseRefill }
          : {}),
      });
      toast.success(
        result.status === "pending"
          ? "Shop accepted as pending. Submit your turn or check sync before repeating it."
          : "Shop opened.",
      );
      void navigate({ to: "/shop/$shopId", params: { shopId: result.id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The shop could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-border p-4 lg:mt-0">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-2xl tracking-tight">Create a shop</h2>
        <Button variant="secondary" onClick={shuffleShop} aria-label="Shuffle the shop">
          <Dices className="size-4" />
          Shuffle
        </Button>
      </div>
      <p className="mt-2 text-sm text-muted">
        Built from the catalog. Shuffle picks a new name, owner, location, and stock.
      </p>
      <div className="mt-4 flex flex-col gap-4">
        <NamedField
          label="Shop"
          value={name}
          onChange={setName}
          onRoll={() => roll("shop")}
          rollLabel="Random shop name"
        />
        {shopNames.length > 0 ? (
          <SearchSelect
            aria-label="Saved shop names"
            value=""
            onValueChange={(selectedValue) => selectedValue && setName(selectedValue)}
          >
            <option value="">Saved shop names</option>
            {shopNames.map((row) => (
              <option key={row.id} value={row.name}>
                {row.name}
              </option>
            ))}
          </SearchSelect>
        ) : null}
        <label className="text-sm">
          Shop availability
          <SearchSelect
            aria-label="New shop availability"
            value={locationId}
            onValueChange={(selectedValue) => chooseLocation(selectedValue)}
          >
            <option value="">Campaignwide · available everywhere</option>
            {LocationOptions({ market: market })}
          </SearchSelect>
          {placeDefaults ? (
            <span className="mt-1 block text-muted" data-testid="settlement-shop-defaults">
              {placeDefaults.source}: new shops here start at{" "}
              {WEALTHS.find((w) => w.value === placeDefaults.wealth)?.label ?? placeDefaults.wealth} wealth
              {placeDefaults.merchantPurse !== undefined
                ? `, with a merchant purse of ${formatCopper(placeDefaults.merchantPurse)}${placeDefaults.merchantPurseRefill !== undefined ? ` (refills to ${formatCopper(placeDefaults.merchantPurseRefill)})` : ""}`
                : ""}
              . Change the wealth here and the purse later under the shop&apos;s Edit; shops already open keep
              their own settings.
            </span>
          ) : null}
        </label>
        <MarketImageUpload
          label="New shop image"
          value={image}
          onChange={setImage}
          onBusyChange={setImageBusy}
        />
        {shopTypes.length > 0 ? (
          <label className="text-sm">
            Your shop type
            <Select
              aria-label="Your shop type"
              className="mt-1"
              value={shopTypeId}
              onChange={(event) => setShopTypeId(event.target.value)}
            >
              <option value="">None: use the built-in type below</option>
              {shopTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </Select>
            <span className="mt-1 block text-muted">Edit your shop types in Catalog → Shop types.</span>
          </label>
        ) : null}
        {!shopType ? (
          <Choice label="Type of shop" value={baseCategory} options={SHOP_KINDS} onChange={setCategory} />
        ) : null}
        {nameLists.length > 0 ? (
          <label className="text-sm">
            Names from
            <Select
              aria-label="Names from"
              className="mt-1"
              value={nameList}
              onChange={(event) => setNameList(event.target.value)}
            >
              <option value="">
                {shopType?.shopNameList || shopType?.keeperNameList
                  ? "The shop type's name lists"
                  : "All saved names and the built-in generator"}
              </option>
              {nameLists.map((list) => (
                <option key={list} value={list}>
                  {list}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <Choice label="Wealth" value={wealth} options={WEALTHS} onChange={chooseWealth} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What it carries</legend>
          <div className="grid grid-cols-2 gap-2">
            {RARITIES.map((rarity) => {
              const capped = !rarityAllowed(rarity.value, maxRarity);
              return (
                <label
                  key={rarity.value}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-sm border border-border px-3 text-sm",
                    capped && "text-muted",
                  )}
                >
                  <input
                    type="checkbox"
                    className="size-6 accent-accent"
                    checked={flags[rarity.value] && !capped}
                    disabled={capped}
                    onChange={() =>
                      setFlags((current) => ({ ...current, [rarity.value]: !current[rarity.value] }))
                    }
                  />
                  {rarity.label}
                </label>
              );
            })}
          </div>
          {rarityCap ? (
            <p className="mt-1 text-sm text-muted" data-testid="settlement-rarity-cap">
              {rarityCap.source}: generated stock here goes up to{" "}
              {RARITIES.find((r) => r.value === rarityCap.rarity)?.label.toLowerCase() ?? rarityCap.rarity}. Add rarer
              items by hand after opening the shop, or change the cap under Manage regions, cities, towns and areas.
            </p>
          ) : null}
        </fieldset>
        <Slider
          label="Base price multiplier"
          min={0.5}
          max={2.5}
          step={0.05}
          value={priceScale}
          onChange={setPriceScale}
          display={`${Math.round(priceScale * 100)}%`}
        />
        <label className="text-sm font-medium">
          Item variety
          <Select
            aria-label="Item variety"
            className="mt-1"
            value={selection}
            onChange={(event) => setSelection(event.target.value as typeof selection)}
          >
            <option value="suggested">Suggested assortment</option>
            <option value="count">Choose number of item types</option>
            <option value="all">Every matching catalog item</option>
          </Select>
        </label>
        {selection === "count" ? (
          <label className="text-sm">
            Number of item types
            <TextInput
              type="number"
              min="1"
              step="1"
              aria-label="Number of item types"
              value={itemCount}
              onChange={(event) =>
                setItemCount(
                  Math.max(1, Math.min(10000, Math.floor(Number(event.target.value) || 1))),
                )
              }
            />
          </label>
        ) : null}
        <p className="text-sm text-muted">
          {lines.length} item types selected from {available} matching catalog items
          {shopType ? ` (${shopType.name})` : ". Choose Mixed market to include every shop category"}. Items
          with &quot;Use in generators&quot; cleared in the catalog are left out.
        </p>
        <label className="text-sm font-medium">
          Stock quantities
          <Select
            aria-label="Stock quantities"
            className="mt-1"
            value={quantityMode}
            onChange={(event) => setQuantityMode(event.target.value as typeof quantityMode)}
          >
            <option value="suggested">Suggested units per item</option>
            <option value="fixed">Set units per item</option>
            <option value="unlimited">Unlimited stock</option>
          </Select>
        </label>
        {quantityMode === "suggested" ? (
          <Slider
            label="Suggested quantity level"
            min={0.4}
            max={1.6}
            step={0.1}
            value={depth}
            onChange={setDepth}
            display={depth < 0.7 ? "Low" : depth > 1.2 ? "High" : "Standard"}
          />
        ) : null}
        {quantityMode === "fixed" ? (
          <label className="text-sm">
            Units per item
            <TextInput
              type="number"
              min="0"
              step="1"
              aria-label="Units per item"
              value={quantity}
              onChange={(event) =>
                setQuantity(
                  Math.max(0, Math.min(100000, Math.floor(Number(event.target.value) || 0))),
                )
              }
            />
            <span className="mt-1 block text-muted">Services remain unlimited.</span>
          </label>
        ) : null}
        <Slider
          label="Sells at"
          min={0.5}
          max={2}
          step={0.05}
          value={sellRate}
          onChange={setSellRate}
          display={`${Math.round(sellRate * 100)}%`}
        />
        <Slider
          label="Buys at"
          min={0.1}
          max={1}
          step={0.05}
          value={buyRate}
          onChange={(value) => {
            setBuyTouched(true);
            setBuyRate(value);
          }}
          display={`${Math.round(buyRate * 100)}%`}
        />
        <NamedField
          label="Shopkeeper"
          value={keeper}
          onChange={setKeeper}
          onRoll={() => roll("person")}
          rollLabel="Random keeper"
          placeholder="NPC"
        />
        {people.length > 0 ? (
          <SearchSelect
            aria-label="Saved people"
            value=""
            onValueChange={(selectedValue) => selectedValue && setKeeper(selectedValue)}
          >
            <option value="">Assign a saved person</option>
            {people.map((row) => (
              <option key={row.id} value={row.name}>
                {row.name}
              </option>
            ))}
          </SearchSelect>
        ) : null}
        <NamedField
          label="Shop location"
          value={place}
          onChange={setPlace}
          onRoll={() => roll("place")}
          rollLabel="Random place"
          placeholder="Shop location"
        />
        {places.length > 0 ? (
          <SearchSelect
            aria-label="Saved places"
            value=""
            onValueChange={(selectedValue) => selectedValue && setPlace(selectedValue)}
          >
            <option value="">Use a saved place</option>
            {places.map((row) => (
              <option key={row.id} value={row.name}>
                {row.name}
              </option>
            ))}
          </SearchSelect>
        ) : null}
      </div>
      <h3 ref={shelfRef} className="mt-6 font-display text-xl tracking-tight">
        Stock · {lines.length}
      </h3>
      {lines.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          No items match. Check the catalog, or turn a rarity on.
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {lines.slice(currentPreviewPage * 25, (currentPreviewPage + 1) * 25).map((line) => (
          <li
            key={`${line.name}-${line.rarity}`}
            className="flex items-baseline justify-between gap-3 py-2"
          >
            <span className="min-w-0">
              <span className="block truncate">{line.name}</span>
              <span className="text-sm text-muted">
                {line.rarity}
                {line.quantity === null ? " · always" : ` · ${line.quantity} on hand`}
              </span>
            </span>
            <span className="shrink-0 text-right text-sm tabular-nums">
              {formatCopper(Math.round(line.copper * sellRate))}
              {dollars(Math.round(line.copper * sellRate)) ? (
                <span className="block text-xs text-muted">
                  {dollars(Math.round(line.copper * sellRate))}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <StockPages
        page={currentPreviewPage}
        count={lines.length}
        onChange={setPreviewPage}
        label="Stock preview pages"
      />
      <Button
        className="mt-4"
        disabled={busy || imageBusy || lines.length === 0}
        onClick={() => void open()}
      >
        Open this shop
      </Button>
    </section>
  );
}

function NamedField({
  label,
  value,
  onChange,
  onRoll,
  rollLabel,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onRoll: () => void;
  rollLabel: string;
  placeholder?: string;
}) {
  return (
    <div>
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <div className="flex gap-2">
        <TextInput
          aria-label={label}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          variant="secondary"
          className="shrink-0 px-3"
          aria-label={rollLabel}
          onClick={onRoll}
        >
          <Dices className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={label}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                "min-h-11 rounded-sm border px-2 text-sm motion-colors",
                selected ? "border-fg bg-fg text-bg" : "border-border text-fg",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
