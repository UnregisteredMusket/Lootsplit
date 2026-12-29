// The public item look-up (owner, 2026-12-24): look an item up, see its book price, then price
// it for your own world with the app's own "Price modifiers". Visitors get a service without
// opening the app; every page leads into the campaign manager.
import { AppLink } from "@/components/app-link";
import { Kicker, PageHero } from "./parts";
import { Website } from "./site";
import { WEALTHS } from "@/lib/quire/labels";
import { SEASON_NAMES } from "@/lib/quire/scale";
import { formatCopper } from "@/lib/quire/money";
import { DEFAULT_ECONOMY, bookPrice, itemKind, priceBasis, priceText, searchItems, simulate, type EconomySettings } from "@/lib/website/item-economy";
import { LEVELS, inflationHint, inflationName, levelName } from "@/lib/website/economy-levels";
import { weightText } from "@/lib/website/item-facts.mjs";
import { SRD_CREDIT, descriptionBlocks, emphasisRuns, type ItemSource, type PublicItemDetail } from "@/lib/website/public-item-detail";
import type { PublicItem } from "@/lib/website/public-items";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

const title = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase());
type Slim = Pick<PublicItem, "slug" | "name" | "group" | "rarity" | "copper" | "basis" | "facts" | "weight" | "attune">;
/**
 * The quick facts a row of a list shows under an item's name (owner, 2026-12-29: "easy to find …
 * for each item on the list"): a magic item's rarity and attunement, a weapon's damage and
 * properties, an armour's Armor Class, and the weight.
 */
const rowFacts = (item: Pick<PublicItem, "rarity" | "facts" | "weight" | "attune">) =>
  [item.rarity && title(item.rarity), item.attune && "Requires attunement", item.facts, item.weight ? weightText(item.weight) : ""].filter(Boolean).join(" · ");

/**
 * The look-up box. The item index (about 1,200 names) is fetched when the box is first used, so
 * the home page does not carry it. Results are app links, as the navigation rule asks.
 */
export function ItemLookup({ items, label = "Item name", autoFocus = false }: { items?: readonly Slim[]; label?: string; autoFocus?: boolean }) {
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<readonly Slim[] | undefined>(items);
  const [failed, setFailed] = useState(false);
  const id = useId();
  const load = () => {
    if (loaded || failed) return;
    import("@/lib/website/public-items").then((m) => setLoaded(m.PUBLIC_ITEMS), () => setFailed(true));
  };
  const results = useMemo(() => (loaded ? searchItems(loaded, query, 8) : []), [loaded, query]);
  const typed = query.trim().length >= 2;
  return (
    <div className="ls-item-lookup">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" value={query} autoFocus={autoFocus} autoComplete="off" placeholder="Longsword, Bag of Holding, rope…"
        onFocus={load} onChange={(e) => { load(); setQuery(e.target.value); }} aria-describedby={`${id}-status`} />
      <p id={`${id}-status`} className="ls-item-status" role="status">
        {failed ? "Item prices didn’t load. Check your connection and try again." : !typed ? "Enter at least two letters. Try rope." : !loaded ? "Loading the item list…" : results.length === 1 ? `1 item matches “${query.trim()}”.` : results.length ? `${results.length === 8 ? "The first 8 items" : `${results.length} items`} match “${query.trim()}”. Choose a result to see its price in your world.` : "No match in the 5E rules list. Try a shorter name or browse all items."}
      </p>
      {results.length > 0 && (
        <ul className="ls-item-results">
          {results.map((item) => (
            <li key={item.slug}>
              <AppLink href={`/items/${item.slug}`}><b>{item.name}</b><span>{[itemKind(item), item.facts, item.weight ? weightText(item.weight) : ""].filter(Boolean).join(" · ")}</span><em>{bookPrice(item)}</em></AppLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The home page's section: the look-up box with one line on what it does. */
export function ItemLookupSection() {
  return (
    <section className="ls-paper ls-section ls-section-tight" aria-labelledby="item-lookup">
      {/* The working look-up sits right under its heading, phones included (copy concept). */}
      <div className="ls-wrap ls-measure ls-stack ls-item-home">
        <Kicker ornament>No account needed</Kicker>
        <h2 id="item-lookup" className="ls-display">Look up <em>5E item prices</em></h2>
        <div className="ls-card ls-card-raised"><ItemLookup /></div>
        <p>
          The book price for 50 feet of rope is 1 gp for hemp and 10 gp for silk. Pick an item to see how a shortage could
          change its price in your town.
        </p>
        <p><AppLink href="/items">Browse 5E item prices →</AppLink></p>
      </div>
    </section>
  );
}

/** /items: the look-up and every item by kind. */
export function ItemsPage({ items }: { items: readonly PublicItem[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, PublicItem[]>();
    for (const item of items) { const key = `${item.magic ? "Magic items" : "Equipment"}: ${item.group || "Other"}`; (map.get(key) ?? map.set(key, []).get(key)!).push(item); }
    // The categories people come for lead; the rest follow by name.
    const place = (name: string) => { const at = CATEGORY_ORDER.indexOf(name.replace(/^.*: /, "")); return at < 0 ? CATEGORY_ORDER.length : at; };
    return [...map].sort(([a], [b]) => place(a) - place(b) || a.localeCompare(b));
  }, [items]);
  // Which categories are open. An address that names one (/items#kind-equipment-weapon) opens it.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (name: string, on: boolean) => setOpen((old) => { if (old.has(name) === on) return old; const next = new Set(old); if (on) next.add(name); else next.delete(name); return next; });
  useEffect(() => {
    const openNamed = () => {
      const named = groups.find(([name]) => `#${groupId(name)}` === location.hash)?.[0];
      if (!named) return;
      toggle(named, true);
      // Opened after the page was laid out: bring its heading into view.
      requestAnimationFrame(() => document.getElementById(groupId(named))?.scrollIntoView({ block: "start" }));
    };
    openNamed();
    addEventListener("hashchange", openNamed);
    return () => removeEventListener("hashchange", openNamed);
  }, [groups]);
  return (
    <Website>
      <PageHero kicker="No account needed" title="Look up" accent="5E item prices">
        <p className="ls-lead ls-measure">
          Check an item’s book price, then see what a merchant might charge in your town. You can change the season, the
          shop’s wealth or the supply of goods without signing in.
        </p>
      </PageHero>
      <section className="ls-paper ls-section ls-section-tight" aria-label="Look up an item">
        <div className="ls-wrap ls-stack ls-gap-lg">
          <div className="ls-card ls-card-raised ls-item-lookup-wide"><ItemLookup items={items} /></div>
          <div className="ls-card">
            <h2>Hemp or silk?</h2>
            <p>
              Fifty feet of hempen rope costs 1 gp by the book. The same length of silk rope costs 10 gp. Open either one to
              try the shop settings.
            </p>
            <p>
              <AppLink href="/items/rope-hempen-50-feet">Hempen rope, 50 feet</AppLink> ·{" "}
              <AppLink href="/items/rope-silk-50-feet">Silk rope, 50 feet</AppLink>
            </p>
          </div>
          <p className="ls-fine">Choose a category to open its list. Magic items have their own headings.</p>
          {/* Every category is on the page, folded, so the page is a list of categories and not
              of 1,200 items; a row says the item's quick facts under its name. */}
          <nav className="ls-item-groups" aria-label="Browse by category">
            {(["Equipment", "Magic items"] as const).map((family) => (
              <section key={family} aria-labelledby={groupId(family)}>
                <h2 id={groupId(family)}>{family}</h2>
                {groups.filter(([name]) => name.startsWith(`${family}: `)).map(([name, list]) => (
                  <details key={name} className="ls-item-group" open={open.has(name)} onToggle={(e) => toggle(name, e.currentTarget.open)}>
                    <summary><h3 id={groupId(name)} aria-label={name}>{name.slice(family.length + 2)}</h3> <span>{list.length === 1 ? "1 item" : `${list.length} items`}</span></summary>
                    <ul>
                      {list.map((item) => (
                        <li key={item.slug}>
                          <AppLink href={`/items/${item.slug}`}>{item.name}</AppLink> <span>{bookPrice(item)}</span>
                          {rowFacts(item) && <small>{rowFacts(item)}</small>}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </section>
            ))}
          </nav>
          <ItemCredits editions={["5.2", "5.1"]} />
        </div>
      </section>
      <ItemsCallToAction />
    </Website>
  );
}
const groupId = (name: string) => `kind-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
/** The order categories are listed in under Equipment and under Magic items. */
const CATEGORY_ORDER = ["Weapon", "Armor", "Shield", "Adventuring Gear", "Tools", "Ammunition", "Equipment Pack", "Mount", "Land Vehicle", "Waterborne Vehicle", "Trade Good", "Poison", "Potion", "Wondrous Item", "Ring", "Rod", "Staff", "Wand", "Scroll", "Spellcasting Focus"];

function ItemsCallToAction() {
  return (
    <section className="ls-ink ls-section ls-section-tight" aria-labelledby="items-campaign">
      <div className="ls-wrap ls-stack ls-center">
        <h2 id="items-campaign" className="ls-display">Use these price rules <em>in a campaign</em></h2>
        <p className="ls-lead ls-measure">
          Set the local conditions for your campaign’s shops, then change them when the party reaches the next town.
        </p>
        <div className="ls-cta-row">
          <AppLink className="ls-btn ls-btn-gold" href="/">Open Lootsplitter</AppLink>
          <AppLink className="ls-btn ls-btn-ghost" href="/features#markets">Explore shops and trade</AppLink>
        </div>
      </div>
    </section>
  );
}

function ItemCredits({ editions }: { editions: ("5.1" | "5.2")[] }) {
  return (
    <p className="ls-item-credit">
      {editions.map((v) => SRD_CREDIT[v]).join(" ")}{" "}
      Item text comes through <a href="https://open5e.com">Open5e</a>, formatting adapted. Shop prices are Lootsplitter's own estimate, not part of the SRD. <AppLink href="/resources">All credits</AppLink>.
    </p>
  );
}

function Rich({ text }: { text: string }) {
  return <>{emphasisRuns(text).map(([part, bold], i) => (bold ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>))}</>;
}
function Description({ text }: { text: string }) {
  return (
    <div className="ls-item-text">
      {descriptionBlocks(text).map((block, i) =>
        block.kind === "p" ? <p key={i}><Rich text={block.text} /></p>
        : block.kind === "list" ? <ul key={i}>{block.items.map((item, j) => <li key={j}><Rich text={item} /></li>)}</ul>
        : <div key={i} className="ls-item-table"><table><thead><tr>{block.head.map((h, j) => <th key={j} scope="col">{h}</th>)}</tr></thead><tbody>{block.rows.map((row, j) => <tr key={j}>{row.map((c, k) => <td key={k}><Rich text={c} /></td>)}</tr>)}</tbody></table></div>,
      )}
    </div>
  );
}

function Slider({ label, low, high, value, min, max, step, display, hint, onChange }: { label: string; low: string; high: string; value: number; min: number; max: number; step: number; display?: string; hint?: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="ls-item-slider">
      <label htmlFor={id}>{label}{display && <output htmlFor={id}>{display}</output>}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={display} onChange={(e) => onChange(Number(e.target.value))} />
      <div aria-hidden="true"><span>{low}</span><span>{high}</span></div>
      {hint && <p className="ls-fine">{hint}</p>}
    </div>
  );
}
function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset className="ls-item-choice">
      <legend>{label}</legend>
      <div>{options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
    </fieldset>
  );
}
const SEASONS = SEASON_NAMES.map((label, value) => ({ value, label }));

/** "Price it for your world": the app's price modifiers on one item. */
/** The modifiers a visitor chose follow them from item to item on this device (nothing is sent anywhere). */
function useEconomy() {
  const [s, setS] = useState<EconomySettings>(DEFAULT_ECONOMY);
  useEffect(() => { try { const saved = JSON.parse(sessionStorage.getItem("lootsplit.items.economy.v2") ?? "null"); if (saved && typeof saved === "object") setS({ ...DEFAULT_ECONOMY, ...saved }); } catch { /* defaults */ } }, []);
  useEffect(() => { try { sessionStorage.setItem("lootsplit.items.economy.v2", JSON.stringify(s)); } catch { /* not kept */ } }, [s]);
  return [s, setS] as const;
}

export function ItemEconomy({ item, s, setS }: { item: PublicItem; s: EconomySettings; setS: (next: EconomySettings | ((old: EconomySettings) => EconomySettings)) => void }) {
  const set = <K extends keyof EconomySettings>(key: K, value: EconomySettings[K]) => setS((old) => ({ ...old, [key]: value }));
  const sim = simulate(item, s);
  if (!sim) return null;
  const now = priceText(sim.copper, s.gpDollars), top = Math.max(...sim.seasons.map((x) => x.copper));
  const changed = JSON.stringify(s) !== JSON.stringify(DEFAULT_ECONOMY);
  return (
    <section className="ls-paper ls-section ls-section-tight" aria-labelledby="item-economy">
      <div className="ls-wrap ls-stack ls-gap-lg">
        <div className="ls-stack">
          <Kicker ornament>Price modifiers</Kicker>
          <h2 id="item-economy" className="ls-display">What changes <em>the price?</em></h2>
          <p className="ls-lead ls-measure">Choose the shop’s wealth and adjust local conditions. The quote updates as you change the settings. Reset the modifiers to see the starting price again.</p>
        </div>
        <div className="ls-item-sim">
          <form className="ls-card ls-item-controls" onSubmit={(e) => e.preventDefault()} aria-label="Price modifiers">
            <fieldset className="ls-item-group-box">
              <legend><span>The shop</span><output>{WEALTHS.find((w) => w.value === s.wealth)?.label}{s.blackMarket ? " · black market" : ""}</output></legend>
              <Choice label="Shop wealth" options={WEALTHS} value={s.wealth} onChange={(v) => set("wealth", v)} />
              <label className="ls-item-check"><input type="checkbox" checked={s.blackMarket} onChange={(e) => set("blackMarket", e.target.checked)} /> Sold on the black market</label>
            </fieldset>
            <fieldset className="ls-item-group-box">
              <legend><span>The world</span><output>{SEASON_NAMES[s.season]}</output></legend>
              <Choice label="Season" options={SEASONS} value={s.season} onChange={(v) => set("season", v)} />
              <Slider label="Shortage" low={LEVELS.shortage[0]!} high={LEVELS.shortage[8]!} min={0} max={2} step={0.25} value={s.shortage} display={levelName("shortage", s.shortage)} onChange={(v) => set("shortage", v)} />
              <Slider label="War" low={LEVELS.war[0]!} high={LEVELS.war[8]!} min={0} max={2} step={0.25} value={s.war} display={levelName("war", s.war)} onChange={(v) => set("war", v)} />
              <Slider label="Plague" low={LEVELS.plague[0]!} high={LEVELS.plague[8]!} min={0} max={2} step={0.25} value={s.plague} display={levelName("plague", s.plague)} onChange={(v) => set("plague", v)} />
              <Slider label="Roads and trade" low={LEVELS.roads[0]!} high="Trade hub" min={0} max={2} step={0.25} value={s.roads} display={levelName("roads", s.roads)} onChange={(v) => set("roads", v)} />
              <Slider label="Rare goods markup" low="Ignored" high="Extreme" min={0} max={2} step={0.25} value={s.scarcity} display={levelName("scarcity", s.scarcity)} hint="How much more uncommon, rare and magic items cost than common ones." onChange={(v) => set("scarcity", v)} />
              <Slider label="Inflation" low="Deflation" high="Hyperinflation" min={0.5} max={2.5} step={0.05} value={s.inflation} display={inflationName(s.inflation)} hint={inflationHint(s.inflation)} onChange={(v) => set("inflation", v)} />
            </fieldset>
            <fieldset className="ls-item-group-box">
              <legend><span>What is a gold piece worth here?</span><output>{`1 gp = $${Math.round(s.gpDollars).toLocaleString("en-US")}`}</output></legend>
              <Slider label="What is 1 gp worth?" low="$25" high="$2,000" min={25} max={2000} step={25} value={s.gpDollars} display={`$${Math.round(s.gpDollars).toLocaleString("en-US")}`} onChange={(v) => set("gpDollars", v)} />
              <p className="ls-fine">Set a dollar value for 1 gp to compare purchasing power. The starting value is $100. Turn on repricing only if you also want the coin prices to change.</p>
              <label className="ls-item-check"><input type="checkbox" checked={s.keepRealValue} onChange={(e) => set("keepRealValue", e.target.checked)} /> Re-price in gold so the item keeps its real value (list prices assume 1 gp is $100)</label>
            </fieldset>
            <button type="button" className="ls-btn ls-btn-ink ls-btn-small" disabled={!changed} onClick={() => setS(DEFAULT_ECONOMY)}>Reset the modifiers</button>
          </form>
          <div className="ls-stack ls-item-out" aria-live="polite">
            <div className="ls-card ls-card-raised ls-item-price">
              <p className="ls-sc">You pay</p>
              <p className="ls-item-big">{now.coins}</p>
              <p>You pay {now.coins} at this shop. The shop pays you {formatCopper(sim.buysCopper)} if you sell one.</p>
              <p>About {now.dollars} at ${Math.round(s.gpDollars).toLocaleString("en-US")} to the gold piece.</p>
            </div>
            <div className="ls-card">
              <h3>Why this price?</h3>
              <p>Start with the book price. The rows below show how each setting changes the shop’s final price. Lootsplitter estimates the shop price. It isn’t a rule from the book.</p>
              <dl className="ls-item-why">
                {sim.lines.map((line) => <div key={line.label}><dt>{line.label}</dt><dd>{line.text}</dd></div>)}
                <div className="ls-item-why-total"><dt>Shop price</dt><dd>{now.coins}</dd></div>
              </dl>
            </div>
            <div className="ls-card">
              <h3>Same shop, different seasons</h3>
              <p>The only setting that changes is the season.</p>
              <ol className="ls-item-seasons">
                {sim.seasons.map((x) => (
                  <li key={x.name} aria-current={x.current ? "true" : undefined}>
                    <span>{x.name}</span>
                    <i aria-hidden="true"><b style={{ width: `${Math.max(4, Math.round((x.copper / top) * 100))}%` }} /></i>
                    <em>{formatCopper(x.copper)}</em>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One book's quick facts as a list of rows; `extra` rows (the price) follow the book's own. */
function Facts({ source, extra = [] }: { source?: ItemSource; extra?: [string, ReactNode][] }) {
  const rows: [string, ReactNode][] = [...(source?.facts ?? []).map((f): [string, ReactNode] => [f.label, f.value]), ...extra];
  return <dl className="ls-item-facts">{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** /items/<name>: one item. */
export function ItemPage({ detail }: { detail: PublicItemDetail }) {
  const { item, sources } = detail;
  const lead = sources[0];
  const [s, setS] = useEconomy();
  const sim = simulate(item, s);
  const price: [string, ReactNode][] = [
    ["Book price", <>{bookPrice(item)}{item.other ? ` (${formatCopper(item.other)} in SRD ${sources[1]?.edition ?? "5.1"})` : ""}</>],
  ];
  // The line under the name says what the item is ("Martial ranged weapon"); the index's own
  // word stands in when no book row was read.
  const type = lead?.type || itemKind(item);
  return (
    <Website>
      <PageHero kicker={lead?.book ?? "5E rules"} title={item.name}>
        {/* What it is and its numbers first (owner, 2026-12-29: quick facts "at the top of the
            page, such as their damage die"), then what it costs. */}
        <p className="ls-item-type">{type}</p>
        {item.facts && <p className="ls-item-key">{item.facts}</p>}
        {sim ? (
          <dl className="ls-item-tiles">
            <div><dt>Book price</dt><dd className="ls-item-hero-price">{bookPrice(item)}</dd></div>
            <div className="is-shop"><dt>You pay at this shop</dt><dd aria-live="polite">{formatCopper(sim.copper)}</dd></div>
          </dl>
        ) : (
          <p className="ls-item-hero-price">{bookPrice(item)}</p>
        )}
        <p className="ls-lead ls-measure">{priceBasis(item)}{item.basis === "rarity" ? " Halve it for an item that is used up." : ""}</p>
        <p className="ls-item-ways"><AppLink href="/items">← All item prices</AppLink>{sim && <a href="#item-economy">What changes the price? ↓</a>}</p>
      </PageHero>
      <section className="ls-paper ls-section ls-section-tight" aria-labelledby="item-facts">
        <div className="ls-wrap ls-item-about">
          <div className="ls-card ls-card-raised ls-item-card">
            <h2 id="item-facts">Item details</h2>
            <p className="ls-item-type">{type}</p>
            <Facts source={lead} extra={price} />
            <p className="ls-fine">Rules from {sources.map((x) => x.book).join(" and ")}. <AppLink href="/resources">Sources and licenses</AppLink></p>
          </div>
          <div className="ls-stack">
            {sources.map((source, i) => (
              <article key={source.edition} className="ls-stack">
                <h2>{i === 0 ? "Description" : `In SRD ${source.edition}`} <small>{source.book}</small></h2>
                {/* The other book's own numbers, where they differ (a 5.1 Lance deals 1d12). */}
                {i > 0 && JSON.stringify([source.type, source.facts]).toLowerCase() !== JSON.stringify([lead?.type, lead?.facts]).toLowerCase() && (
                  <div className="ls-item-other"><p className="ls-item-type">{source.type}</p><Facts source={source} /></div>
                )}
                {source.description ? <Description text={source.description} /> : <p>The SRD lists this item without a description.</p>}
              </article>
            ))}
          </div>
        </div>
      </section>
      <ItemEconomy item={item} s={s} setS={setS} />
      <section className="ls-paper ls-section ls-section-tight" aria-label="Sources">
        <div className="ls-wrap ls-stack">
          <div className="ls-card ls-item-lookup-wide"><ItemLookup label="Look up another item" /><p className="ls-fine">Enter two or more letters, or go back to the <AppLink href="/items">item list</AppLink>.</p></div>
          <ItemCredits editions={[...new Set(sources.map((s) => s.edition))]} />
        </div>
      </section>
      <ItemsCallToAction />
    </Website>
  );
}
