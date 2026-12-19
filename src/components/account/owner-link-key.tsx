import { useEffect, useState } from "react";
import { accountRequest } from "@/lib/account/client";
import { requestConfirm } from "@/lib/quire/confirm-store";

type LinkStatus = { exists: boolean; createdAt: number | null; lastUsedAt: number | null; key?: string };
const when = (at: number | null) => (at ? new Date(at).toLocaleString() : "never");

/**
 * The site owner's link key (owner, 2026-12-19: "This should only be used for my account and not
 * available for public use."). It lets the owner's own separate tool read the NPC list of campaigns
 * the owner runs. Shown once when made; only its hash is stored (cloudflare/owner-link.mjs).
 */
export function OwnerLinkKey() {
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    accountRequest<LinkStatus>("owner/link-key")
      .then((next) => alive && setStatus(next))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);
  async function change(action: "create" | "revoke") {
    if (busy) return;
    if (
      status?.exists &&
      !(await requestConfirm(
        action === "create"
          ? { title: "Replace the link key?", body: "The current key stops working at once, and the tool that uses it needs the new one.", confirmLabel: "Replace the key" }
          : { title: "Revoke the link key?", body: "The tool that uses it can no longer read your campaigns' NPCs.", tone: "danger", confirmLabel: "Revoke the key" },
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const next = await accountRequest<LinkStatus>("owner/link-key", { action });
      setKey(next.key ?? "");
      setStatus({ exists: next.exists, createdAt: next.createdAt, lastUsedAt: next.lastUsedAt });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The link key could not be changed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="owner-form" id="owner-link-key">
      <h3>Link key</h3>
      <p>
        For your own tools only (MCOR Filer). A key lets a tool read the NPC list, including NPCs
        hidden from players, of campaigns where you are the DM and that are saved to your account.
        It cannot change anything, and no other account can make one.
      </p>
      {error && <p role="alert" className="portal-message error">{error}</p>}
      {status && (
        <p>
          {status.exists ? (
            <>
              A key exists. Made {when(status.createdAt)}; last used {when(status.lastUsedAt)}.
            </>
          ) : (
            "No key exists."
          )}
        </p>
      )}
      {key && (
        <label>
          Your new key. Copy it now: it is not shown again.
          <input readOnly value={key} aria-label="New link key" onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
      <div className="portal-actions">
        <button type="button" className="portal-button" disabled={busy || !status} onClick={() => void change("create")}>
          {status?.exists ? "Replace the key" : "Make a key"}
        </button>
        {status?.exists && (
          <button type="button" className="portal-button secondary" disabled={busy} onClick={() => void change("revoke")}>
            Revoke the key
          </button>
        )}
      </div>
    </div>
  );
}
