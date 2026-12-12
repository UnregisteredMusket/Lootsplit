import { useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { StockPages } from "@/components/shop-stock-manager";
import { Button } from "@/components/ui";
import { CATEGORIES, RARITIES } from "@/lib/quire/labels";
import type { StockLine } from "@/lib/quire/types";

const PAGE_SIZE = 25;

export const pill = (on: boolean) =>
  on
    ? "min-h-11 shrink-0 whitespace-nowrap rounded-full bg-lead px-3 text-bg"
    : "min-h-11 shrink-0 whitespace-nowrap rounded-full border border-lead/30 px-3";

/** The item category a stock line is listed under ("General" when the line has none). */
export function stockCategory(line: Pick<StockLine, "category">): string {
  return CATEGORIES.find((c) => c.value === line.category)?.label ?? "General";
}

export function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="shop-pills mt-2 flex gap-2 overflow-x-auto text-sm" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} className={pill(v === value)} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * A shop's inventory, grouped by item category: category pills, one search box, and the stock and
 * rarity filters behind a Filter button. The totals sit behind "Shop inventory totals". Used by the
 * counter (rows open the item) and by the DM's Shop inventory (rows open the editor).
 */
export function ShopStockGroups({
  lines,
  renderRow,
  tools,
}: {
  lines: StockLine[];
  renderRow: (line: StockLine) => ReactNode;
  /** DM buttons shown above the list (New item, Add from catalog). */
  tools?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "available" | "sold-out" | "unlimited">("all");
  const [rarity, setRarity] = useState("all");
  const [category, setCategory] = useState("all");
  const [filters, setFilters] = useState(false);
  const [totalsOpen, setTotalsOpen] = useState(false);
  const [page, setPage] = useState(0);
  const categories = useMemo(() => [...new Set(lines.map(stockCategory))].sort(), [lines]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return lines
      .filter(
        (line) =>
          (category === "all" || stockCategory(line) === category) &&
          (!needle || `${line.name} ${line.notes} ${stockCategory(line)}`.toLowerCase().includes(needle)) &&
          (rarity === "all" || line.rarity === rarity) &&
          (status === "all" ||
            (status === "sold-out"
              ? line.quantity === 0
              : status === "unlimited"
                ? line.quantity === null
                : line.quantity === null || line.quantity > 0)),
      )
      .sort((a, b) => stockCategory(a).localeCompare(stockCategory(b)) || a.name.localeCompare(b.name));
  }, [lines, query, rarity, status, category]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const shown = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const groups: Array<{ title: string; lines: StockLine[] }> = [];
  for (const line of shown) {
    const title = stockCategory(line);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.lines.push(line);
    else groups.push({ title, lines: [line] });
  }
  const totals = [
    ["Item types", lines.length],
    ["Units on hand", lines.reduce((n, line) => n + (line.quantity ?? 0), 0)],
    ["Unlimited lines", lines.filter((line) => line.quantity === null).length],
    ["Sold out", lines.filter((line) => line.quantity === 0).length],
  ] as const;
  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(0);
  };
  return (
    <section className="mt-3" aria-label="Shop inventory">
      <button type="button" className="price-why-toggle" aria-expanded={totalsOpen} onClick={() => setTotalsOpen(!totalsOpen)}>
        Shop inventory totals
      </button>
      {totalsOpen ? (
        <dl className="shop-totals mt-1" aria-label="Shop inventory totals">
          {totals.map(([label, value]) => (
            <div key={label} className="shop-total">
              <dt>{label}</dt>
              <dd className="tabular-nums">{value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {categories.length > 1 ? (
        <Pills
          label="Item category"
          value={category}
          onChange={reset(setCategory)}
          options={[["all", "All categories"], ...categories.map((c) => [c, c] as const)]}
        />
      ) : null}
      <div className="mt-3 flex items-center gap-2">
        <label className="relative block flex-1">
          <Search className="absolute left-4 top-3.5 size-5 text-faint" aria-hidden="true" />
          <span className="sr-only">Search shop inventory</span>
          <input
            value={query}
            onChange={(event) => reset(setQuery)(event.target.value)}
            placeholder="Search shop inventory"
            className="min-h-11 w-full rounded-xl border border-lead/30 bg-elevated pl-12 pr-3 text-base text-fg outline-none placeholder:text-faint"
          />
        </label>
        <Button variant="secondary" aria-expanded={filters} onClick={() => setFilters(!filters)}>
          Filter
        </Button>
      </div>
      {filters ? (
        <>
          <Pills
            label="Inventory stock filter"
            value={status}
            onChange={reset(setStatus)}
            options={[
              ["all", "All stock"],
              ["available", "In stock"],
              ["sold-out", "Sold out"],
              ["unlimited", "Unlimited"],
            ]}
          />
          <Pills
            label="Inventory rarity filter"
            value={rarity}
            onChange={reset(setRarity)}
            options={[["all", "All rarities"], ...RARITIES.map((r) => [r.value as string, r.label] as const)]}
          />
        </>
      ) : null}
      {tools}
      {filtered.length !== lines.length ? (
        <p className="mt-2 text-sm text-muted" role="status">
          {filtered.length} of {lines.length} item types match. All stock is retained across pages.
        </p>
      ) : null}
      {groups.map((group) => (
        <div key={group.title}>
          <h2 className="mt-4 text-sm font-medium text-muted">{group.title}</h2>
          <ul className="mt-1 divide-y divide-border border-y border-border" aria-label={group.title}>
            {group.lines.map(renderRow)}
          </ul>
        </div>
      ))}
      {filtered.length === 0 ? (
        <p className="mt-3 text-muted">{lines.length ? "No items match these filters." : "This shop has no items."}</p>
      ) : null}
      <StockPages page={currentPage} count={filtered.length} onChange={setPage} label="Shop inventory pages" />
    </section>
  );
}
