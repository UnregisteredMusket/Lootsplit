export type EconomyMutationOutcome = { status: "committed" | "pending" };

/** A rejected write must remain a rejection; an accepted queue is a distinct success. */
export async function acceptedMutation(
  work: () => Promise<unknown>,
  pending: () => boolean,
): Promise<EconomyMutationOutcome> {
  await work();
  return { status: pending() ? "pending" : "committed" };
}

export function mutationNotice(outcome: EconomyMutationOutcome, committed = "Saved.") {
  return outcome.status === "pending"
    ? "Pending: not applied yet. Submit your turn, or check Pending changes in Multiplayer, before you count it as done."
    : committed;
}
