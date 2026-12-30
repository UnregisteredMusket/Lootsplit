import { getServerCloudTable } from "@/lib/quire/cloud-client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useSeat } from "@/lib/quire/seat";
import { PasswordGate } from "@/components/password-gate";
import {
  DeviceBackupPreview,
  type DeviceBackupOperation,
} from "@/components/device-backup-preview";
import {
  accountBackupSummary,
  assertBackupPreviewContext,
  type AccountBackupSummary,
} from "@/lib/account/backup-presentation";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { Button, Confirm, Fold, TextInput } from "@/components/ui";
import { getCampaigns, serverCampaigns, subscribeCampaigns } from "@/lib/quire/campaigns";
import { readQuireFile, type QuireFile } from "@/lib/quire/economy";
import { useEconomy } from "@/lib/quire/economy-context";
import { useLibrary } from "@/lib/quire/library";
import {
  isLockedFile,
  loadSeatLock,
  lockFile,
  passwordMatches,
  unlockFile,
  type SeatLock,
} from "@/lib/quire/lock";
import { captureDeviceBackup, getCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { downloadJson } from "@/lib/quire/table";
import {
  listSaves,
  nameFromImport,
  rememberSave,
  removeSave,
  saveDownloadName,
  type LocalSave,
} from "@/lib/quire/saves";

type Ask =
  | { kind: "save"; download?: boolean }
  | { kind: "load"; save: LocalSave }
  | { kind: "preview"; save: LocalSave }
  | { kind: "export"; save: LocalSave }
  | { kind: "import"; name: string; value: unknown };

type ReviewedBackup = {
  operation: DeviceBackupOperation;
  name: string;
  campaignName: string;
  encrypted: boolean;
  summary: AccountBackupSummary;
  commit: () => Promise<void>;
};

export function SaveFolder() {
  const { restoreFile } = useEconomy();
  const seat = useSeat();
  const shared = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const { reload } = useLibrary();
  const { campaigns, activeId } = useSyncExternalStore(
    subscribeCampaigns,
    getCampaigns,
    serverCampaigns,
  );
  const campaign = campaigns.find((row) => row.id === activeId) ?? campaigns[0];
  const [name, setName] = useState("");
  const [reviewed, setReviewed] = useState<ReviewedBackup | null>(null);
  const [saves, setSaves] = useState<LocalSave[]>([]);
  const [lock, setLock] = useState<SeatLock | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<LocalSave | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  useDraftGuard(!!name || !!reviewed || !!ask, "device backup");

  useEffect(() => {
    setAsk(null);
    setReviewed(null);
    setName("");
  }, [activeId]);

  useEffect(() => {
    if (!campaign) return;
    let cancelled = false;
    listSaves(seat.role === "dm" ? undefined : campaign.id)
      .then((rows) => {
        if (!cancelled) setSaves(rows);
      })
      .catch((error) => {
        if (!cancelled)
          toast.error(error instanceof Error ? error.message : "Could not open saved backups.");
      });
    void loadSeatLock()
      .then((next) => {
        if (!cancelled) setLock(next);
      })
      .catch(() => {
        if (!cancelled) setLock(null);
      });
    return () => {
      cancelled = true;
    };
  }, [campaign, seat.role]);

  if (!campaign) return null;

  async function refresh() {
    const [rows, nextLock] = await Promise.all([
      listSaves(seat.role === "dm" ? undefined : campaign.id),
      loadSeatLock(),
    ]);
    setSaves(rows);
    setLock(nextLock);
  }

  async function requirePassword(gate: SeatLock | null, password: string | null) {
    if (!gate?.protectSaves) return;
    if (!password || !(await passwordMatches(password, gate)))
      throw new Error("That password does not match this save.");
  }

  async function plainFrom(value: unknown, password: string | null): Promise<QuireFile> {
    if (!isLockedFile(value)) return readQuireFile(value);
    if (!password) throw new Error("Enter the password for this campaign.");
    return readQuireFile(await unlockFile(value, password));
  }

  async function storePayload(
    gate: SeatLock | null,
    payloadName: string,
    file: QuireFile,
    password: string | null,
  ) {
    const payload =
      gate?.protectSaves && password ? await lockFile(file, password, gate.salt) : file;
    return rememberSave({ name: payloadName, campaignId: campaign.id, file: payload });
  }

  async function reviewBackup(
    next: Extract<Ask, { kind: "load" | "import" | "preview" }>,
    password: string | null,
    gate: SeatLock | null,
    backupPassword?: string,
  ) {
    const campaignId = campaign.id;
    await requirePassword(gate, password);
    const source = next.kind === "import" ? next.value : next.save.file;
    const file = await plainFrom(source, backupPassword ?? password);
    const summary = accountBackupSummary(file);
    const payloadName = next.kind === "import" ? next.name : next.save.name;
    // Import encryption is prepared in memory so no password needs to be retained in its preview.
    const importPayload =
      next.kind === "import" && gate?.protectSaves && password
        ? await lockFile(file, password, gate.salt)
        : file;
    const currentGate = await loadSeatLock();
    assertBackupPreviewContext(
      { campaignId, gate },
      { campaignId: getCampaigns().activeId, gate: currentGate },
    );
    setReviewed({
      operation: next.kind,
      name: payloadName,
      campaignName: campaign.name,
      encrypted: isLockedFile(source),
      summary,
      commit: async () => {
        const latestGate = await loadSeatLock();
        assertBackupPreviewContext(
          { campaignId, gate },
          { campaignId: getCampaigns().activeId, gate: latestGate },
        );
        if (next.kind === "import") {
          await rememberSave({ name: payloadName, campaignId, file: importPayload });
          toast.success("Backup imported.");
        } else if (next.kind === "load") {
          const selected = new File(
            [JSON.stringify(file)],
            saveDownloadName(next.save.name, next.save.savedAt),
            { type: "application/json" },
          );
          await restoreFile(selected, password ?? undefined);
          await reload();
        }
      },
    });
  }

  async function finish(
    next: Extract<Ask, { kind: "save" | "export" }>,
    password: string | null,
    gate: SeatLock | null,
    backupPassword?: string,
  ) {
    await requirePassword(gate, password);
    if (next.kind === "save") {
      const saved = await storePayload(
        gate,
        name || campaign.name,
        await captureDeviceBackup(),
        password,
      );
      const shared = next.download
        ? await downloadJson(saveDownloadName(saved.name, saved.savedAt), saved.file)
        : false;
      setName("");
      toast.success(
        next.download && shared
          ? "Backup export completed. Verify the file in your chosen destination."
          : next.download
            ? "Backup saved on this device. The file was not shared."
            : "Backup saved on this device.",
      );
      return;
    }
    const plain = await plainFrom(next.save.file, backupPassword ?? password);
    const download =
      gate?.protectSaves && password ? await lockFile(plain, password, gate.salt) : plain;
    const saved = await downloadJson(saveDownloadName(next.save.name, next.save.savedAt), download);
    if (saved)
      toast.success(
        "Backup export completed. Keep and verify the file outside the app for recovery.",
      );
    else toast.info("Export cancelled. Your device backup is still available.");
  }

  function start(next: Ask) {
    if (busy || ask || reviewed) return;
    setBusy(true);
    void (async () => {
      if (next.kind === "load" || next.kind === "export" || next.kind === "preview") {
        const saveId = next.save.id;
        const current = (await listSaves(seat.role === "dm" ? undefined : campaign.id)).find(
          (row) => row.id === saveId,
        );
        if (!current) throw new Error("This backup was removed. Refresh the backup list.");
        next = { ...next, save: current };
      }
      const gate = await loadSeatLock();
      setLock(gate);
      const secret =
        next.kind === "load" || next.kind === "export" || next.kind === "preview"
          ? next.save.file
          : next.kind === "import"
            ? next.value
            : null;
      if (gate?.protectSaves || (secret && isLockedFile(secret))) {
        setAsk(next);
        return;
      }
      if (next.kind === "load" || next.kind === "import" || next.kind === "preview") {
        await reviewBackup(next, null, gate);
      } else {
        await finish(next, null, gate);
        await refresh();
      }
    })()
      .catch((error) =>
        toast.error(error instanceof Error ? error.message : "That save could not be used."),
      )
      .finally(() => setBusy(false));
  }

  return (
    <Fold title="Device backups" hint="Save on this device or download a backup file." defaultOpen>
      {reviewed && (
        <DeviceBackupPreview
          open
          operation={reviewed.operation}
          name={reviewed.name}
          campaignName={reviewed.campaignName}
          encrypted={reviewed.encrypted}
          summary={reviewed.summary}
          busy={busy}
          onOpenChange={(open) => {
            if (!open && !busy) setReviewed(null);
          }}
          onConfirm={() => {
            const current = reviewed;
            if (busy) return;
            setBusy(true);
            void current
              .commit()
              .then(() => refresh())
              .catch((error) =>
                toast.error(
                  error instanceof Error ? error.message : "That backup could not be applied.",
                ),
              )
              .finally(() => {
                setBusy(false);
                setReviewed(null);
              });
          }}
        />
      )}
      <h3 className="text-base">Where do you want to keep this campaign?</h3>
      <p className="mb-2 text-sm text-muted">
        A device backup stays here. Keep an exported file outside the app before clearing storage or
        changing devices: a snapshot kept on this device can be lost with the app data. You can
        also save a private backup in your account. <b>Device backup:</b> clearing local app or
        browser data can remove it. <b>Export a file:</b> save the file outside Lootsplitter and
        check that you can find it before you update or move to another device.
      </p>
      <p className="text-sm text-muted">
        Save stores a named backup on this device. Export downloads it. Import adds a backup file to
        this list. Load replaces the current campaign with the selected backup. Download backup
        saves the current campaign as a file on your device. Device copies can be lost if you clear
        site data, clear app storage, or uninstall. Keep an exported file outside the app, and
        verify it by importing it before relying on it. Import adds a copy without replacing the
        current campaign.
        {lock?.protectSaves
          ? " These actions ask for the campaign password, and the file is locked."
          : ""}
      </p>
      {shared.joined ? (
        <p className="mt-3 text-sm text-muted">
          {shared.live ? "Live" : "Turn-based"} backups refresh from the shared campaign first.
          Submit or resolve your pending actions before saving; export pending actions from the sync
          panel to preserve an unfinished turn.
          {shared.role === "player"
            ? " Your backup contains only the data available to your character. The DM should keep the complete campaign backup."
            : " Your backup includes the shared campaign and the books and catalog stored on this device."}{" "}
          Disconnect or return to Local Mode before loading a backup. Loading a file does not
          restore a room connection or overwrite the shared campaign.
        </p>
      ) : null}
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) start({ kind: "save" });
        }}
      >
        <label className="min-w-0 flex-1 text-sm text-muted">
          Save name
          <TextInput
            className="mt-1"
            value={name}
            placeholder={campaign.name}
            aria-label="Save name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2 sm:items-end">
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => start({ kind: "save", download: true })}
          >
            Download backup
          </Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-sm border border-border px-4 text-sm text-fg">
            Import
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(event) => {
                const next = event.target.files?.[0];
                event.target.value = "";
                if (!next || busy || ask || reviewed) return;
                setBusy(true);
                void next
                  .text()
                  .then(async (text) => {
                    const value = JSON.parse(text) as unknown;
                    const gate = await loadSeatLock();
                    setLock(gate);
                    if (gate?.protectSaves || isLockedFile(value)) {
                      setAsk({ kind: "import", name: nameFromImport(next.name), value });
                      return;
                    }
                    await reviewBackup(
                      { kind: "import", name: nameFromImport(next.name), value },
                      null,
                      gate,
                    );
                  })
                  .catch((error) =>
                    toast.error(
                      error instanceof Error ? error.message : "That file could not be imported.",
                    ),
                  )
                  .finally(() => setBusy(false));
              }}
            />
          </label>
        </div>
      </form>
      {saves.length === 0 ? <p className="mt-4 text-sm text-muted">No saves yet.</p> : null}
      <ul className="mt-2">
        {saves.map((save) => (
          <li key={save.id} className="border-t border-border py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 truncate">
                {save.name}
                {save.campaignId !== campaign.id ? (
                  <span className="ml-2 text-sm text-muted">
                    {campaigns.find((c) => c.id === save.campaignId)?.name || "Deleted campaign"}
                  </span>
                ) : null}
                {isLockedFile(save.file) ? (
                  <span className="ml-2 text-sm text-muted">Locked</span>
                ) : null}
              </p>
              <p className="shrink-0 text-sm text-muted">
                {new Date(save.savedAt).toLocaleString()}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => start({ kind: "preview", save })}
              >
                Preview contents
              </Button>
              <Button
                variant="secondary"
                disabled={busy || shared.joined || seat.role === "player"}
                onClick={() => start({ kind: "load", save })}
              >
                Load
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => start({ kind: "export", save })}
              >
                Export
              </Button>
              <Button variant="ghost" onClick={() => setRemoving(save)}>
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <PasswordGate
        open={ask !== null}
        onOpenChange={(open) => {
          if (!open) setAsk(null);
        }}
        title={
          ask?.kind === "load"
            ? "Load this save?"
            : ask?.kind === "preview"
              ? "Preview this save?"
              : ask?.kind === "export"
                ? "Export this save?"
                : ask?.kind === "import"
                  ? "Import this file?"
                  : "Save this campaign?"
        }
        showBackupPassword={
          ask?.kind === "import"
            ? isLockedFile(ask.value)
            : ask?.kind === "load" || ask?.kind === "export" || ask?.kind === "preview"
              ? isLockedFile(ask.save.file)
              : false
        }
        body="Enter the campaign password. If the backup was encrypted with a different password, enter that in the second field."
        onSubmit={async (password, backupPassword) => {
          const next = ask;
          if (!next) return;
          const gate = await loadSeatLock();
          if (next.kind === "load" || next.kind === "import" || next.kind === "preview") {
            await reviewBackup(next, password, gate, backupPassword);
          } else {
            await finish(next, password, gate, backupPassword);
            await refresh();
          }
        }}
      />
      <Confirm
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title="Remove this save?"
        body="The copy is deleted from this device. The campaign that is open is not changed. Export it first if you still want the file."
        confirmLabel="Remove"
        onConfirm={() => {
          const save = removing;
          if (!save) return;
          void removeSave(save.id)
            .then(() => refresh())
            .then(() => toast.success("Save removed."))
            .catch((error) =>
              toast.error(
                error instanceof Error ? error.message : "That save could not be removed.",
              ),
            );
        }}
      />
    </Fold>
  );
}
