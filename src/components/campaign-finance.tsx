import { bankForLoanNote } from "@/lib/quire/services";
import { finishingCharacters } from "@/lib/quire/character-position";
import { loanRecordId, loanRequestRecordId } from "@/lib/quire/finance-record-links";
import { TradeSeasonReview } from "./trade-season-review";
import { useDraftGuard } from "@/lib/quire/use-draft-guard";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { CoinAmountInput, FinanceReadiness } from "./finance-input";
import { AppLink } from "./app-link";
import { useDisclosureAnchor } from "@/lib/help/use-disclosure-anchor";
import { useState } from "react";
import { toast } from "sonner";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { readFinance, type Terms, type Debt } from "@/lib/quire/finance";
import { formatCopper, toCopper } from "@/lib/quire/money";
import type { CommandInput } from "@/lib/quire/commands";
import { Button } from "./ui";
import { Disclosure } from "./disclosure";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { downtimePreviewStale } from "@/lib/quire/downtime-preview";
const defaults: Terms = {
  name: "",
  purseId: "",
  lenderId: "",
  rateBps: 0,
  periodDays: 30,
  compound: false,
  payment: 0,
};
export function CampaignFinance({
  section = "all",
}: {
  section?: "all" | "bank" | "downtime" | "settings";
}) {
  const anchorRef = useDisclosureAnchor("campaign-finance");
  const { journal, purses, holdings, shops, stock, loans: requests, commandOutcome } = useEconomy();
  const seat = useSeat();
  const f = readFinance(journal.finance),
    pending = f.downtime.find((d) => d.status === "pending");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [terms, setTerms] = useState<Terms>(defaults),
    [editing, setEditing] = useState(""),
    [source, setSource] = useState("");
  const [principal, setPrincipal] = useState(1000),
    [days, setDays] = useState(pending?.days ?? 7),
    [name, setName] = useState(pending?.name ?? "Between sessions");
  const [advanceSeason, setAdvanceSeason] = useState(
    pending ? !!pending.quote.tradeSeason : !!journal.tradeEconomy?.settings.enabled,
  );
  const [seasonBefore, setSeasonBefore] = useState(advanceSeason);
  const [loanEntryRevision, setLoanEntryRevision] = useState(0),
    [ruleEntryRevision, setRuleEntryRevision] = useState(0);
  const [repay, setRepay] = useState<Record<string, string>>({});
  const [rule, setRule] = useState({
    id: "",
    name: "",
    purseId: "",
    kind: "income" as "income" | "expense",
    copper: 100,
    periodDays: 1,
    holdingId: "",
    active: true,
  });
  const [downtimeBefore, setDowntimeBefore] = useState({
    name: pending?.name ?? "Between sessions",
    days: pending?.days ?? 7,
  });
  const [termsBefore, setTermsBefore] = useState<Terms>(defaults),
    [principalBefore, setPrincipalBefore] = useState(1000),
    [ruleBefore, setRuleBefore] = useState(rule),
    [notice, setNotice] = useState("");
  const termsDirty =
    JSON.stringify(terms) !== JSON.stringify(termsBefore) || principal !== principalBefore;
  const ruleDirty = JSON.stringify(rule) !== JSON.stringify(ruleBefore);
  useDraftGuard(
    termsDirty ||
      ruleDirty ||
      Object.values(repay).some(Boolean) ||
      name !== downtimeBefore.name ||
      days !== downtimeBefore.days ||
      advanceSeason !== seasonBefore,
    "campaign finance",
  );
  // The approve buttons apply the stored preview; once this form is edited away from it they wait
  // for a recalculation, so what is approved is what the form says.
  // A market season is settled only while trade exchanges are on; the tick box is hidden otherwise.
  const seasons = !!journal.tradeEconomy?.settings.enabled;
  const stale = downtimePreviewStale(
    pending && { name: pending.name, days: pending.days, season: !!pending.quote.tradeSeason },
    { name, days, season: advanceSeason && seasons },
    { ...downtimeBefore, season: seasonBefore && seasons },
  );
  if (seat.role !== "dm") return null;
  const run = async (input: CommandInput, done?: () => void) => {
    setBusy(true);
    setError("");
    try {
      const result = await commandOutcome(input);
      done?.();
      const message = mutationNotice(result, "Campaign finances saved.");
      setNotice(message);
      toast.success(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save finances.");
    } finally {
      setBusy(false);
    }
  };
  const owner = terms.purseId || purses[0]?.id || "",
    ruleOwner = rule.purseId || purses[0]?.id || "";
  const accountName = (id: string) => purses.find((p) => p.id === id)?.name || "Missing account";
  const debt = f.loans.reduce((n, l) => n + l.principal + l.interest, 0);
  const cash = purses.reduce((n, p) => n + toCopper(p.coins), 0);
  const inventory = holdings.reduce((n, h) => n + h.quantity * h.unitCopper, 0);
  const edit = async (l: Debt) => {
    if (
      termsDirty &&
      !(await requestConfirm({
        title: "Discard unsaved loan terms?",
        body: "You are about to edit another loan.",
        tone: "discard",
      }))
    )
      return;
    setLoanEntryRevision((v) => v + 1);
    setTerms(l);
    setTermsBefore(l);
    setPrincipalBefore(l.principal);
    setEditing(l.id);
    setSource("");
    setPrincipal(l.principal);
  };
  return (
    <details
      open={section !== "all" ? true : undefined}
      ref={anchorRef}
      className="review-inbox"
      id="campaign-finance"
    >
      <summary>
        {section === "bank"
          ? "Loans & repayments"
          : section === "settings"
            ? "Recurring financial agreements"
            : "Campaign finances & downtime"}
        {pending ? " · Awaiting DM approval" : ""}
      </summary>
      <p className="text-sm text-muted">
        Campaign records only. Uses the existing party/character purses and inventory, independently
        of account character profiles.
      </p>
      <p className="text-sm">
        Coins {formatCopper(cash)} · Inventory value {formatCopper(inventory)} · Outstanding loans{" "}
        {formatCopper(debt)} · In-game day {f.day}
      </p>
      <FinanceReadiness pendingDowntime={!!pending} />
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="character-error">
          {error}
        </p>
      )}
      {(section === "all" || section === "downtime") && (
        <>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={journal.downtimePrompt?.enabled !== false}
              disabled={busy}
              onChange={(e) =>
                void run({
                  kind: "downtime-preference",
                  days: e.target.checked ? Math.max(1, days) : 0,
                })
              }
            />
            Remind me to set downtime before sessions
          </label>
          <Disclosure variant="section" open={pending ? true : undefined} summary="Set downtime & review calculations">
            <form
              className="mt-4 grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run({ kind: "downtime-plan", name, days, advanceSeason }, () => {
                  setDowntimeBefore({ name, days });
                  setSeasonBefore(advanceSeason);
                });
              }}
            >
              <label>
                Downtime description
                <input
                  className="ledger-search w-full"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                In-game days
                <input
                  className="ledger-search w-full"
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                />
              </label>
              {journal.tradeEconomy?.settings.enabled && (
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={advanceSeason}
                    onChange={(e) => setAdvanceSeason(e.target.checked)}
                  />
                  Settle one new market season with this downtime
                </label>
              )}
              <Button disabled={busy} type="submit">
                {pending ? "Recalculate downtime" : "Preview downtime"}
              </Button>
            </form>
            <p className="text-sm text-muted">
              Only complete periods accrue; unused days carry forward. Income settles first, loan
              installments next in creation order, then expenses. Payments never overdraw a purse.
              Interest is charged per completed period before its installment; repayments pay
              interest first. Fractional copper interest carries forward. Approve after review at
              the end of this recorded session, now, or when starting the next session. Session Time
              advances the clock without settling a season.
            </p>
            {pending && (
              <div className="journal-entry">
                <strong>
                  {pending.name} · {pending.days} days · Day {pending.fromDay} →{" "}
                  {pending.fromDay + pending.days}
                </strong>
                <p className="text-sm text-muted">
                  {pending.days} day{pending.days === 1 ? "" : "s"} will pass. Check income,
                  expenses, travel and work in progress. These amounts are still a preview.
                </p>
                <p role="status">
                  Preview only: {pending.days} in-game days · Revenue{" "}
                  {formatCopper(
                    pending.quote.lines
                      .filter((l) => l.kind === "income")
                      .reduce((n, l) => n + l.paid, 0),
                  )}{" "}
                  · Loan installments paid{" "}
                  {formatCopper(
                    pending.quote.lines
                      .filter((l) => l.kind === "loan")
                      .reduce((n, l) => n + l.paid, 0),
                  )}{" "}
                  · Interest added{" "}
                  {formatCopper(pending.quote.lines.reduce((n, l) => n + l.interest, 0))} · Expenses
                  paid{" "}
                  {formatCopper(
                    pending.quote.lines
                      .filter((l) => l.kind === "expense")
                      .reduce((n, l) => n + l.paid, 0),
                  )}{" "}
                  · Unpaid obligations{" "}
                  {formatCopper(pending.quote.lines.reduce((n, l) => n + l.unpaid, 0))}. Settlement
                  order remains income, loans in creation order, then expenses.
                </p>
                {pending.quote.downtimeActivities && (
                  <div className="journal-entry">
                    <h3>Hourly activity resources</h3>
                    <p>
                      {pending.quote.downtimeActivities.window.settings.hoursPerDay} usable hours
                      per character per day. Ship travel consumes no personal hours. Training uses{" "}
                      {pending.quote.downtimeActivities.window.settings.trainingHoursPerDay} hours
                      per displayed training day.
                    </p>
                    {pending.quote.downtimeActivities.window.budgets.map((b) => (
                      <p key={b.purseId}>
                        {purses.find((p) => p.id === b.purseId)?.name}:{" "}
                        {(b.totalMinutes - b.committedMinutes) / 60} unallocated hours ·{" "}
                        {b.committedMinutes / 60} committed to property work / away activities
                      </p>
                    ))}
                  </div>
                )}
                {finishingCharacters(
                  { purses, journal },
                  (pending.fromDay + pending.days) * 1440 + (f.minuteOfDay ?? 0),
                ).map((s) => (
                  <p key={s.purseId}>
                    {purses.find((p) => p.id === s.purseId)?.name}: completes {s.downtime?.name};
                    restores previous placement.
                  </p>
                ))}
                {pending.quote.lines.map((l) => (
                  <div className="journal-entry" key={l.id}>
                    <strong>
                      {l.name} · {accountName(l.purseId)}
                    </strong>
                    <p className="text-sm">
                      {l.periods} periods · {l.kind === "income" ? "Revenue" : "Payment"}{" "}
                      {formatCopper(l.paid)}
                      {l.kind === "loan"
                        ? ` · Interest added ${formatCopper(l.interest)} · Remaining debt ${formatCopper(l.balance)}`
                        : ""}
                      {l.unpaid ? ` · Unpaid ${formatCopper(l.unpaid)}` : ""}
                    </p>
                  </div>
                ))}
                {pending.quote.market?.map((m) => (
                  <Disclosure variant="inline" key={m.shopId} summary={<>
                      {shops.find((s) => s.id === m.shopId)?.name || "Shop"}:{" "}
                      {m.closed ? "closed" : "open"} after downtime ·{" "}
                      {m.stock.filter((s) => s.after > s.before).length} stock lines topped up.
                    </>}>
                    {m.stock.map((line) => (
                      <p key={line.id}>
                        {stock.find((s) => s.id === line.id)?.name || "Stock record"}: {line.before}{" "}
                        → {line.after}
                        {line.before === line.after ? " · surplus retained" : ""}
                      </p>
                    ))}
                    {stock
                      .filter((s) => s.shopId === m.shopId && s.quantity === null)
                      .map((line) => (
                        <p key={line.id}>{line.name}: unlimited, unchanged.</p>
                      ))}
                  </Disclosure>
                ))}
                {pending.quote.propertyOperations && (
                  <Disclosure variant="inline" open summary="Property work, deliveries & manager orders">
                    {pending.quote.propertyOperations.state.jobs
                      .filter((j) => ["active", "blocked", "completed"].includes(j.status))
                      .map((j) => (
                        <p key={j.id}>
                          {j.name}: {j.status} · {j.message} · labor paid{" "}
                          {formatCopper(j.paidCopper)}
                        </p>
                      ))}
                    {pending.quote.propertyOperations.movements.map((m) => (
                      <p key={m.id}>
                        {m.summary}: {formatCopper(m.copper)}
                      </p>
                    ))}
                    {pending.quote.propertyOperations.notices.map((notice, i) => (
                      <p key={i}>{notice.summary}</p>
                    ))}
                    <p>
                      These property results are applied together with the approved campaign days.
                      Review blocked results before starting the next session.
                    </p>
                  </Disclosure>
                )}
                {(pending.quote.blacksmith || pending.quote.services) && (
                  // One fold for the forge and workshops, so the screen doesn't grow per kind.
                  <Disclosure variant="inline" className="mt-3" open summary={<>
                      Commissions ·{" "}
                      {(pending.quote.blacksmith?.notices.length ?? 0) +
                        (pending.quote.services?.notices.length ?? 0)}{" "}
                      in progress
                    </>}>
                    {pending.quote.blacksmith && (
                      <>
                        <h3>Blacksmith commissions</h3>
                        {pending.quote.blacksmith.notices.map((n) => (
                          <p key={n.orderId}>{n.summary}</p>
                        ))}
                        {!pending.quote.blacksmith.notices.length && (
                          <p>No active smith work; paused orders keep their progress.</p>
                        )}
                      </>
                    )}
                    {pending.quote.services && (
                      <>
                        <h3>
                          Workshop commissions
                          {pending.quote.services.state.orders.some((o) => o.terms.letter) ? " & courier letters" : ""}
                        </h3>
                        {pending.quote.services.notices.map((n) => (
                          <p key={n.orderId}>{n.summary}</p>
                        ))}
                        {!pending.quote.services.notices.length && (
                          <p>No active workshop work; paused orders keep their progress.</p>
                        )}
                      </>
                    )}
                    <p className="text-sm text-muted">
                      Work advances only when you approve this downtime, never by session hours. Finished
                      work waits where it was ordered; a delivered letter lands in the sender's thread with its
                      recipient when you approve, and you answer there as the NPC.
                    </p>
                  </Disclosure>
                )}
                {journal.services?.providers.some((p) => p.kind === "inn") && (
                  <Disclosure variant="inline" className="mt-3" summary="Inn stays · nothing recurring">
                    <p className="text-sm">Stays are booked and paid up front, so downtime charges nothing here.</p>
                  </Disclosure>
                )}
                {pending.quote.tradeSeason && (
                  <TradeSeasonReview quote={pending.quote.tradeSeason} />
                )}
                {!pending.quote.lines.length &&
                  !pending.quote.market?.length &&
                  !pending.quote.propertyOperations &&
                  !pending.quote.blacksmith &&
                  !pending.quote.services &&
                  !pending.quote.tradeSeason && (
                    <p>No active financial agreements; approval advances only in-game time.</p>
                  )}
                {pending.quote.balances
                  .filter((b) => b.before !== b.after)
                  .map((b) => (
                    <p className="text-sm" key={b.purseId}>
                      {accountName(b.purseId)}: {formatCopper(b.before)} → {formatCopper(b.after)}
                    </p>
                  ))}
                <p className="text-sm">
                  Review these amounts, then use{" "}
                  <AppLink href="#sessions">
                    Approve downtime & start session in Play sessions
                  </AppLink>
                  . Or approve below at this session's end. Changed funds, agreements, goods or
                  stock require a fresh preview; your description and days remain available for
                  recalculation.
                </p>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run({ kind: "downtime-cancel", downtimeId: pending.id })}
                >
                  Cancel downtime
                </Button>
                {stale && (
                  <p role="alert" data-testid="downtime-stale">
                    {stale}
                  </p>
                )}
                <Button
                  disabled={busy || !!stale}
                  onClick={() =>
                    void run({ kind: "downtime-apply", downtimeId: pending.id, endSession: false })
                  }
                >
                  Approve downtime now
                </Button>
                {journal.sessions.some((s) => !s.endedAt) && (
                  <Button
                    disabled={busy || !!stale}
                    onClick={() =>
                      void run({ kind: "downtime-apply", downtimeId: pending.id, endSession: true })
                    }
                  >
                    Approve downtime & end recorded session
                  </Button>
                )}
              </div>
            )}
          </Disclosure>
        </>
      )}
      {(section === "all" || section === "bank") && (
        <Disclosure variant="section" open={section === "bank" ? true : undefined} summary={<>
            Loans & repayments · {f.loans.filter((l) => l.principal + l.interest > 0).length}{" "}
            outstanding
          </>}>
          {f.loans.map((l) => (
            <div className="journal-entry" key={l.id} id={loanRecordId(l.id)}>
              <strong>
                {l.name} · {accountName(l.purseId)}
              </strong>
              <p className="text-sm">
                Principal {formatCopper(l.principal)} · Interest {formatCopper(l.interest)} · Repaid{" "}
                {formatCopper(l.paid)} · Overdue {formatCopper(l.due)}
              </p>
              <p className="text-sm text-muted">
                {l.rateBps / 100}% {l.compound ? "compound" : "simple"} every {l.periodDays} days ·
                Installment {formatCopper(l.payment)} · {l.carryDays} days carried · Lender:{" "}
                {l.lenderId ? accountName(l.lenderId) : "External / NPC lender"}
              </p>
              {requests.some(
                (request) => request.id === l.sourceLoanId && request.purseId === l.purseId,
              ) && (
                <AppLink href={`/features/bank#${loanRequestRecordId(l.sourceLoanId!)}`}>
                  View original loan request
                </AppLink>
              )}
              {l.principal + l.interest > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy || !!pending} variant="secondary" onClick={() => void edit(l)}>
                    Edit terms
                  </Button>
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(
                        { kind: "finance-repay", loanId: l.id, copper: Number(repay[l.id]) },
                        () => setRepay((v) => ({ ...v, [l.id]: "" })),
                      );
                    }}
                  >
                    <CoinAmountInput
                      label={`Repayment in copper for ${l.name}`}
                      min={1}
                      max={l.principal + l.interest}
                      value={repay[l.id] || ""}
                      onChange={(raw) => setRepay((v) => ({ ...v, [l.id]: raw }))}
                    />
                    {Number.isSafeInteger(Number(repay[l.id])) && Number(repay[l.id]) > 0 && (
                      <p>
                        Interest first {formatCopper(Math.min(l.interest, Number(repay[l.id])))} ·
                        Principal {formatCopper(Math.max(0, Number(repay[l.id]) - l.interest))} ·
                        Remaining debt{" "}
                        {formatCopper(l.principal + l.interest - Number(repay[l.id]))}. The final
                        operation checks available funds.
                      </p>
                    )}
                    <Button disabled={busy || !!pending} type="submit">
                      Record repayment
                    </Button>
                  </form>
                </div>
              ) : (
                <small>Paid in full</small>
              )}
            </div>
          ))}
          {requests
            .filter((r) => r.status === "approved" && !f.loans.some((l) => l.sourceLoanId === r.id))
            .map((r) => (
              <div key={r.id} className="journal-entry">
                <p>
                  Earlier approved loan: {r.note} · {formatCopper(r.copper)}
                  {bankForLoanNote({ journal }, r.note)?.link?.loan
                    ? ` · names ${bankForLoanNote({ journal }, r.note)!.name}: its terms fill the form`
                    : ""}
                </p>
                <Button
                  disabled={busy || !!pending}
                  variant="secondary"
                  onClick={async () => {
                    if (
                      termsDirty &&
                      !(await requestConfirm({
                        title: "Discard unsaved loan terms?",
                        body: "You are about to record this existing debt.",
                        tone: "discard",
                      }))
                    )
                      return;
                    // A request opened from a bank link starts from that bank's terms (NPC services).
                    const bankTerms = bankForLoanNote({ journal }, r.note)?.link?.loan;
                    const next = {
                      ...defaults,
                      ...(bankTerms
                        ? { rateBps: bankTerms.rateBps, periodDays: bankTerms.periodDays, compound: bankTerms.compound }
                        : {}),
                      name: r.note.slice(0, 100),
                      purseId: r.purseId,
                    };
                    setLoanEntryRevision((v) => v + 1);
                    setTerms(next);
                    setTermsBefore(next);
                    setPrincipalBefore(r.copper);
                    setPrincipal(r.copper);
                    setSource(r.id);
                    setEditing("");
                  }}
                >
                  Track existing debt (no new coins)
                </Button>
              </div>
            ))}
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const t = { ...terms, purseId: owner };
              void run(
                editing
                  ? { kind: "finance-terms", loanId: editing, terms: t }
                  : {
                      kind: "finance-loan",
                      terms: t,
                      principal,
                      ...(source ? { sourceLoanId: source } : {}),
                    },
                () => {
                  setLoanEntryRevision((v) => v + 1);
                  setEditing("");
                  setSource("");
                  setTerms(defaults);
                  setTermsBefore(defaults);
                  setPrincipal(1000);
                  setPrincipalBefore(1000);
                },
              );
            }}
          >
            <h3>
              {editing
                ? "Edit loan terms"
                : source
                  ? "Record existing debt"
                  : "Create a campaign loan"}
            </h3>
            <fieldset disabled={busy || !!pending} className="grid gap-3">
              <label>
                Loan name
                <input
                  className="ledger-search w-full"
                  required
                  maxLength={100}
                  value={terms.name}
                  onChange={(e) => setTerms({ ...terms, name: e.target.value })}
                />
              </label>
              <label>
                Borrower
                <select
                  className="ledger-search w-full"
                  disabled={!!editing || !!source}
                  aria-label="Borrower"
                  value={owner}
                  onChange={(e) => setTerms({ ...terms, purseId: e.target.value })}
                >
                  {purses.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lender
                <select
                  className="ledger-search w-full"
                  disabled={!!editing || !!source}
                  aria-label="Lender"
                  value={terms.lenderId}
                  onChange={(e) => setTerms({ ...terms, lenderId: e.target.value })}
                >
                  <option value="">External / NPC lender</option>
                  {purses
                    .filter((p) => p.id !== owner)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              {!editing && (
                <CoinAmountInput
                  label="Principal (cp)"
                  resetKey={loanEntryRevision}
                  value={principal}
                  min={1}
                  max={1e12}
                  disabled={!!source}
                  onChange={(raw) => setPrincipal(raw === "" ? NaN : Number(raw))}
                />
              )}
              <label>
                Interest per period (%)
                <input
                  className="ledger-search w-full"
                  type="number"
                  min={0}
                  max={1000}
                  step="0.01"
                  required
                  value={terms.rateBps / 100}
                  onChange={(e) =>
                    setTerms({ ...terms, rateBps: Math.round(Number(e.target.value) * 100) })
                  }
                />
              </label>
              <label>
                Period (in-game days)
                <input
                  className="ledger-search w-full"
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={terms.periodDays}
                  onChange={(e) => setTerms({ ...terms, periodDays: Number(e.target.value) })}
                />
              </label>
              <CoinAmountInput
                label="Scheduled repayment per period (cp)"
                resetKey={loanEntryRevision}
                value={terms.payment}
                min={0}
                max={1e12}
                onChange={(raw) => setTerms({ ...terms, payment: raw === "" ? NaN : Number(raw) })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={terms.compound}
                  onChange={(e) => setTerms({ ...terms, compound: e.target.checked })}
                />{" "}
                Compound unpaid interest each period
              </label>
              <p className="text-sm text-muted">
                Simple interest uses remaining principal. A zero installment requires manual
                repayment. Creating a new loan transfers its principal immediately; recording an
                earlier approved loan does not credit coins again. Inventory is never sold or seized
                automatically.
              </p>
              <Button type="submit" disabled={!purses.length}>
                {editing
                  ? "Save loan terms"
                  : source
                    ? "Record existing debt"
                    : "Approve & fund loan"}
              </Button>
            </fieldset>
            {(editing || source) && (
              <Button
                variant="secondary"
                onClick={async () => {
                  if (
                    termsDirty &&
                    !(await requestConfirm({ title: "Discard unsaved loan terms?", tone: "discard" }))
                  )
                    return;
                  setLoanEntryRevision((v) => v + 1);
                  setEditing("");
                  setSource("");
                  setTerms(defaults);
                  setTermsBefore(defaults);
                  setPrincipal(1000);
                  setPrincipalBefore(1000);
                }}
              >
                Cancel editing
              </Button>
            )}
          </form>
        </Disclosure>
      )}
      {(section === "all" || section === "settings") && (
        <Disclosure variant="section" open={section === "settings" ? true : undefined} summary="Recurring revenue & expenses">
          {f.rules.map((r) => (
            <div
              className="journal-entry"
              key={r.id}
              id={
                r.holdingId && f.rules.find((x) => x.holdingId === r.holdingId)?.id === r.id
                  ? `property-${encodeURIComponent(r.holdingId)}`
                  : undefined
              }
            >
              <strong>
                {r.name} · {accountName(r.purseId)}
              </strong>
              <p className="text-sm">
                {r.kind} · {formatCopper(r.copper)} every {r.periodDays} days ·{" "}
                {r.active ? "Active" : "Paused"} · {r.carryDays} days carried
                {r.arrears ? ` · Unpaid ${formatCopper(r.arrears)}` : ""}
              </p>
              <Button
                disabled={busy || !!pending}
                variant="secondary"
                onClick={async () => {
                  if (
                    ruleDirty &&
                    !(await requestConfirm({
                      title: "Discard unsaved recurring schedule?",
                      body: "You are about to edit another schedule.",
                      tone: "discard",
                    }))
                  )
                    return;
                  setRuleEntryRevision((v) => v + 1);
                  setRule(r);
                  setRuleBefore(r);
                }}
              >
                Edit schedule
              </Button>
            </div>
          ))}
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                {
                  kind: "finance-rule",
                  rule: { ...rule, id: rule.id || crypto.randomUUID(), purseId: ruleOwner },
                },
                () => {
                  setRuleEntryRevision((v) => v + 1);
                  setRuleBefore({
                    id: "",
                    name: "",
                    purseId: "",
                    kind: "income",
                    copper: 100,
                    periodDays: 1,
                    holdingId: "",
                    active: true,
                  });
                  setRule({
                    id: "",
                    name: "",
                    purseId: "",
                    kind: "income",
                    copper: 100,
                    periodDays: 1,
                    holdingId: "",
                    active: true,
                  });
                },
              );
            }}
          >
            <fieldset disabled={busy || !!pending} className="grid gap-3">
              <h3>{rule.id ? "Edit schedule" : "Add a schedule"}</h3>
              <label>
                Schedule name
                <input
                  className="ledger-search w-full"
                  required
                  maxLength={100}
                  value={rule.name}
                  onChange={(e) => setRule({ ...rule, name: e.target.value })}
                />
              </label>
              <label>
                Campaign account
                <select
                  className="ledger-search w-full"
                  disabled={!!rule.id}
                  aria-label="Campaign account"
                  value={ruleOwner}
                  onChange={(e) => setRule({ ...rule, purseId: e.target.value, holdingId: "" })}
                >
                  {purses.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Type
                <select
                  className="ledger-search w-full"
                  disabled={!!rule.id}
                  aria-label="Type"
                  value={rule.kind}
                  onChange={(e) =>
                    setRule({
                      ...rule,
                      kind: e.target.value as "income" | "expense",
                      holdingId: "",
                    })
                  }
                >
                  <option value="income">Revenue</option>
                  <option value="expense">Expense / recurring payment</option>
                </select>
              </label>
              <CoinAmountInput
                label="Amount per period (cp)"
                resetKey={ruleEntryRevision}
                value={rule.copper}
                min={1}
                max={1e12}
                onChange={(raw) => setRule({ ...rule, copper: raw === "" ? NaN : Number(raw) })}
              />
              <label>
                Every (in-game days)
                <input
                  className="ledger-search w-full"
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={rule.periodDays}
                  onChange={(e) => setRule({ ...rule, periodDays: Number(e.target.value) })}
                />
              </label>
              {rule.kind === "income" && (
                <label>
                  Optional inventory source
                  <select
                    className="ledger-search w-full"
                    aria-label="Optional inventory source"
                    value={rule.holdingId}
                    onChange={(e) => setRule({ ...rule, holdingId: e.target.value })}
                  >
                    <option value="">No inventory link</option>
                    {holdings
                      .filter((h) => h.purseId === ruleOwner)
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={rule.active}
                  onChange={(e) => setRule({ ...rule, active: e.target.checked })}
                />{" "}
                Active
              </label>
              <p className="text-sm text-muted">
                An inventory link requires that holding to remain in the selected account; it does
                not consume or sell items. Pausing stops new accrual and payment attempts while
                retaining unpaid amounts.
              </p>
              <Button type="submit" disabled={!purses.length}>
                Save schedule
              </Button>
            </fieldset>
          </form>
        </Disclosure>
      )}
      {(section === "all" || section === "downtime") && (
        <Disclosure variant="section" summary="Downtime history">
          {[...f.downtime].reverse().map((d) => (
            <Disclosure variant="inline" key={d.id} className="journal-entry" summary={<>
                {d.name} · {d.days} days · {d.status}
              </>}>
              <p className="text-sm">
                Day {d.fromDay} → {d.fromDay + d.days}
                {d.appliedAt
                  ? ` · Applied ${new Date(d.appliedAt).toLocaleString()}`
                  : " · No funds moved"}
              </p>
              {d.quote.lines.map((l) => (
                <p className="text-sm" key={l.id}>
                  {l.name}: {d.status === "applied" ? "Applied" : "Preview"} {formatCopper(l.paid)}{" "}
                  · Interest {formatCopper(l.interest)} · Unpaid {formatCopper(l.unpaid)}
                </p>
              ))}
            </Disclosure>
          ))}
        </Disclosure>
      )}
    </details>
  );
}
