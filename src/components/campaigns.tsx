import { useEconomy } from "@/lib/quire/economy-context";
import { getCloudWatch } from "@/lib/quire/cloud-turn";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  campaignDeletionFailed,
  createCampaign,
  deleteCampaign,
  getCampaigns,
  renameCampaign,
  serverCampaigns,
  subscribeCampaigns,
  switchCampaign,
} from "@/lib/quire/campaigns";
import { useSeat } from "@/lib/quire/seat";
import { byRecent, lastOpenedLabel, readCampaignRecents } from "@/lib/quire/campaign-recents";
import { Button, Confirm, Fold, TextInput } from "@/components/ui";

/** Device campaigns. `heading={false}` where the surrounding dialog or card already names it. */
export function Campaigns({ heading = true }: { heading?: boolean }) {
  const seat = useSeat();
  const { download } = useEconomy();
  const [busy, setBusy] = useState(false);
  const { campaigns, activeId } = useSyncExternalStore(
    subscribeCampaigns,
    getCampaigns,
    serverCampaigns,
  );
  const active = campaigns.find((campaign) => campaign.id === activeId) ?? campaigns[0];
  const [draft, setDraft] = useState<string | null>(null);
  const [nextName, setNextName] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  // Last-opened times on this device (design D10); read when the list renders.
  const [recents] = useState(readCampaignRecents);
  if (!active) return null;

  if (seat.role === "player") {
    return (
      <section className="mt-6 rounded-lg border border-border p-4">
        <h2 className="font-display text-2xl tracking-tight">Campaign</h2>
        <p className="mt-2 text-sm text-muted">
          This browser opened a player link. You cannot create, rename, open, or delete campaigns.
          Only the DM can manage campaigns.
        </p>
      </section>
    );
  }

  const name = draft ?? active.name;

  return (
    <section className="mt-6 rounded-lg border border-border p-4">
      {heading ? <h2 className="font-display text-2xl tracking-tight">Campaigns</h2> : null}
      <p className={heading ? "mt-2 text-sm text-muted" : "text-sm text-muted"}>
        Each campaign has its own shops, money, catalog, names, and PDFs. The app uses the one that
        is open.
      </p>
      <label className="mt-4 block text-sm text-muted">
        Open campaign
        <TextInput
          className="mt-1"
          aria-label="Campaign name"
          value={name}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (draft !== null && draft.trim() && draft.trim() !== active.name)
              renameCampaign(active.id, draft);
            setDraft(null);
          }}
        />
        <span className="mt-1 block text-xs">
          Players in shared rooms see this name. Rename it in Local play; a room you host takes
          the new name the next time you open it.
        </span>
      </label>
      {campaigns.length > 1 ? (
        <>
          <h3 className="mt-4 text-sm font-semibold text-muted">Recent campaigns</h3>
          <ul
            className="campaign-recents mt-1 divide-y divide-border border-y border-border"
            aria-label="Recent campaigns"
          >
            {byRecent(
              campaigns.filter((campaign) => campaign.id !== active.id),
              recents,
            ).map((campaign) => {
              const opened = lastOpenedLabel(recents.campaigns[campaign.id]?.openedAt);
              const session = recents.campaigns[campaign.id]?.session;
              return (
                <li key={campaign.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{campaign.name}</span>
                    <small className="text-xs text-muted">
                      {opened ?? "Not opened on this device yet"}
                      {opened && session ? ` · Session ${session}` : ""}
                    </small>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    <Button variant="secondary" onClick={() => switchCampaign(campaign.id)}>
                      Open
                    </Button>
                    <Button variant="danger" onClick={() => setRemoving(campaign.id)}>
                      Remove
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => void download().catch((e) => toast.error(e.message))}
        >
          Export current campaign
        </Button>
      </div>
      {busy ? (
        <p role="status" className="mt-3 text-muted">
          Deleting from this device… Close other Lootsplitter tabs if this is waiting. The campaign
          remains listed until storage deletion succeeds.
        </p>
      ) : campaignDeletionFailed() ? (
        <p role="alert" className="mt-3 text-muted">
          An earlier campaign deletion could not finish. It will retry when Lootsplitter is
          reloaded. Close other Lootsplitter tabs first if it keeps failing.
        </p>
      ) : null}
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          createCampaign(nextName);
          setNextName("");
          toast.success("New campaign opened. The others are still saved on this device.");
        }}
      >
        <TextInput
          aria-label="New campaign name"
          placeholder="Campaign name"
          value={nextName}
          onChange={(event) => setNextName(event.target.value)}
        />
        <Button type="submit" variant="secondary">
          New campaign
        </Button>
      </form>
      <p className="mt-2 text-sm text-muted">
        Choose a name you’ll recognize on an invitation. A new campaign starts with its own party,
        funds and history.
      </p>
      {/* Destructive actions sit apart from Export and New campaign (design audit D7). */}
      <Fold title="Danger zone" hint="Delete the open campaign from this device.">
        <p className="mb-3 text-sm text-muted">
          Export a copy first if you want to keep it. Device backups and other campaigns remain.
        </p>
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            if (getCloudWatch().joined) {
              toast.error(
                "Leave or end the room in Multiplayer before deleting this device’s campaign.",
              );
              return;
            }
            setRemoving(active.id);
          }}
        >
          Delete current campaign
        </Button>
      </Fold>
      <Confirm
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={
          removing === active.id
            ? `Delete ${active.name} from this device?`
            : "Remove this campaign?"
        }
        body={`Export a backup${removing === active.id ? ` of ${active.name}` : ""} first if you want to keep this device copy. Deleting it removes the local campaign: its shops, money, catalog and PDFs on this device. Device backups and other campaigns remain. This doesn’t delete a hosted room or another player’s data. Deleting the last campaign opens a new campaign.`}
        confirmLabel={removing === active.id ? "Delete device copy" : "Remove campaign"}
        onConfirm={() => {
          const id = removing;
          setRemoving(null);
          if (!id) return;
          setBusy(true);
          void deleteCampaign(id)
            .catch((error: unknown) =>
              toast.error(
                error instanceof Error ? error.message : "That campaign could not be removed.",
              ),
            )
            .finally(() => setBusy(false));
        }}
      />
    </section>
  );
}
