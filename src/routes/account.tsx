import { SUPPORT_MAILTO } from "@/lib/website/contact";
import { filterAccountCampaigns } from "@/lib/account/campaign-library";
import { membershipDisplayName } from "@/lib/quire/campaign-name";
import { confirmContextChange, useDraftGuard } from "@/lib/quire/use-draft-guard";
import { roomLifecycleLabels } from "@/lib/quire/room-state";
import { BackupPreview } from "@/components/account/backup-preview";
import { accountBackupSummary, backupConfirmation } from "@/lib/account/backup-presentation";
import "@/components/account/account-improvements.css";
import { AccountSessionRecords } from "@/components/account/session-records";
import { DeviceRecovery } from "@/components/account/device-recovery";
import { blankSheet } from "@/lib/characters/model.mjs";
import { BugReports } from "@/components/account/bug-reports";
import { ServerMonitor } from "@/components/account/server-monitor";
import { OwnerMonitor } from "@/components/account/owner-monitor";
import { MobileOwnerWidget } from "@/components/account/mobile-owner-widget";
import { ProfileControls } from "@/components/account/profile-controls";
import { SignInEmail } from "@/components/account/sign-in-email";
import { HumanCheck, type HumanCheckHandle } from "@/components/account/turnstile";
import { StaffControls } from "@/components/account/staff-controls";
import { CommunityControls } from "@/components/account/community-controls";
import { CommunityReports } from "@/components/account/community-reports";
import { Campaigns } from "@/components/campaigns";
import { OwnerControls } from "@/components/account/owner-controls";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  ACCOUNT_TAB_ANCHORS,
  ACCOUNT_TAB_LABELS,
  accountRunsCampaigns,
  accountTabForHash,
  accountTabs,
  type AccountTab,
} from "@/lib/account/sections";

const ACCOUNT_PANEL_IDS = new Set(Object.values(ACCOUNT_TAB_ANCHORS));
import {
  ArrowRight,
  Archive,
  Download,
  ShieldCheck,
  Users,
  LogOut,
  Plus,
  Trash2,
} from "lucide-react";
import { Website } from "@/components/website/site";
import {
  accountRequest,
  accountRequestWithCaptcha,
  HOSTING_LIMIT_HELP,
  hostingLabel,
  type AccountLibrary,
  type AccountMembership,
} from "@/lib/account/client";
import {
  addAccountCharacter,
  linkCurrentCampaign,
  restoreAccountBackup,
  restoreSharedAccountBackup,
  saveAccountBackup,
} from "@/lib/account/transfers";
import {
  getCloudTable,
  getServerCloudTable,
  subscribeCloudTable,
  resumeAccountMembership,
  hasPendingChanges,
  clearAccountRoom,
  keepWholeCampaignOnDevice,
} from "@/lib/quire/cloud-client";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { downloadJson } from "@/lib/quire/table";
import { requestConfirm, requestPrompt } from "@/lib/quire/confirm-store";
import { getCampaigns } from "@/lib/quire/campaigns";
import {
  backupToReplace,
  CAMPAIGN_BACKUP_LIMIT,
  roomBackupKey,
} from "@/lib/account/campaign-backups";
import {
  currentCampaignBackupKey,
  DOWNLOAD_REMINDER_MS,
  lastCampaignDownload,
  noteCampaignDownload,
} from "@/lib/account/campaign-backup-client";
export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: "My account \u00b7 Lootsplitter" },
      {
        name: "description",
        content:
          "Sign in or create a free Lootsplitter account to keep campaigns, characters and backups, and to run shared rooms.",
      },
    ],
  }),
  component: Account,
});
function Account() {
  const [library, setLibrary] = useState<AccountLibrary | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [mode, setMode] = useState<"signin" | "signup" | "recover">("signin"),
    [tab, setTab] = useState<AccountTab | null>(null);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [recoveryInput, setRecoveryInput] = useState(""),
    [key, setKey] = useState("");
  const humanCheck = useRef<HumanCheckHandle>(null);
  const [profileName, setProfileName] = useState(""),
    [description, setDescription] = useState(""),
    [portrait, setPortrait] = useState(""),
    [editId, setEditId] = useState(""),
    [archived, setArchived] = useState(false);
  const [campaignSearch, setCampaignSearch] = useState(""),
    [campaignRole, setCampaignRole] = useState("all"),
    [campaignState, setCampaignState] = useState("all");
  const [profileBaseline, setProfileBaseline] = useState({
    name: "",
    description: "",
    portrait: "",
  });
  const [profileSource, setProfileSource] = useState("");
  const profileDirty =
    !!library &&
    JSON.stringify({ name: profileName, description, portrait }) !==
      JSON.stringify(profileBaseline);
  useDraftGuard(profileDirty, "character profile");
  const economy = useEconomy(),
    seat = useSeat();
  const cloud = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const reload = async () => setLibrary(await accountRequest<AccountLibrary>("library"));
  useEffect(() => {
    let live = true;
    const check = () => {
      void accountRequest<{ user: unknown } | null>("auth/get-session")
        .then(async (session) => {
          if (session?.user) {
            const data = await accountRequest<AccountLibrary>("library");
            if (live) setLibrary(data);
          } else if (live) setLibrary(null);
        })
        .catch((e) => {
          if (live) {
            setError(e.message);
            if (e.status === 401 || e.status === 403) setLibrary(null);
          }
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    };
    check();
    window.addEventListener("lootsplit-monitor-sign-in", check);
    return () => {
      live = false;
      window.removeEventListener("lootsplit-monitor-sign-in", check);
    };
  }, []);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  function authSubmit(e: FormEvent) {
    e.preventDefault();
    const captcha = humanCheck.current?.token() ?? "";
    if (humanCheck.current?.required() && !captcha) {
      setError("Complete the human check, then try again.");
      return;
    }
    void run(async () => {
      try {
        await authAttempt(captcha);
      } finally {
        // Each token works once; the next attempt needs a fresh one.
        humanCheck.current?.reset();
      }
    });
  }
  async function authAttempt(captcha: string) {
    if (mode === "recover") {
      const result = await accountRequestWithCaptcha<{ key: string }>(
        "recover",
        {
          email,
          key: recoveryInput,
          password,
        },
        captcha,
      );
      setKey(result.key);
      setNotice("Password changed. Save the new recovery key, then sign in with your new password.");
      setMode("signin");
      setRecoveryInput("");
      setPassword("");
      return;
    }
    await accountRequestWithCaptcha(
      mode === "signup" ? "auth/sign-up/email" : "auth/sign-in/email",
      {
        email,
        password,
        ...(mode === "signup" ? { name } : {}),
      },
      captcha,
    );
    setPassword("");
    await reload();
    if (mode === "signup") {
      const result = await accountRequest<{ key: string }>("recovery-key", {});
      setKey(result.key);
      await reload();
    }
  }
  async function signOut() {
    if (!(await confirmContextChange())) return;
    if (hasPendingChanges())
      throw new Error("Submit or resolve your pending campaign actions before signing out.");
    // The DM keeps this device's copy: its whole history is loaded while the seat can read it.
    if (cloud.joined && cloud.role === "dm") await keepWholeCampaignOnDevice();
    await accountRequest("auth/sign-out", {});
    if (cloud.joined) await clearAccountRoom(true);
    for (const k of Object.keys(localStorage))
      if (k.startsWith("quire.cloud.v2.account-")) localStorage.removeItem(k);
    setLibrary(null);
    setEditId("");
    setProfileName("");
    setDescription("");
    setPortrait("");
    setProfileBaseline({ name: "", description: "", portrait: "" });
    setProfileSource("");
    setKey("");
    setNotice("Signed out. Your device campaign copies remain on this device.");
  }
  const visibleMembers = filterAccountCampaigns(library?.members ?? [], {
    search: campaignSearch,
    role: campaignRole,
    state: campaignState,
    archived,
  });
  const action = (work: () => Promise<void>) => () => void run(work);
  const remove = (kind: string, id: string) =>
    action(async () => {
      if (
        !(await requestConfirm({
          title: `Remove this ${kind} from your account library?`,
          body: "Device copies and shared rooms will remain.",
          tone: "danger",
          confirmLabel: `Remove ${kind}`,
        }))
      )
        return;
      await accountRequest("remove", { kind, id });
      await reload();
    });
  // Online backups per campaign (owner decision 2026-10-28). The server enforces the limit and
  // refuses a rotation that was not confirmed; this only shows it before it happens.
  const [downloadTick, setDownloadTick] = useState(0);
  const backupLimit = library?.backupLimits?.perCampaign ?? CAMPAIGN_BACKUP_LIMIT;
  const backupKey =
    library && seat.role === "dm" && economy.ready && typeof window !== "undefined"
      ? currentCampaignBackupKey()
      : null;
  const backupRotation = library ? backupToReplace(library.backups, backupKey, backupLimit) : null;
  const deviceCampaigns = typeof window !== "undefined" ? getCampaigns() : null;
  const currentCampaignName =
    (cloud.joined && cloud.campaignName) ||
    deviceCampaigns?.campaigns.find((c) => c.id === deviceCampaigns.activeId)?.name ||
    "this campaign";
  // Re-read after a download on this page (downloadTick) so the reminder updates.
  const lastDownload = downloadTick >= 0 ? lastCampaignDownload(backupKey) : null;
  const backupDate = (at: number) => new Date(at).toLocaleDateString();
  const downloadBackup = async (b: { id: string }) => {
    const r = await accountRequest<{ payload: unknown }>("read-backup", { id: b.id });
    await downloadJson(`Lootsplitter-cloud-${b.id}.json`, r.payload);
  };
  /** The DM's copy of a shared campaign as a device backup file (the format Import reads). */
  const downloadSharedCampaign = async (code: string, campaignName: string) => {
    const r = await accountRequest<{ payload: unknown }>("campaign", { action: "export", code });
    const safe = campaignName.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 40) || code;
    const saved = await downloadJson(
      `Lootsplitter-${safe}-${new Date().toISOString().slice(0, 10)}.json`,
      r.payload,
    );
    if (!saved) throw new Error("Share was dismissed. The campaign file was not saved.");
    noteCampaignDownload(roomBackupKey(code));
    setDownloadTick((n) => n + 1);
  };
  const role = library?.user.role;
  const tabs = accountTabs(role);
  // Panels render only after the library loads in the browser, so reading the hash here is safe.
  const activeTab: AccountTab =
    tab && tabs.includes(tab)
      ? tab
      : (typeof window !== "undefined" && accountTabForHash(window.location.hash, role)) ||
        "campaigns";
  const runsCampaigns = !!library && accountRunsCampaigns(library.members, role);
  // In-app links (router navigation, the Android widget bridge) change the hash without a
  // `hashchange` event, so the router's hash is watched too.
  const routerHash = useRouterState({ select: (s) => s.location.hash });
  useEffect(() => {
    if (!role) return;
    const open = () => {
      const next = accountTabForHash(window.location.hash, role);
      if (!next) return;
      setTab(next);
      // The target was hidden when the browser looked for it; scroll once its panel shows.
      let id = "";
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      requestAnimationFrame(() => {
        const target = document.getElementById(id);
        if (target && !ACCOUNT_PANEL_IDS.has(id)) target.scrollIntoView({ block: "start" });
      });
    };
    open();
    window.addEventListener("hashchange", open);
    window.addEventListener("lootsplit-monitor-destination", open);
    return () => {
      window.removeEventListener("hashchange", open);
      window.removeEventListener("lootsplit-monitor-destination", open);
    };
  }, [role, routerHash]);
  function chooseTab(next: AccountTab, focus = false) {
    setTab(next);
    // Each section keeps a shareable address without a scroll jump or a history entry.
    history.replaceState(history.state, "", `#${ACCOUNT_TAB_ANCHORS[next]}`);
    if (focus) document.getElementById(`account-tab-${next}`)?.focus();
  }
  function tabKey(e: KeyboardEvent<HTMLButtonElement>, current: AccountTab) {
    const index = tabs.indexOf(current);
    const next =
      e.key === "ArrowRight"
        ? tabs[(index + 1) % tabs.length]
        : e.key === "ArrowLeft"
          ? tabs[(index - 1 + tabs.length) % tabs.length]
          : e.key === "Home"
            ? tabs[0]
            : e.key === "End"
              ? tabs[tabs.length - 1]
              : null;
    if (!next) return;
    e.preventDefault();
    chooseTab(next, true);
  }
  const panel = (t: AccountTab) => ({
    role: "tabpanel",
    id: `account-panel-${t}`,
    "aria-labelledby": `account-tab-${t}`,
    className: "account-panel",
    hidden: activeTab !== t,
  });
  const switchMode = (next: typeof mode) => {
    setMode(next);
    // An error belongs to the form that produced it.
    setError("");
  };
  return (
    <Website>
      <div className="portal ls-account">
        <div className="portal-content">
          <div className="portal-title-row">
            <div>
              <p className="portal-eyebrow">CAMPAIGNS &amp; CHARACTERS</p>
              <h1>{library ? "My account" : "Sign in to Lootsplitter"}</h1>
              <p className="portal-lead">
                {library ? (
                  <>
                    Signed in as <strong data-testid="account-name">{library.user.name}</strong>.
                    Choose a campaign to resume, or open Characters to work on a sheet outside a
                    game.
                  </>
                ) : (
                  "Host a game, return to a saved campaign or open your characters. If you have your DM’s current invitation, you can join as a guest."
                )}
              </p>
            </div>
            {library && (
              <button disabled={busy} onClick={action(signOut)} className="portal-button secondary">
                <LogOut size={16} /> Sign out
              </button>
            )}
          </div>
          {error && library && (
            <div className="portal-message error" role="alert">
              <p>{error}</p>
              <button className="portal-button secondary" disabled={busy} onClick={action(reload)}>
                Refresh campaign list
              </button>
            </div>
          )}
          {notice && (
            <p className="portal-message" role="status">
              {notice}
            </p>
          )}
          {key && (
            <section className="portal-key" aria-label="Recovery key">
              <ShieldCheck />
              <h2>Save your new recovery key</h2>
              <p>
                Keep this key somewhere private outside Lootsplitter. It replaces your previous key.
                You’ll need it if you forget your password.
              </p>
              <code>{key}</code>
              <div className="portal-actions">
                <button
                  className="portal-button secondary"
                  onClick={action(async () => {
                    await downloadJson("Lootsplitter-account-recovery.json", {
                      email: library?.user.email || email,
                      recoveryKey: key,
                    });
                  })}
                >
                  Save recovery key
                </button>
                <button className="portal-button secondary" onClick={() => setKey("")}>
                  I have saved it
                </button>
              </div>
            </section>
          )}
          {library && (
            <>
              {library.notices.map((n, i) => (
                <p key={i} className="portal-message" role="status">
                  Staff warning ({new Date(n.created_at).toLocaleDateString()}): {n.reason}
                </p>
              ))}
              <div className="account-section-index" role="tablist" aria-label="Account sections">
                {tabs.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    id={`account-tab-${t}`}
                    aria-selected={activeTab === t}
                    aria-controls={`account-panel-${t}`}
                    tabIndex={activeTab === t ? 0 : -1}
                    onClick={() => chooseTab(t)}
                    onKeyDown={(e) => tabKey(e, t)}
                  >
                    {ACCOUNT_TAB_LABELS[t]}
                  </button>
                ))}
              </div>
              <div {...panel("campaigns")}>
                <section id="account-campaigns" className="portal-account-section">
                  <div className="portal-section-title">
                    <div>
                      <p className="portal-eyebrow">HOSTED AND JOINED</p>
                      <h2>My campaigns</h2>
                      {library.hosting &&
                        (runsCampaigns ||
                          library.hosting.hosted > 0 ||
                          library.hosting.atLimit) && (
                          <p className="portal-subtle" data-testid="hosting-allowance">
                            {hostingLabel(library.hosting)}
                            {library.hosting.atLimit
                              ? `. You’re hosting ${library.hosting.limit} online campaigns. To open another, close one of your rooms first. Check for pending changes before you close it. Until then, Reopen as DM and Restore shared records are unavailable. ${HOSTING_LIMIT_HELP}`
                              : ""}
                          </p>
                        )}
                    </div>
                    <button
                      className="portal-button secondary"
                      disabled={busy || !cloud.joined}
                      onClick={action(async () => {
                        await linkCurrentCampaign();
                        await reload();
                        setNotice(
                          hasPendingChanges()
                            ? "This membership is saved. Your turn still has pending changes; submit it in Multiplayer to share those changes."
                            : "This membership is saved. You can resume it on another signed-in device.",
                        );
                      })}
                    >
                      <Plus size={16} /> Save current membership
                    </button>
                  </div>
                  <p className="portal-subtle">
                    Signed-in room creation and joining save memberships automatically. Save current
                    membership refreshes or retries that link. DMs can resume or reopen saved rooms
                    on another signed-in device; players need their current assigned seat. This does
                    not upload a local-only campaign.
                  </p>
                  {economy.ready && (
                    <p className="portal-message">
                      {cloud.joined ? `Current room · ${cloud.code}` : "Current device campaign"}{" "}
                      <Link to="/" search={{ view: "home" }} className="portal-button secondary">
                        Continue on this device
                      </Link>
                    </p>
                  )}
                  <p className="portal-actions">
                    <a href="#account-device-campaigns">Campaigns on this device</a>
                    <a href="#account-backups">Cloud backup versions</a>
                  </p>
                  <DeviceRecovery userId={library.user.id} />
                  <div className="account-campaign-filters">
                    <label>
                      Search campaigns
                      <input
                        value={campaignSearch}
                        onChange={(e) => setCampaignSearch(e.target.value)}
                        placeholder="Name or campaign ID"
                      />
                    </label>
                    <label>
                      Campaign role
                      <select
                        value={campaignRole}
                        onChange={(e) => setCampaignRole(e.target.value)}
                      >
                        <option value="all">All roles</option>
                        <option value="dm">DM</option>
                        <option value="player">Player</option>
                        <option value="unavailable">Seat unavailable</option>
                      </select>
                    </label>
                    <label>
                      Room state
                      <select
                        value={campaignState}
                        onChange={(e) => setCampaignState(e.target.value)}
                      >
                        <option value="all">All room states</option>
                        <option value="active">Playing</option>
                        <option value="viewing">View-only</option>
                        <option value="closed">Closed</option>
                      </select>
                    </label>
                    <button
                      className="portal-button secondary"
                      onClick={() => {
                        setCampaignSearch("");
                        setCampaignRole("all");
                        setCampaignState("all");
                        setArchived(false);
                      }}
                    >
                      Clear campaign filters
                    </button>
                  </div>
                  <label className="portal-check">
                    <input
                      type="checkbox"
                      checked={archived}
                      onChange={(e) => setArchived(e.target.checked)}
                    />{" "}
                    Show archived campaigns
                  </label>
                  <div className="portal-library-grid">
                    {visibleMembers.map((m) => (
                      <article className="portal-card" key={m.code}>
                        <span className="portal-eyebrow">
                          {m.archived ? "ARCHIVED" : "SHARED CAMPAIGN"} · {m.code}
                        </span>
                        <h3>{membershipDisplayName(m)}</h3>
                        <p className="account-room-state">
                          {roomLifecycleLabels(m).mode} · {roomLifecycleLabels(m).play}
                        </p>
                        {!m.role && (
                          <p className="portal-subtle">
                            Your former seat is unavailable. Ask the DM for a current invitation;
                            archived records retain their original permissions.
                          </p>
                        )}
                        {cloud.joined && cloud.code === m.code && (
                          <p className="portal-message">Open on this device · Current campaign</p>
                        )}
                        <p className="portal-subtle">
                          Last opened or saved {new Date(m.updated_at).toLocaleString()}
                        </p>
                        {library.members.some(
                          (other) =>
                            !other.archived &&
                            other.code !== m.code &&
                            other.name.trim().toLowerCase() === m.name.trim().toLowerCase(),
                        ) && (
                          <p className="portal-subtle">
                            Other rooms share this name. Each room has separate portraits, loot and
                            progress.
                          </p>
                        )}
                        {m.role === "dm" && (
                          <p className="portal-subtle">
                            {m.closed
                              ? "You are the DM. This room is closed. Reopen its saved shared state to continue; players will need new invitations."
                              : "You are the DM of this campaign."}
                          </p>
                        )}
                        <div className="portal-actions">
                          <button
                            className="portal-button"
                            disabled={
                              busy ||
                              !m.role ||
                              (m.closed && m.role !== "dm") ||
                              // Reopening hosts another live room; the server enforces the limit.
                              (m.closed && m.role === "dm" && library.hosting?.atLimit === true)
                            }
                            onClick={action(async () => {
                              if (!(await confirmContextChange())) return;
                              // Another device may have saved a newer room since this page
                              // opened. Names are a warning only, never campaign identity.
                              const fresh = await accountRequest<AccountLibrary>("library");
                              setLibrary(fresh);
                              const target = fresh.members.find((member) => member.code === m.code);
                              if (!target)
                                throw new Error(
                                  "This saved campaign is no longer available. Refresh My campaigns.",
                                );
                              const newer = fresh.members.find(
                                (other) =>
                                  !other.archived &&
                                  other.role &&
                                  other.code !== target.code &&
                                  other.name.trim().toLowerCase() ===
                                    target.name.trim().toLowerCase() &&
                                  other.updated_at > target.updated_at,
                              );
                              if (
                                newer &&
                                !(await requestConfirm({
                                  title: `Open the older “${target.name}” (${target.code})?`,
                                  body: `Another campaign named “${target.name}” was opened or saved more recently (${newer.code}). These are separate rooms; portraits, loot and progress do not sync between them.`,
                                  confirmLabel: "Open older entry",
                                }))
                              )
                                return;
                              const member = await accountRequest<AccountMembership>("resume", {
                                code: target.code,
                                ...(target.closed && target.role === "dm"
                                  ? {
                                      reopen: true,
                                      revision: target.room_revision,
                                    }
                                  : {}),
                              });
                              await resumeAccountMembership(member);
                            })}
                          >
                            {!m.role
                              ? "Seat unavailable"
                              : m.closed && m.role === "dm"
                                ? "Reopen as DM"
                                : m.viewOnly
                                  ? "Open for viewing"
                                  : "Resume"}{" "}
                            <ArrowRight size={16} />
                          </button>
                          {!!m.has_recovery && (
                            <button
                              className="portal-button secondary"
                              disabled={busy}
                              onClick={action(async () => {
                                const records = await accountRequest("recovery-records", {
                                  code: m.code,
                                });
                                await downloadJson(`Lootsplitter-recovery-${m.code}.json`, records);
                              })}
                            >
                              Download recovery records
                            </button>
                          )}
                          <button
                            className="portal-button secondary"
                            disabled={busy}
                            onClick={action(async () => {
                              const name = await requestPrompt({
                                title: "Rename campaign",
                                label: "Campaign name in your library",
                                defaultValue: m.name,
                                confirmLabel: "Rename",
                              });
                              if (!name) return;
                              await accountRequest("campaign", {
                                action: "rename",
                                code: m.code,
                                name,
                              });
                              await reload();
                            })}
                          >
                            Rename
                          </button>
                          {m.role === "dm" && (
                            <button
                              className="portal-button secondary"
                              disabled={busy}
                              onClick={action(() => downloadSharedCampaign(m.code, m.name))}
                            >
                              <Download size={16} /> Download a copy
                            </button>
                          )}
                          {m.role === "dm" && (
                            <button
                              className="portal-button secondary"
                              disabled={busy}
                              onClick={action(async () => {
                                if (cloud.joined && cloud.code === m.code && hasPendingChanges())
                                  throw new Error(
                                    "Submit or export pending changes before deleting this campaign.",
                                  );
                                // Encourage a local copy first (owner decision 2026-10-28), and say
                                // which online backup the recovery copy replaces, if any.
                                const replaced = backupToReplace(
                                  library.backups,
                                  roomBackupKey(m.code),
                                  backupLimit,
                                );
                                const rotation = replaced
                                  ? ` Its recovery copy replaces your oldest online backup of ${m.name} from ${backupDate(replaced.created_at)} (“${replaced.name}”); online backups are limited to ${backupLimit} per campaign.`
                                  : "";
                                if (
                                  await requestConfirm({
                                    title: `Download ${m.name} before deleting it?`,
                                    body: `A downloaded file is the safest long-term copy.${rotation}`,
                                    confirmLabel: "Download a copy",
                                    cancelLabel: "Continue without downloading",
                                  })
                                ) {
                                  await downloadSharedCampaign(m.code, m.name);
                                  if (
                                    replaced &&
                                    (await requestConfirm({
                                      title: "Download the backup it replaces too?",
                                      body: `“${replaced.name}” from ${backupDate(replaced.created_at)} is removed when this campaign is deleted.`,
                                      confirmLabel: "Download it first",
                                      cancelLabel: "Continue",
                                    }))
                                  )
                                    await downloadBackup(replaced);
                                }
                                const confirm = await requestPrompt({
                                  title: `Delete shared campaign ${m.name} for everyone?`,
                                  body: `A private cloud backup of its saved state will be kept. Device copies remain.${rotation}`,
                                  label: `Type ${m.code} to confirm`,
                                  tone: "danger",
                                  confirmLabel: "Delete campaign",
                                  validate: (value) =>
                                    value === m.code ? null : `Type ${m.code} exactly to delete.`,
                                });
                                if (confirm !== m.code) return;
                                if (cloud.joined && cloud.code === m.code && cloud.role === "dm")
                                  await keepWholeCampaignOnDevice();
                                await accountRequest("campaign", {
                                  action: "delete",
                                  code: m.code,
                                  confirm,
                                  revision: m.room_revision,
                                  ...(replaced ? { replace: replaced.id } : {}),
                                });
                                if (cloud.joined && cloud.code === m.code)
                                  await clearAccountRoom(true);
                                await reload();
                                setNotice(
                                  "Shared campaign deleted. Its saved state is in Cloud backups.",
                                );
                                // Its private backup (and Restore shared records) is in Backups.
                                chooseTab("backups");
                              })}
                            >
                              Delete shared campaign
                            </button>
                          )}
                          <button
                            aria-label={`${m.archived ? "Unarchive" : "Archive"} ${m.name}`}
                            className="portal-icon-button"
                            disabled={busy}
                            onClick={action(async () => {
                              await accountRequest("archive", {
                                code: m.code,
                                archived: !m.archived,
                              });
                              await reload();
                            })}
                          >
                            <Archive size={18} />
                          </button>
                          <button
                            aria-label={`Forget ${m.name}`}
                            className="portal-icon-button"
                            disabled={busy}
                            onClick={remove("membership", m.code)}
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                  {!!library.members.length && (
                    <p className="portal-subtle">
                      {visibleMembers.length} of {library.members.length} memberships shown. Filters
                      do not remove campaigns or recovery copies.
                    </p>
                  )}
                  {!library.members.length && (
                    <div className="portal-empty">
                      No campaigns are saved here yet. Start a room as DM or open an invitation while
                      signed in to save your place. <Link to="/share">Open campaign sharing →</Link>
                    </div>
                  )}
                </section>
                {runsCampaigns ? (
                  <section className="portal-card" id="account-encounters">
                    <h2>DM encounters</h2>
                    <p>
                      Build private encounters in your account and export them to the app. You can
                      also build directly in your account-owned campaign, including offline.
                    </p>
                    <Link
                      to="/encounters"
                      search={{ storage: "personal" } as never}
                      className="portal-button"
                    >
                      Open DM encounters
                    </Link>
                  </section>
                ) : (
                  <p className="portal-subtle" id="account-encounters">
                    Running a game of your own? Build private encounters in your account:{" "}
                    <Link to="/encounters" search={{ storage: "personal" } as never}>
                      Open DM encounters
                    </Link>
                  </p>
                )}
                <section className="portal-card" id="account-device-campaigns">
                  <h2>Campaigns on this device</h2>
                  <p>
                    These campaigns are stored on this device, separately from your shared
                    memberships and cloud backups.
                  </p>
                  <Campaigns heading={false} />
                </section>
              </div>
              <div {...panel("characters")}>
                <section className="portal-card" id="account-characters">
                  <h2>Interactive character sheets</h2>
                  <p>
                    Create a full character, assign a campaign, track HP and spells, and roll with
                    your party.
                  </p>
                  <Link to="/characters" className="portal-button">
                    Open character sheets & rolls
                  </Link>
                  <p>
                    <a href="#account-reusable-profiles">Reusable names, portraits & notes</a>
                  </p>
                </section>
                <section id="account-reusable-profiles" className="portal-account-section">
                  <p className="portal-eyebrow">REUSABLE PROFILES</p>
                  <h2>My characters</h2>
                  <p className="portal-subtle">
                    Start with a saved character in another campaign. The original campaign keeps its
                    money and gear: adding a profile creates a new character with no money or
                    inventory, in your current local DM campaign. To edit a character already in
                    play, open their campaign.
                  </p>
                  <div className="portal-library-grid">
                    {library.characters.map((c) => (
                      <article className="portal-card" key={c.id}>
                        {c.portrait && <img className="portal-portrait" src={c.portrait} alt="" />}
                        <h3>{c.name}</h3>
                        <p>{c.description}</p>
                        <div className="portal-actions">
                          <button
                            className="portal-button secondary"
                            disabled={busy}
                            onClick={action(async () => {
                              await addAccountCharacter(c);
                              await economy.reload();
                              setNotice(
                                `${c.name} was added to your local campaign with an empty purse.`,
                              );
                            })}
                          >
                            Add to campaign
                          </button>
                          <button
                            className="portal-button secondary"
                            disabled={busy}
                            onClick={action(async () => {
                              await accountRequest("sheets/save", {
                                sheet: {
                                  ...blankSheet(),
                                  name: c.name,
                                  description: c.description,
                                  portrait: c.portrait,
                                },
                              });
                              setNotice(
                                `${c.name} now has a full character sheet. Open Character sheets & rolls to play.`,
                              );
                            })}
                          >
                            Create full sheet from profile
                          </button>
                          <button
                            className="portal-text-button"
                            onClick={async () => {
                              if (
                                profileDirty &&
                                !(await requestConfirm({
                                  title: "Discard unsaved profile changes?",
                                  body: "You are about to edit another character.",
                                  tone: "discard",
                                }))
                              )
                                return;
                              setProfileBaseline({
                                name: c.name,
                                description: c.description,
                                portrait: c.portrait,
                              });
                              setProfileSource("");
                              setEditId(c.id);
                              setProfileName(c.name);
                              setDescription(c.description);
                              setPortrait(c.portrait);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="portal-icon-button"
                            aria-label={`Delete character ${c.name}`}
                            disabled={busy}
                            onClick={remove("character", c.id)}
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                  <form
                    className="portal-card portal-form profile-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => {
                        await accountRequest("character", {
                          ...(editId ? { id: editId } : {}),
                          name: profileName,
                          description,
                          portrait,
                        });
                        setProfileBaseline({ name: "", description: "", portrait: "" });
                        setProfileSource("");
                        setEditId("");
                        setProfileName("");
                        setDescription("");
                        setPortrait("");
                        await reload();
                      });
                    }}
                  >
                    <h3>{editId ? "Edit character profile" : "Save a character profile"}</h3>
                    {!editId && (
                      <label>
                        Start from a current character (optional)
                        <select
                          value={profileSource}
                          onChange={async (e) => {
                            const source = e.target.value;
                            const p = economy.purses.find((p) => p.id === source);
                            if (
                              p &&
                              profileDirty &&
                              !(await requestConfirm({
                                title: "Discard unsaved profile changes?",
                                body: "You are about to start from another character.",
                                tone: "discard",
                              }))
                            )
                              return;
                            setProfileSource(source);
                            if (p) {
                              setProfileName(p.name);
                              setPortrait(p.portrait || "");
                              setDescription("");
                            }
                          }}
                        >
                          <option value="">Choose a character or enter one below</option>
                          {economy.purses
                            .filter(
                              (p) =>
                                p.kind === "character" &&
                                (seat.role === "dm" || seat.purseIds.includes(p.id)),
                            )
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Character name
                      <input
                        value={profileName}
                        required
                        maxLength={80}
                        onChange={(e) => setProfileName(e.target.value)}
                      />
                    </label>
                    <label>
                      Notes
                      <textarea
                        value={description}
                        maxLength={2000}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                    </label>
                    <label>
                      Portrait (optional, PNG/JPEG/WebP, up to 350 KB)
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          void run(async () => {
                            if (f.size > 350000) throw new Error("Choose a portrait below 350 KB.");
                            const data = await new Promise<string>((resolve, reject) => {
                              const reader = new FileReader();
                              reader.onload = () => resolve(String(reader.result));
                              reader.onerror = () =>
                                reject(new Error("Could not read the portrait."));
                              reader.readAsDataURL(f);
                            });
                            setPortrait(data);
                          });
                        }}
                      />
                    </label>
                    {portrait && (
                      <div className="portal-actions">
                        <img className="portal-portrait" src={portrait} alt="Selected portrait" />
                        <button type="button" onClick={() => setPortrait("")}>
                          Remove portrait
                        </button>
                      </div>
                    )}
                    <div className="portal-actions">
                      <button className="portal-button" disabled={busy}>
                        Save profile
                      </button>
                      {editId && (
                        <button
                          type="button"
                          className="portal-button secondary"
                          onClick={async () => {
                            if (
                              profileDirty &&
                              !(await requestConfirm({
                                title: "Discard unsaved character profile changes?",
                                tone: "discard",
                              }))
                            )
                              return;
                            setProfileBaseline({ name: "", description: "", portrait: "" });
                            setProfileSource("");
                            setEditId("");
                            setProfileName("");
                            setDescription("");
                            setPortrait("");
                          }}
                        >
                          Cancel edit
                        </button>
                      )}
                    </div>
                  </form>
                </section>
              </div>
              <div {...panel("profile")}>
                <div id="account-profile">
                  <ProfileControls profile={library.profile} onSaved={reload} />
                </div>
                <div id="account-community">
                  <CommunityControls profileRevision={library.profile.revision} />
                </div>
                <section id="account-recovery" className="portal-callout">
                  <div>
                    <ShieldCheck />
                    <h2>Account recovery</h2>
                    <p>
                      {library.hasRecoveryKey
                        ? "A recovery key is set. Keep it outside the app."
                        : "Save a recovery key now so you can recover a forgotten password."}{" "}
                      Generating another invalidates the old key. Email reset is not enabled.
                    </p>
                    <p className="portal-subtle">
                      Signed in as {library.user.email}. Signing out keeps device copies, while
                      removing account-resumed connections from this device.
                    </p>
                  </div>
                  <button
                    className="portal-button secondary"
                    disabled={busy}
                    onClick={action(async () => {
                      if (
                        library.hasRecoveryKey &&
                        !(await requestConfirm({
                          title: "Replace your key?",
                          body: "Your old key will stop working. Save the replacement before leaving this screen.",
                          tone: "danger",
                          confirmLabel: "Replace recovery key",
                        }))
                      )
                        return;
                      const r = await accountRequest<{ key: string }>("recovery-key", {});
                      setKey(r.key);
                      await reload();
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    })}
                  >
                    {library.hasRecoveryKey ? "Replace recovery key" : "Create recovery key"}
                  </button>
                </section>
                <SignInEmail email={library.user.email} onSaved={reload} />
              </div>
              <div {...panel("backups")}>
                <section id="account-backups" className="portal-account-section">
                  <div className="portal-section-title">
                    <div>
                      <p className="portal-eyebrow">PRIVATE TO YOUR ACCOUNT</p>
                      <h2>Cloud backups</h2>
                      <p className="portal-subtle">
                        Check the campaign, backup date and contents before restoring. Private PDF
                        books stay on the device that imported them.
                      </p>
                    </div>
                    <div className="portal-actions">
                      <button
                        className="portal-button"
                        disabled={busy || seat.role !== "dm" || !economy.ready}
                        onClick={action(async () => {
                          await economy.download();
                          setDownloadTick((n) => n + 1);
                          setNotice(
                            "A copy of the open campaign is downloaded. Keep it somewhere safe; Settings → Device backups → Import reads it.",
                          );
                        })}
                      >
                        <Download size={16} /> Download a copy
                      </button>
                      <button
                        className="portal-button secondary"
                        disabled={busy || seat.role !== "dm" || !economy.ready}
                        onClick={action(async () => {
                          // The server refuses a rotation that was not confirmed (backup-rotation.mjs).
                          if (
                            backupRotation &&
                            !(await requestConfirm({
                              title: "Replace your oldest online backup?",
                              body: `This replaces your oldest online backup of ${currentCampaignName} from ${backupDate(backupRotation.created_at)} (“${backupRotation.name}”). Online backups are limited to ${backupLimit} per campaign. Use Download it first to keep a copy on your device.`,
                              confirmLabel: "Save and replace",
                            }))
                          )
                            return;
                          await saveAccountBackup(backupRotation?.id);
                          await reload();
                          setNotice(
                            backupRotation
                              ? `A new private cloud backup is saved. It replaced “${backupRotation.name}” from ${backupDate(backupRotation.created_at)}.`
                              : "A new private cloud backup is saved. Earlier backups were kept.",
                          );
                        })}
                      >
                        <Plus size={16} /> Save current campaign
                      </button>
                    </div>
                  </div>
                  <div className="portal-backup-limit" data-testid="backup-limit-note">
                    <p>
                      <strong>Online backups are limited to {backupLimit} per campaign.</strong> A
                      downloaded file is the safest long-term copy: keep one on your device or
                      another drive. Settings → Device backups → Import reads it.
                    </p>
                    {seat.role === "dm" && economy.ready && (
                      <p className="portal-backup-limit-detail">
                        {lastDownload
                          ? `This device last downloaded ${currentCampaignName} on ${backupDate(lastDownload)}.`
                          : `This device has not downloaded ${currentCampaignName} yet.`}
                        {(!lastDownload || Date.now() - lastDownload > DOWNLOAD_REMINDER_MS) &&
                          " Consider downloading a fresh copy."}
                      </p>
                    )}
                    {backupRotation && (
                      <div className="portal-backup-rotation" role="status" data-testid="backup-rotation-notice">
                        <p>
                          This replaces your oldest online backup of {currentCampaignName} from{" "}
                          {backupDate(backupRotation.created_at)} (“{backupRotation.name}”) when you
                          save again.
                        </p>
                        <button
                          className="portal-button secondary small"
                          disabled={busy}
                          onClick={action(() => downloadBackup(backupRotation))}
                        >
                          <Download size={16} /> Download it first
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="portal-subtle">
                    Manual recovery copies, separate from live campaigns. Each save keeps a new
                    version. Restoring creates a new device campaign. PDFs and extracted reference
                    content stay device-local; protected saves use the existing encrypted device
                    tools. Deletion copies also offer shared recovery, including encounter and roll
                    history. Restored rooms start with only you as DM and remain view-only until you
                    resume play. Historical import proposals and account links are kept in recovery
                    records; invite players again for new assignments.
                  </p>
                  <div className="portal-backup-list">
                    {library.backups.map((b) => (
                      <article key={b.id}>
                        <div>
                          <h3>{b.name}</h3>
                          <p>{new Date(b.created_at).toLocaleString()}</p>
                          {backupRotation?.id === b.id && (
                            <p className="portal-backup-tag">Replaced by your next save of this campaign</p>
                          )}
                        </div>
                        <div className="portal-actions">
                          <BackupPreview id={b.id} shared={!!b.shared_recovery} />
                          {!!b.shared_recovery && (
                            <button
                              className="portal-button secondary"
                              disabled={busy || library.hosting?.atLimit === true}
                              title={
                                library.hosting?.atLimit
                                  ? `You can host up to ${library.hosting.limit} online campaigns. ${HOSTING_LIMIT_HELP}`
                                  : undefined
                              }
                              onClick={action(async () => {
                                if (!(await confirmContextChange())) return;
                                const { payload } = await accountRequest<{ payload: unknown }>(
                                  "read-backup",
                                  { id: b.id },
                                );
                                if (
                                  await requestConfirm({
                                    title: "Restore shared records?",
                                    body: backupConfirmation(accountBackupSummary(payload), true),
                                    confirmLabel: "Restore shared records",
                                  })
                                )
                                  await restoreSharedAccountBackup(b.id);
                              })}
                            >
                              Restore shared records
                            </button>
                          )}
                          <button
                            className="portal-button secondary"
                            disabled={busy}
                            onClick={action(async () => {
                              if (!(await confirmContextChange())) return;
                              const { payload } = await accountRequest<{ payload: unknown }>(
                                "read-backup",
                                { id: b.id },
                              );
                              if (
                                await requestConfirm({
                                  title: "Restore as a new device campaign?",
                                  body: backupConfirmation(accountBackupSummary(payload), false),
                                  confirmLabel: "Restore as new",
                                })
                              )
                                await restoreAccountBackup(b.id, b.name);
                            })}
                          >
                            Restore as new
                          </button>
                          <button
                            aria-label={`Download ${b.name}`}
                            className="portal-button secondary"
                            disabled={busy}
                            onClick={action(() => downloadBackup(b))}
                          >
                            <Download size={16} /> Download
                          </button>
                          <button
                            aria-label={`Delete backup ${b.name}`}
                            className="portal-icon-button"
                            disabled={busy}
                            onClick={remove("backup", b.id)}
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                  {!library.backups.length && (
                    <div className="portal-empty">
                      No cloud backups yet. Local saves are still available in the app’s settings.
                    </div>
                  )}
                </section>
                <div id="account-reports">
                  <AccountSessionRecords />
                </div>
              </div>
              <div {...panel("support")}>
                <section id="account-support">
                  <BugReports
                    key={library.user.id}
                    userId={library.user.id}
                    role={library.user.role}
                  />
                </section>
              </div>
              {tabs.includes("field-monitor") && (
                <div {...panel("field-monitor")}>
                  <OwnerMonitor key={library.user.id} />
                  {import.meta.env.VITE_MOBILE === "true" && (
                    <MobileOwnerWidget
                      key={library.user.id}
                      name={library.user.name}
                      email={library.user.email}
                    />
                  )}
                </div>
              )}
              {tabs.includes("administration") && (
                <div {...panel("administration")}>
                  <div id="account-administration">
                    {(library.user.role === "owner" || library.user.role === "admin") && (
                      <ServerMonitor />
                    )}
                    {library?.user.role === "owner" && <OwnerControls />}
                    {library && library.user.role !== "member" && (
                      <div id="account-member-management">
                        <StaffControls userId={library.user.id} role={library.user.role} />
                        <CommunityReports />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          {loading ? (
            <p role="status">Opening your library…</p>
          ) : (
            !library && (
              <>
                <div className="portal-auth-layout">
                  <section className="portal-card" id="account-sign-in">
                    <div className="portal-tabs">
                      <button
                        className={mode === "signin" ? "selected" : ""}
                        aria-pressed={mode === "signin"}
                        onClick={() => switchMode("signin")}
                      >
                        Sign in
                      </button>
                      <button
                        className={mode === "signup" ? "selected" : ""}
                        aria-pressed={mode === "signup"}
                        onClick={() => switchMode("signup")}
                      >
                        Create account
                      </button>
                    </div>
                    <h2>
                      {mode === "recover"
                        ? "Use a recovery key"
                        : mode === "signup"
                          ? "Create an account"
                          : "Sign in"}
                    </h2>
                    {mode === "recover" && (
                      <p className="portal-subtle">
                        Enter your email, recovery key and new password. Email resets aren’t
                        available.
                      </p>
                    )}
                    {mode === "signup" && (
                      <p className="portal-subtle">
                        Use the same account on your other devices to reopen saved campaigns and
                        characters. Signing in leaves device campaigns where they are. You choose
                        whether to make a cloud backup.
                      </p>
                    )}
                    <form onSubmit={authSubmit} className="portal-form">
                      {mode === "signup" && (
                        <label>
                          Display name
                          <input
                            required
                            maxLength={60}
                            autoComplete="nickname"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                          />
                        </label>
                      )}
                      <label>
                        Email
                        <input
                          required
                          type="email"
                          autoComplete="email"
                          maxLength={254}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </label>
                      {mode === "recover" && (
                        <label>
                          Recovery key
                          <input
                            required
                            autoComplete="off"
                            value={recoveryInput}
                            onChange={(e) => setRecoveryInput(e.target.value)}
                          />
                        </label>
                      )}
                      <label>
                        {mode === "recover" ? "New password" : "Password"}
                        <input
                          required
                          type="password"
                          minLength={mode === "signin" ? 1 : 12}
                          maxLength={128}
                          autoComplete={mode === "signin" ? "current-password" : "new-password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </label>
                      {mode !== "signin" && (
                        <p className="portal-subtle">
                          Use at least 12 characters. A password manager can save your password and
                          recovery key.
                        </p>
                      )}
                      {mode === "signup" && (
                        <p className="portal-subtle">
                          See what an account stores and how to delete it in the{" "}
                          <Link to="/privacy">privacy policy</Link>.
                        </p>
                      )}
                      <HumanCheck
                        key={mode}
                        ref={humanCheck}
                        action={
                          mode === "signup" ? "signup" : mode === "recover" ? "recover" : "signin"
                        }
                      />
                      <button className="portal-button" disabled={busy}>
                        {busy
                          ? "Please wait…"
                          : mode === "signup"
                            ? "Create account"
                            : mode === "recover"
                              ? "Reset password"
                              : "Sign in"}
                        <ArrowRight size={17} />
                      </button>
                    </form>
                    {error && (
                      <p className="portal-message error account-auth-error" role="alert">
                        {error}
                      </p>
                    )}
                    <button
                      className="portal-text-button"
                      onClick={() => switchMode(mode === "recover" ? "signin" : "recover")}
                    >
                      {mode === "recover"
                        ? "Back to sign in"
                        : "Forgot your password? Use a recovery key"}
                    </button>
                  </section>
                  <aside className="portal-auth-aside">
                    <Users size={40} />
                    <h2>Joining your DM’s game?</h2>
                    <p>
                      If you have your DM’s current invitation, you can join as a guest without an
                      account.
                    </p>
                    <p>
                      Signing in doesn’t upload any campaign automatically. Your PDFs stay on your
                      device.
                    </p>
                    <Link to="/share">Join as a guest →</Link>
                    <h2>Trouble signing in?</h2>
                    <p>
                      Email support with the step that failed. Keep your password and recovery key
                      private. <a href={SUPPORT_MAILTO}>Contact support</a>
                    </p>
                  </aside>
                </div>
                <section id="account-support">
                  <BugReports key="guest" />
                </section>
              </>
            )
          )}
        </div>
      </div>
    </Website>
  );
}
