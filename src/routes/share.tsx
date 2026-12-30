import { AppLink } from "@/components/app-link";
import { getServerCloudTable } from "@/lib/quire/cloud-client";
import { useSyncExternalStore } from "react";
import { getCloudTable, subscribeCloudTable } from "@/lib/quire/cloud-client";
import { useEffect, useId, useState } from "react";
import { Link, createFileRoute, useRouterState } from "@tanstack/react-router";
import { CloudTable } from "@/components/cloud-table";
import { Notices } from "@/components/notices";
import { Shell } from "@/components/shell";
import { ManualChat } from "@/components/manual-chat";
import { useChatUnread } from "@/lib/quire/use-chat-unread";
import { ShareChat } from "@/components/share-chat";
import { TableDesk, TableShare } from "@/components/table-share";
import { SyncStatus } from "@/components/sync-status";
import { Fold } from "@/components/ui";
import { RollLog } from "@/components/characters/workspace";
import { useSeat } from "@/lib/quire/seat";

export const Route = createFileRoute("/share")({ component: SharePage });
function SharePage() {
  const [tab, setTab] = useState("room");
  const tabsId = useId();
  const locationSearch = useRouterState({ select: (s) => s.location.searchStr });
  const locationHash = useRouterState({ select: (s) => s.location.hash });
  useEffect(() => {
    const params = new URLSearchParams(locationSearch);
    const chat = !params.has("join") && params.get("chat") === "1";
    if (params.has("join")) setTab("room");
    else if (chat) setTab("chat");
    else {
      const next = new URLSearchParams(locationSearch).get("tab");
      setTab(next && ["room", "chat", "rolls", "notifications"].includes(next) ? next : "room");
    }
  }, [locationSearch]);
  const room = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const seat = useSeat();
  const { count } = useChatUnread();
  const beforeJoining =
    !room.joined && (seat.role !== "dm" || new URLSearchParams(locationSearch).has("join"));
  return (
    <Shell width="prose">
      <div className="multiplayer-heading">
        <p className="eyebrow">Your party, together</p>
        <h1>Campaign</h1>
        <p className="text-sm text-muted">
          Room holds the invitation and the players. Chat keeps the conversation together. Rolls
          shows the shared dice history. Open Alerts for updates that need your attention.
        </p>
      </div>
      <div className="mode-switch mb-5" role="tablist" aria-label="Multiplayer sections">
        {[
          ["room", "Room"],
          ["chat", count ? `Chat · ${count}` : "Chat"],
          ["rolls", "Rolls"],
          ["notifications", "Alerts"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            id={`${tabsId}-${key}-tab`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${tabsId}-${key}-panel`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key!)}
            onKeyDown={(event) => {
              const keys = ["room", "chat", "rolls", "notifications"];
              const current = keys.indexOf(key!);
              const next =
                event.key === "ArrowRight"
                  ? (current + 1) % keys.length
                  : event.key === "ArrowLeft"
                    ? (current + keys.length - 1) % keys.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? keys.length - 1
                        : -1;
              if (next < 0) return;
              event.preventDefault();
              setTab(keys[next]!);
              event.currentTarget.parentElement
                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                [next]?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id={`${tabsId}-room-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-room-tab`}
        hidden={tab !== "room"}
      >
        <CloudTable />
      </div>
      <div
        id={`${tabsId}-chat-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-chat-tab`}
        hidden={tab !== "chat"}
      >
        {/* Chat is the whole tab (plan P8, Q24): full-height history, composer above the nav. */}
        <div className="share-chat-full">
          <ShareChat />
        </div>
      </div>
      <div
        id={`${tabsId}-rolls-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-rolls-tab`}
        hidden={tab !== "rolls"}
      >
        {tab === "rolls" && (
          <div className="character-play campaign-rolls">
            {room.joined ? (
              <RollLog code={room.code} />
            ) : (
              <p className="sheet-card">
                Join an online campaign to see shared rolls.{" "}
                <AppLink href="/characters#dice">Your private dice and roll history →</AppLink>
              </p>
            )}
          </div>
        )}
      </div>
      <div
        id={`${tabsId}-notifications-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-notifications-tab`}
        hidden={tab !== "notifications"}
      >
        <Fold defaultOpen title="Notifications" hint="Turn reminders, messages, and room changes.">
          <Notices />
        </Fold>
      </div>
      {/* Recovery, backups and manual sharing belong to the Room tab only (plan P8). */}
      <div className="campaign-support" hidden={tab !== "room"}>
        {beforeJoining ? (
          // A player who has not joined yet sees one folded group instead of three panels
          // (plan P3); every tool stays inside it and opens in full after joining.
          <Fold
            reveal={locationHash === "connection-recovery"}
            title="Recovery, backups & manual sharing"
            hint="Connection recovery, device backups and file sharing. Most players need these only after joining."
          >
            <SupportTools />
          </Fold>
        ) : (
          <SupportTools />
        )}
      </div>
    </Shell>
  );
}

/** Connection & recovery, device backups and manual sharing (the Campaign screen's support tools). */
function SupportTools() {
  const room = useSyncExternalStore(subscribeCloudTable, getCloudTable, getServerCloudTable);
  const seat = useSeat();
  return (
    <>
          <Fold
            anchorId="connection-recovery"
            title="Connection & recovery"
            hint="Pending changes, retry, and recovery files."
          >
            <SyncStatus />
            <p className="text-sm text-muted">
              Shared changes are saved when the server accepts them. Offline changes stay pending
              until you reconnect.
            </p>
          </Fold>
          <Link to="/settings" className="quick-action mt-4">
            Device backups — view, export & restore →
          </Link>
          <Fold
            title="Manual sharing & files"
            hint="An alternative for playing without an online room."
          >
            <p className="mb-4 text-sm text-muted">
              Online rooms sync automatically. Use these tools for exchanging campaign files in Local
              Mode.
            </p>
            {seat.role === "dm" ? <TableShare /> : null}
            {!room.joined ? (
              <Fold title="Offline messages">
                <ManualChat />
              </Fold>
            ) : null}
            <TableDesk />
          </Fold>
    </>
  );
}
