/**
 * Library → DM resource packs → Export this campaign (owner, 2026-12-08): the whole campaign as
 * resource packs (campaign-pack-export.ts), downloaded as one file. One pack downloads as a plain
 * resource pack; a larger campaign downloads as a bundle of parts that Import imports together.
 */
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "./ui";
import { useEconomy } from "@/lib/quire/economy-context";
import { economySnapshot } from "@/lib/quire/economy";
import { downloadJson } from "@/lib/quire/table";
import { getCampaigns, serverCampaigns, subscribeCampaigns } from "@/lib/quire/campaigns";
import { getCloudTable, getServerCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { encounterRequest } from "@/lib/encounters/client";
import { campaignExportName, campaignResourcePacks } from "@/lib/quire/campaign-pack-export";

type Row = { id: string; name: string; status: string; code: string };

export function CampaignExport() {
  const { catalog, lexicon, ready } = useEconomy();
  const { campaigns, activeId } = useSyncExternalStore(subscribeCampaigns, getCampaigns, serverCampaigns);
  const cloud = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const name = (campaigns.find((c) => c.id === activeId) ?? campaigns[0])?.name || "Campaign";
  const [busy, setBusy] = useState("");
  const run = async () => {
    setBusy("Reading the campaign…");
    try {
      const table = await economySnapshot();
      const missing: string[] = [];
      // Encounters live in their own store (this device's, or the shared campaign's on the server).
      const code = cloud.joined ? cloud.code : "device";
      const encounters: { id: string; name: string; status: string; body?: unknown }[] = [];
      try {
        const list = await encounterRequest<{ encounters: Row[] }>("encounters", { code });
        const rows = list.encounters.filter((e) => e.code === code);
        for (const [i, row] of rows.entries()) {
          setBusy(`Reading encounters (${i + 1} of ${rows.length})…`);
          try {
            const detail = await encounterRequest<{ body?: unknown }>("encounters/detail", { id: row.id });
            encounters.push({ ...row, body: detail.body });
          } catch {
            missing.push(`encounter ${row.name}`);
          }
        }
      } catch {
        missing.push("encounters (sign in or reconnect to read them)");
      }
      setBusy("Writing the packs…");
      const at = Date.now();
      const bundle = campaignResourcePacks({ name, exportedAt: at, table, catalog, lexicon, encounters, missing });
      const file = bundle.packs.length === 1 ? bundle.packs[0] : bundle;
      const saved = await downloadJson(campaignExportName(name, at), file);
      const entries = bundle.packs.reduce((n, p) => n + p.entries.length, 0);
      if (saved)
        toast.success(
          `${name} exported: ${entries} entries in ${bundle.packs.length} ${bundle.packs.length === 1 ? "pack" : "packs"}.${missing.length ? ` Not readable: ${missing.join("; ")}.` : ""}`,
        );
      else toast.info("Export cancelled.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The campaign could not be exported.");
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-2 border border-border rounded-sm p-3" aria-label="Export this campaign">
      <h3>Export this campaign</h3>
      <p className="text-sm text-muted">
        Downloads everything in this campaign as a resource pack: places, shops and their stock, NPCs, characters and funds with their
        holdings, catalog goods, name lists, quests, journal entries, sessions, all activity, maps, encounters and every other record,
        including what is hidden from players. Import it here or in another campaign (a large campaign comes as one file of several parts,
        imported together). Pictures are not included; Download backup in Settings keeps an exact copy for restoring.
      </p>
      <Button variant="secondary" disabled={!!busy || !ready} onClick={() => void run()}>
        {busy || "Export this campaign as a resource pack"}
      </Button>
    </div>
  );
}
