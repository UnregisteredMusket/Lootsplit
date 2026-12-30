export type RoomLifecycle = { closed?: boolean; viewOnly?: boolean; live?: boolean };

/** Presentation only. These labels never grant access or change room/turn state. */
export function roomLifecycleLabels(room: RoomLifecycle) {
  return {
    mode: room.live === undefined ? "Shared" : room.live ? "Live" : "Turn-based",
    room: room.closed ? "Room closed" : "Room online",
    play: room.closed
      ? "Play stopped · player access revoked"
      : room.viewOnly
        ? "Between sessions · players view only"
        : "Play active",
  };
}

export type RoomStatusInput = RoomLifecycle & {
  joined: boolean;
  mine?: boolean;
  who?: string;
  pending: number;
  staged?: number;
  status: "local" | "synced" | "pending" | "saving" | "attention";
  lastSync?: number;
  error?: string;
};

/** A server draft is recoverable turn work, never a committed campaign change. */
export function roomSaveDetail(state: RoomStatusInput, { online = true } = {}) {
  if (!state.joined || state.lastSync === 0) return "";
  if (!online)
    return state.pending
      ? "You’re offline. Keep this page open. Check Pending changes and any receipts before you retry. Export a recovery copy if one is available."
      : "Reconnect to confirm the latest campaign state.";
  if (state.pending) {
    if (state.error || state.status === "attention")
      return "Update unconfirmed. Check the receipt before repeating the action. If it’s still pending, retry that action from the pending list.";
    if (!state.live && state.staged === state.pending)
      return "Draft saved. The room has your draft. Submit your turn to apply the changes and pass control.";
    return state.live
      ? "Waiting for the room to confirm your change."
      : "Your changes are here. Keep this page open until the room confirms your draft.";
  }
  return "";
}

/** Keep connection, play permission and save acknowledgement separate. */
export function roomStatusLabels(
  state: RoomStatusInput,
  { online = true, ready = true, ephemeral = false } = {},
) {
  if (!state.joined)
    return {
      mode: ephemeral ? "Guest" : "Local",
      room: "No shared room",
      play: ephemeral ? "Join a room to play" : "DM device campaign",
      save: !ready ? "Opening campaign…" : ephemeral ? "In this document only" : "Saved on this device",
      turn: "",
    };
  const lifecycle = roomLifecycleLabels(state);
  const unverified = state.lastSync === 0;
  const pending = state.pending
    ? `${state.pending} ${state.live ? "unsynced change" : "unfinished turn action"}${state.pending === 1 ? "" : "s"}`
    : "";
  const save = !online
    ? ["Offline", pending || "No new server confirmation"].join(" · ")
    : state.status === "attention" || state.error
      ? ["Needs attention", pending].filter(Boolean).join(" · ")
      : state.status === "saving"
        ? ["Saving…", pending].filter(Boolean).join(" · ")
        : pending || (unverified ? "Connecting…" : "Saved to room");
  return {
    ...lifecycle,
    room: unverified ? "Checking room…" : !online ? "Room status unavailable" : lifecycle.room,
    play: unverified
      ? "Checking play state…"
      : !online
        ? `Last known: ${lifecycle.play.toLowerCase()}`
        : lifecycle.play,
    save,
    turn:
      unverified || !online || state.viewOnly || state.closed || state.live
        ? ""
        : state.mine
          ? "Your turn"
          : `Waiting for ${state.who || "the current player"}`,
  };
}

/**
 * A shared room with nothing to report: connected, confirmed, in play and with no pending or
 * recovery work. Only then may the status card collapse into the header pill (plan P4).
 */
export function roomHealthy(
  state: RoomStatusInput & { recoveries?: unknown[]; unverifiedRecoveries?: number },
  online = true,
) {
  return (
    state.joined &&
    online &&
    !!state.lastSync &&
    state.status === "synced" &&
    !state.pending &&
    !state.error &&
    !state.viewOnly &&
    !state.closed &&
    !state.recoveries?.length &&
    !state.unverifiedRecoveries &&
    !roomSaveDetail(state, { online })
  );
}
