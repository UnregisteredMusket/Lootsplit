/**
 * Time & downtime › Set downtime & review calculations. A preview is a stored plan for one period;
 * the approve buttons apply that plan, not whatever the form says now. So once this form is edited
 * away from its preview, the preview is out of date and cannot be approved until it is recalculated
 * (desktop review T02: seven days previewed, the box changed to two, and approval still applied
 * seven).
 *
 * Only an edit to this form does that. A preview made elsewhere while the form sits untouched (a
 * journey reviewed on the map, with its own days) is not this form's to question: approving it
 * from here works as before.
 */
export type DowntimePlanForm = { name: string; days: number; season: boolean };

const same = (a: DowntimePlanForm, b: DowntimePlanForm) => a.days === b.days && a.season === b.season && a.name.trim() === b.name.trim();

/**
 * Why the stored preview no longer matches the form, or "" while it may be approved.
 * `calculatedFrom` is the form as it was when it last matched its preview: as the screen opened,
 * or as it was last previewed.
 */
export function downtimePreviewStale(pending: DowntimePlanForm | undefined, form: DowntimePlanForm, calculatedFrom: DowntimePlanForm): string {
  if (!pending || same(form, calculatedFrom) || same(form, pending)) return "";
  const day = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  if (pending.days !== form.days)
    return `This preview is for ${day(pending.days)}; the form now says ${Number.isFinite(form.days) && form.days > 0 ? day(form.days) : "something else"}. Recalculate downtime before approving.`;
  if (pending.season !== form.season) return "This preview was calculated with a different market season choice. Recalculate downtime before approving.";
  return "The downtime description changed after this preview. Recalculate downtime before approving.";
}
