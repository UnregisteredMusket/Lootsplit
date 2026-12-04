// Whether a player's own view lists a purse: shared by `give` (audit 2026-11-10, B2) and
// `trade-offer` (Dec 4 audit, D15), so a player can neither pay nor start a trade with an account
// they can't see, and both refuse it with the same words as an unknown ID.
import type { CloudSeat, CloudTable } from "./cloud.ts";
import { characterVisible } from "./character-position.ts";
import { projectRecord } from "./session-records.ts";

/**
 * True when a player's own view (projectRecord with the party directory, as roomState sends it)
 * lists this purse under its real name. `projected` is a player's client previewing on the
 * table it already received. The ledger, chat and archived sessions name no purse the view
 * lists, so they are left out of the copy that is projected.
 */
export function recipientListed(t: CloudTable, seat: CloudSeat, purseId: string, projected: boolean) {
  const listed = (table: CloudTable) => {
    const p = table.purses.find((x) => x.id === purseId);
    return !!p && characterVisible(table, p);
  };
  if (projected) return listed(t);
  const journal = t.journal ? { ...t.journal, reports: [], editReports: [], entries: [] } : t.journal;
  const view = projectRecord({ ...t, ledger: [], notes: [], journal }, seat, { directory: true });
  return listed(view) && view.purses.find((x) => x.id === purseId)!.name === t.purses.find((x) => x.id === purseId)?.name;
}
