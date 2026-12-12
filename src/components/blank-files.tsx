/**
 * Library › Library tools › Blank files (DM; owner, 2026-12-11: "a blank file generator that
 * generates a blank document with the right header and formatting so the user can import it as an
 * index after filling out the information"). Made on this device from blank-files.ts; nothing is
 * stored. "Start from this campaign" lists the names already here so only the gaps are filled.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { readMarketLocations, type MarketLocations } from "@/lib/quire/shop-locations";
import { questsOf } from "@/lib/quire/quests";
import { downloadText } from "@/lib/quire/table";
import { blankCommodities, blankIndexWorkbook, blankQuestList, INDEX_COLUMNS, INDEX_SHEETS, type CampaignNames, type IndexSheet } from "@/lib/quire/blank-files";

type Kind = "index" | "quests" | "commodities";
const KINDS: readonly (readonly [Kind, string, string])[] = [
  ["index", "Index workbook (.xlsx)", "A sheet each for places, NPCs, shops and quests, with a Read me, drop-down lists and the headings the import reads."],
  ["quests", "Quest list (.csv)", "One quest per row, with the headings the Quests import reads."],
  ["commodities", "Commodity list (.csv)", "Trade goods for Trade exchanges, prices in copper."],
];
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function pathOf(market: MarketLocations, id: string | null | undefined): string {
  const names: string[] = [];
  const seen = new Set<string>();
  for (let at = id ? market.locations.find((l) => l.id === id) : undefined; at && !seen.has(at.id); at = market.locations.find((l) => l.id === at!.parentId)) {
    seen.add(at.id);
    names.unshift(at.name);
  }
  return names.join(" › ");
}

async function saveBytes(filename: string, bytes: Uint8Array): Promise<boolean> {
  if (import.meta.env.VITE_MOBILE === "true") {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    const { saveBinaryFile } = await import("@/lib/mobile/files");
    return saveBinaryFile(filename, binary);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: XLSX }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return true;
}

export function BlankFiles() {
  const economy = useEconomy();
  const [kind, setKind] = useState<Kind>("index");
  const [sheets, setSheets] = useState<Set<IndexSheet>>(new Set(INDEX_SHEETS));
  const [start, setStart] = useState(false);
  const [busy, setBusy] = useState(false);

  const names = (): CampaignNames => {
    const market = readMarketLocations(economy.journal?.market);
    const kindName = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);
    return {
      Places: market.locations.map((l) => [l.name, kindName(l.kind), pathOf(market, l.parentId)]),
      NPCs: (economy.journal?.world?.npcs ?? []).map((n) => [n.name, pathOf(market, n.locationId)]),
      Shops: economy.shops.map((s) => [s.name, s.locationId ? pathOf(market, s.locationId) : s.place, s.keeper]),
      Quests: questsOf({ journal: economy.journal })
        .filter((q) => !q.archived)
        .map((q) => [q.title]),
    };
  };

  const download = async () => {
    setBusy(true);
    try {
      let saved: boolean;
      if (kind === "index") {
        saved = await saveBytes(start ? "Lootsplitter index - this campaign.xlsx" : "Lootsplitter index - blank.xlsx", blankIndexWorkbook([...sheets], start ? names() : {}));
      } else if (kind === "quests") saved = await downloadText("Lootsplitter quests - blank.csv", blankQuestList(), "text/csv");
      else saved = await downloadText("Lootsplitter commodities - blank.csv", blankCommodities(), "text/csv");
      if (saved) toast.success("Saved. Fill it in, then bring it back with Import files.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The file could not be made.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6 space-y-3" aria-label="Blank files" id="blank-files">
      <h2>Blank files</h2>
      <p className="text-sm text-muted">
        Start a file the import reads without errors: the right headings, in the right order, with notes on what each column takes. Fill it in a
        spreadsheet app, then use Import files above.
      </p>
      <fieldset className="space-y-1 text-sm">
        <legend className="font-medium">File</legend>
        {KINDS.map(([k, label, about]) => (
          <label key={k} className="flex items-start gap-2">
            <input type="radio" name="blank-file-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
            <span>
              <span className="block">{label}</span>
              <small className="block text-muted">{about}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {kind === "index" && (
        <>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium">Sheets</legend>
            {INDEX_SHEETS.map((s) => (
              <label key={s} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={sheets.has(s)}
                  onChange={(e) => {
                    const next = new Set(sheets);
                    if (e.target.checked) next.add(s);
                    else next.delete(s);
                    setSheets(next);
                  }}
                />
                <span>
                  <span className="block">{s}</span>
                  <small className="block text-muted break-words">{INDEX_COLUMNS[s].map((c) => c.name).slice(0, 6).join(" · ")}{INDEX_COLUMNS[s].length > 6 ? " …" : ""}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} />
            <span>
              <span className="block">Start from this campaign</span>
              <small className="block text-muted">Lists the places, NPCs, shops and quests already here, so you only fill in what is missing.</small>
            </span>
          </label>
        </>
      )}
      <Button disabled={busy || (kind === "index" && !sheets.size)} onClick={() => void download()}>
        {kind === "index" ? "Download .xlsx" : "Download .csv"}
      </Button>
    </section>
  );
}
