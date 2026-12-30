import { CharacterPlacement } from "./character-placement";
import { companionFundsCommand } from "@/lib/quire/visibility-center";
import { copyName } from "@/lib/quire/duplicate";
import { actingGroups, seatGroups } from "@/lib/quire/party-groups";
import { MapRecordStrip } from "./map-record-strip";
import { characterLocation, characterPosition } from "@/lib/quire/character-position";
import { SearchSelect } from "@/components/search-select";
import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { libraryRecordHref } from "@/lib/quire/library-records";
import { useSeat } from "@/lib/quire/seat";
import { readWorld, npcImportSchema, type Npc } from "@/lib/quire/world-schema";
import { npcAvailableHere, npcController, worldImportFingerprint } from "@/lib/quire/world";
import { readMarketLocations, locationLabel } from "@/lib/quire/shop-locations";
import { canonicalJson } from "@/lib/quire/canonical-json";
import { toCopper, formatCopper } from "@/lib/quire/money";
import { LocationOptions } from "./market-locations";
import { MarketImageUpload } from "./market-image-upload";
import { useWorldTable } from "@/lib/quire/use-world-table";
import { CommandForm, CommandButton } from "./world-tools";
import { Button, Fold } from "./ui";
import { NpcQuestStrip } from "@/components/quests";
import { AppLink } from "./app-link";
import type { CloudTable } from "@/lib/quire/cloud";
import { NpcConversation } from "./npc-conversation";
import { npcServices } from "@/lib/quire/service-hub";
import { serviceKinds } from "@/lib/quire/services-schema";
import { NpcServicesToggle } from "./service-providers";
import { ShareRumour } from "./service-talk";
import { NpcBarterConfigForm } from "./npc-barter-desk";
import { npcAnswersBarter } from "@/lib/quire/npc-barter";
import { npcPinOpensHub } from "@/lib/quire/place-hub";
import { requestConfirm } from "@/lib/quire/confirm-store";
import { useEconomy } from "@/lib/quire/economy-context";
import { groupNpcs, type NpcGrouping } from "@/lib/quire/npc-groups";
import { ItemDetailsFields } from "./item-details-fields";
import { NpcGeneratorPanel } from "./npc-generator-panel";
import { itemDetailsProblem, type ItemDetails } from "@/lib/quire/item-details";

export function LocationNpcs() {
  const t = useWorldTable(),
    world = readWorld(t.journal.world),
    seat = useSeat(),
    dm = seat.role === "dm",
    market = readMarketLocations(t.journal.market);
  const [edit, setEdit] = useState<Npc | null | undefined>(),
    // Duplicate (design Q9): a new NPC editor filled from another NPC, created with Create NPC.
    [template, setTemplate] = useState<Npc | undefined>(),
    [selected, setSelected] = useState(""),
    [importText, setImportText] = useState(""),
    [importError, setImportError] = useState("");
  const npcs = world.npcs.filter((n) => dm || npcAvailableHere(n, t, seatGroups(t, seat))),
    npc = npcs.find((n) => n.id === selected);
  const requestedNpc = useRouterState({ select: (s) => s.location.search.npc });
  useEffect(() => {
    setSelected(typeof requestedNpc === "string" ? requestedNpc : "");
  }, [requestedNpc]);
  // A deep link (?npc=) or a choice opens that conversation first and moves focus to it (P8, Q23).
  const focusTarget = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!npc) return;
    const el = focusTarget.current;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per chosen NPC
  }, [npc?.id]);
  // Sorting the list (owner, 2026-12-08): by tag, by place, or the living and each graveyard.
  const tags = [...new Set(npcs.flatMap((n) => n.tags ?? []))].sort((a, b) => a.localeCompare(b));
  const [groupBy, setGroupBy] = useState<NpcGrouping>(),
    [tagFilter, setTagFilter] = useState("");
  const grouping: NpcGrouping = groupBy ?? (tags.length ? "tag" : "none");
  const listed = (npc ? npcs.filter((n) => n.id !== npc.id) : npcs).filter(
    (n) => !tagFilter || n.tags?.includes(tagFilter),
  );
  const groups = groupNpcs(listed, grouping, market);
  const card = (n: Npc) => (
          <article className="world-card" key={n.id}>
            <div className="world-row">
              {n.portrait && <img width={64} height={64} src={n.portrait} alt={n.name} />}
              <span>
                <h2>
                  <AppLink href={libraryRecordHref("npc", n.id)}>
                    {n.name} <span aria-hidden="true">→</span>
                  </AppLink>
                </h2>
                <p>
                  {characterPosition(
                    t,
                    t.purses.find((p) => p.id === n.id)!,
                  ).inParty
                    ? "In party"
                    : locationLabel(
                        market,
                        characterLocation(
                          t,
                          t.purses.find((p) => p.id === n.id)!,
                        ),
                      )}{" "}
                  · {npcAvailableHere(n, t, seatGroups(t, seat)) ? "Nearby" : "Away / hidden"} ·{" "}
                  {n.barterAllowed ? "Bartering allowed" : "No bartering"}
                </p>
                {n.deceased && (
                  <p className="npc-deceased">
                    Deceased
                    {n.deceased.graveyardId
                      ? ` · rests at ${locationLabel(market, n.deceased.graveyardId)}`
                      : ""}
                  </p>
                )}
                {dm && n.tags?.length ? (
                  <p className="npc-tags" aria-label={`Tags for ${n.name}`}>
                    {n.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </p>
                ) : null}
              </span>
            </div>
            {dm && n.dmNotes ? (
              <details className="npc-dm-notes">
                <summary aria-label={`DM notes for ${n.name}`}>DM notes</summary>
                <p>{n.dmNotes}</p>
              </details>
            ) : null}
            <MapRecordStrip reference={{ kind: "npc", id: n.id }} />
            <NpcQuestStrip npcId={n.id} name={n.name} />
            <details className="npc-record-details">
              <summary aria-label={`Details & actions for ${n.name}`}>Details & actions</summary>
              <div className="world-toolbar">
                <Button onClick={() => setSelected(n.id)}>View & interact</Button>
                {dm && <Button onClick={() => setEdit(n)}>Configure NPC</Button>}
                {dm && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setTemplate(npcCopy(n));
                      setEdit(null);
                    }}
                  >
                    Duplicate NPC
                  </Button>
                )}
              </div>
              <p>{n.description}</p>
              {t.journal.blacksmith?.profiles
                .filter((p) => p.npcId === n.id)
                .map((p) => (
                  <p key={p.shopId}>
                    {p.skill} blacksmith ·{" "}
                    <AppLink href={`/shop/${encodeURIComponent(p.shopId)}`}>
                      Blacksmith services →
                    </AppLink>
                  </p>
                ))}
              {dm && t.journal.blacksmith?.profiles.some((p) => p.npcId === n.id) && (
                <NpcSmithToggle npc={n} />
              )}
              {dm && <NpcServicesToggle npc={n} table={t as unknown as CloudTable} />}
              {dm && n.barterAllowed && (
                <NpcBarterConfigForm key={n.id} npc={n} table={t} />
              )}
            </details>
          </article>
  );
  // An element, not a component type, so open card details survive re-renders.
  const npcCards = (
    <>
      {(npcs.length > 1 || tags.length > 0) && (
        <div className="npc-sort" role="group" aria-label="Sort the NPC list">
          <label>
            Group NPCs by
            <select value={grouping} onChange={(e) => setGroupBy(e.target.value as NpcGrouping)}>
              <option value="none">No grouping</option>
              {dm && <option value="tag">Tag</option>}
              <option value="place">Place</option>
              <option value="status">Living and graveyards</option>
            </select>
          </label>
          {dm && tags.length > 0 && (
            <div className="loot-chips" role="group" aria-label="Show NPCs with a tag">
              <button type="button" className="loot-chip" aria-pressed={!tagFilter} onClick={() => setTagFilter("")}>
                All tags
              </button>
              {tags.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  className="loot-chip"
                  aria-pressed={tagFilter === tag}
                  onClick={() => setTagFilter(tagFilter === tag ? "" : tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {groups.map((g) =>
        g.title === null ? (
          g.npcs.map(card)
        ) : (
          <section key={g.title} aria-label={g.title} className="npc-group">
            <h3>
              {g.title} <span className="text-muted">({g.npcs.length})</span>
            </h3>
            {g.npcs.map(card)}
          </section>
        ),
      )}
      {!listed.length && tagFilter && <p>No NPCs here have the tag {tagFilter}.</p>}
    </>
  );
  let imported: ReturnType<typeof npcImportSchema.parse> | undefined;
  try {
    if (importText) imported = npcImportSchema.parse(JSON.parse(importText));
  } catch {
    /* The retained text is reported in the preview. */
  }
  return (
    <div>
      <p>
        Meet people at {locationLabel(market, market.currentLocationId)}. The DM speaks for NPCs
        unless a player character is assigned as their controller.
      </p>
      <AppLink className="settings-link" href="/features/trading">
        Open Trading & Barter →
      </AppLink>
      <label className="block mt-3">
        Find an NPC
        {/* One picker: it searches names, places and descriptions (the former record search). */}
        <SearchSelect aria-label="Find an NPC" value={selected} onValueChange={setSelected}>
          <option value="">Choose an NPC</option>
          {npcs.map((n) => (
            <option
              key={n.id}
              value={n.id}
              data-keywords={`${(n.tags ?? []).join(" ")} ${n.deceased ? "deceased" : ""} ${n.description.slice(0, 400)}`}
            >
              {n.name} · {locationLabel(market, n.locationId)}
              {n.deceased ? " · deceased" : ""}
            </option>
          ))}
        </SearchSelect>
      </label>
      {npc && (
        <div
          className="npc-focus"
          ref={focusTarget}
          tabIndex={-1}
          role="region"
          aria-label={`${npc.name}, conversation`}
        >
          <NpcInteraction key={npc.id} npc={npc} table={t} />
          {dm && <CharacterPlacement npcId={npc.id} />}
        </div>
      )}
      {dm && (
        <>
          <div className="world-toolbar">
            <Button
              onClick={() => {
                setTemplate(undefined);
                setEdit(null);
              }}
            >
              Create non-party NPC
            </Button>
          </div>
          <Fold title="Generate an NPC" hint="Names, look, motive, coins and goods from your campaign.">
            <NpcGeneratorPanel table={t} />
          </Fold>
          {edit !== undefined && (
            <NpcEditor
              key={edit?.id ?? template?.id ?? "new"}
              npc={edit ?? undefined}
              template={edit ? undefined : template}
              table={t}
              close={() => {
                setEdit(undefined);
                setTemplate(undefined);
              }}
            />
          )}
          <Fold title="Import NPCs">
            <p>
              <a href="/download/location-npcs.sample.json" download>
                Download NPC import example
              </a>{" "}
              ·{" "}
              <a href="/download/world-features.md" download>
                Import instructions
              </a>{" "}
              ·{" "}
              <a href="/download/location-npcs.schema.json" download>
                JSON Schema
              </a>
            </p>
            <label>
              NPC JSON file
              <input
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setImportError("");
                  try {
                    if (f.size > 5_000_000) throw Error("Choose a JSON document up to 5 MB.");
                    setImportText(await f.text());
                  } catch (e) {
                    setImportError(e instanceof Error ? e.message : "Import failed.");
                  }
                }}
              />
            </label>
            <CommandForm
              label="Import reviewed NPCs"
              dirty={!!importText}
              submit={() => {
                if (!imported)
                  throw Error("The NPC document is invalid. Check the import format and fields.");
                return {
                  kind: "npc-import",
                  before: worldImportFingerprint(t),
                  document: imported,
                };
              }}
              onDone={() => setImportText("")}
            >
              <label>
                Import document
                <textarea
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
              </label>
              {importText && (
                <p>
                  {imported
                    ? `${imported.npcs.length} NPCs: ${imported.npcs.map((n) => `${n.name} (${locationLabel(market, n.locationId)}, ${n.inventory.length} inventory lots, ${formatCopper(n.copper)})`).join("; ")}. New accounts and inventory will be created; current NPCs are preserved.`
                    : "Invalid JSON or NPC fields. Your document is retained."}
                </p>
              )}
            </CommandForm>
            {importError && <p role="alert">{importError}</p>}
          </Fold>
          <Fold
            title="Party companion funds"
            hint={`Party ${world.companionFundsVisible ? "can" : "cannot"} see companion NPC funds.`}
          >
            <p>
              A companion is a visible NPC travelling with the party. When this is on, players with
              a character in the party can read each companion's coins and coin history, read-only.
              Hidden NPCs, NPCs elsewhere and exchange treasuries stay private, and an assigned
              controller always sees its NPC's funds.
            </p>
            <p>Party can see companion NPC funds: {world.companionFundsVisible ? "on" : "off"}.</p>
            <CommandButton input={companionFundsCommand(t.journal)}>
              {world.companionFundsVisible
                ? "Keep companion funds private"
                : "Show companion funds to the party"}
            </CommandButton>
          </Fold>
        </>
      )}
      {npc ? (
        npcs.length > 1 && (
          <details className="npc-others">
            <summary>Other people here ({npcs.length - 1})</summary>
            {npcCards}
          </details>
        )
      ) : (
        npcCards
      )}
      {!npcs.length && <p>No NPCs are available at this location.</p>}
    </div>
  );
}
function NpcEditor({
  npc,
  template,
  table,
  close,
}: {
  npc?: Npc;
  /** A new NPC's starting values (Duplicate NPC); the editor still creates a new record. */
  template?: Npc;
  table: CloudTable;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, []);
  const market = readMarketLocations(table.journal?.market),
    [draft, setDraft] = useState<Npc>(
      npc ??
        template ?? {
        id: crypto.randomUUID(),
        name: "",
        description: "",
        locationId: market.currentLocationId ?? "",
        visible: true,
        barterAllowed: false,
        controllerPurseId: null,
      },
    ),
    [copper, setCopper] = useState("0"),
    [uploadBusy, setUploadBusy] = useState(false),
    [tagText, setTagText] = useState((npc ?? template)?.tags?.join(", ") ?? "");
  const graveyards = market.locations.filter((l) => l.graveyard);
  return (
    <section className="world-card" aria-label="NPC editor">
      <h2 ref={heading} tabIndex={-1} style={{ scrollMarginTop: "6rem" }}>
        {npc ? "Configure NPC" : template ? "New non-party NPC (copy)" : "New non-party NPC"}
      </h2>
      <p className="text-sm text-muted">
        Check the name, place, occupation and inventory. Keep anything the party hasn’t learned in
        the DM notes.
      </p>
      <CommandForm
        label={npc ? "Save NPC configuration" : "Create NPC"}
        dirty
        submit={() => {
          if (uploadBusy) throw Error("Wait for the portrait to finish processing.");
          return npc
            ? { kind: "npc-save", before: npc, npc: draft }
            : { kind: "npc-create", npc: draft, copper: Number(copper), inventory: [] };
        }}
        onDone={close}
      >
        <label>
          <input
            type="checkbox"
            checked={draft.blacksmithServices === true}
            onChange={(e) => setDraft({ ...draft, blacksmithServices: e.target.checked })}
          />{" "}
          Offers blacksmith services
        </label>
        <fieldset>
          <legend>Other services</legend>
          {serviceKinds.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={draft.services?.includes(k) === true}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    services: serviceKinds.filter((x) =>
                      x === k ? e.target.checked : draft.services?.includes(x),
                    ),
                  })
                }
              />{" "}
              Offers {k} services
            </label>
          ))}
          <p>Set up the offers on the shop page where this NPC works (Services · Add a service provider).</p>
        </fieldset>
        <p>
          Enable only when this NPC agrees to accept commissions. Configure the linked forge's
          skill, materials, parts and enchantments in its shop.
        </p>
        <label>
          NPC name
          <input
            required
            maxLength={160}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={4000}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </label>
        <label>
          NPC location
          <SearchSelect
            aria-label="NPC location"
            required
            value={draft.locationId}
            onValueChange={(selectedValue) => setDraft({ ...draft, locationId: selectedValue })}
          >
            <option value="">Choose location</option>
            {LocationOptions({ market: market })}
          </SearchSelect>
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.visible}
            onChange={(e) => setDraft({ ...draft, visible: e.target.checked })}
          />
          Visible to players at this location
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.barterAllowed}
            onChange={(e) => setDraft({ ...draft, barterAllowed: e.target.checked })}
          />
          Bartering allowed
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.downtimeTracked === true}
            onChange={(e) => setDraft({ ...draft, downtimeTracked: e.target.checked })}
          />
          Track downtime hours
          <small>
            Party characters and NPCs travelling with the party always get downtime hours. Tick this
            for an NPC outside the party who should get hours too when downtime is approved.
          </small>
        </label>
        <label>
          NPC controller
          <SearchSelect
            aria-label="NPC controller"
            value={draft.controllerPurseId ?? ""}
            onValueChange={(selectedValue) =>
              setDraft({ ...draft, controllerPurseId: selectedValue || null })
            }
          >
            <option value="">Dungeon Master (default)</option>
            {table.purses
              .filter((p) => p.kind === "character" && !p.nonParty && p.control !== "npc")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </SearchSelect>
        </label>
        <p className="text-sm text-muted">
          A delegated controller can speak and accept or counter offers for this NPC. Configuration
          and stock remain DM-controlled.
        </p>
        <label>
          DM notes
          <textarea
            aria-label="NPC DM notes"
            maxLength={2000}
            value={draft.dmNotes ?? ""}
            onChange={(e) => {
              const next = { ...draft };
              if (e.target.value.trim()) next.dmNotes = e.target.value;
              else delete next.dmNotes;
              setDraft(next);
            }}
          />
          <small>Only you see these: motives, secrets, stat notes. Players never do, even when the NPC is visible.</small>
        </label>
        <label>
          Tags
          <input
            aria-label="NPC tags"
            maxLength={400}
            placeholder="Guild, informant, Jungle Saga"
            value={tagText}
            onChange={(e) => {
              setTagText(e.target.value);
              const tags = [
                ...new Map(
                  e.target.value
                    .split(",")
                    .map((x) => x.trim().slice(0, 32))
                    .filter(Boolean)
                    .map((x) => [x.toLocaleLowerCase(), x]),
                ).values(),
              ].slice(0, 12);
              const next = { ...draft };
              if (tags.length) next.tags = tags;
              else delete next.tags;
              setDraft(next);
            }}
          />
          <small>Separate tags with commas (up to 12). Tags sort and filter the NPC list; players never see them.</small>
        </label>
        <fieldset>
          <legend>Deceased</legend>
          <label>
            <input
              type="checkbox"
              checked={!!draft.deceased}
              onChange={(e) => {
                const next = { ...draft };
                if (e.target.checked) next.deceased = graveyards[0] ? { graveyardId: graveyards[0].id } : {};
                else delete next.deceased;
                setDraft(next);
              }}
            />{" "}
            This NPC has died
          </label>
          <small>
            Only you set this; nothing marks an NPC deceased on its own (not even 0 HP). A deceased NPC
            keeps its coins and goods but trades, barters, offers services, takes messages and trains
            no one. Players who can see the NPC see that it died and where it rests.
          </small>
          {draft.deceased && (
            <>
              <label>
                Resting place
                <select
                  aria-label="Graveyard"
                  value={draft.deceased.graveyardId ?? ""}
                  onChange={(e) => {
                    const deceased = { ...draft.deceased };
                    if (e.target.value) deceased.graveyardId = e.target.value;
                    else delete deceased.graveyardId;
                    setDraft({ ...draft, deceased });
                  }}
                >
                  <option value="">No graveyard</option>
                  {graveyards.map((g) => (
                    <option key={g.id} value={g.id}>
                      {locationLabel(market, g.id)}
                    </option>
                  ))}
                </select>
              </label>
              {!graveyards.length && (
                <small>
                  Mark a place as a graveyard in Locations (it doesn't have to be on a map) to give the
                  dead a resting place.
                </small>
              )}
              <label>
                DM note
                <input
                  aria-label="Deceased note"
                  maxLength={300}
                  value={draft.deceased.note ?? ""}
                  onChange={(e) => {
                    const deceased = { ...draft.deceased };
                    if (e.target.value.trim()) deceased.note = e.target.value;
                    else delete deceased.note;
                    setDraft({ ...draft, deceased });
                  }}
                />
              </label>
            </>
          )}
        </fieldset>
        <label>
          Heir
          <select
            aria-label="NPC heir"
            value={draft.heirPurseId ?? ""}
            onChange={(e) => {
              const next = { ...draft };
              if (e.target.value) next.heirPurseId = e.target.value;
              else delete next.heirPurseId;
              setDraft(next);
            }}
          >
            <option value="">No heir: coins and goods are deleted with the NPC</option>
            {table.purses
              .filter((p) => p.kind === "character" && p.id !== draft.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.control === "npc" || p.nonParty ? " (NPC)" : ""}
                </option>
              ))}
          </select>
          <small>If you delete this NPC, its coins, items and properties go to its heir.</small>
        </label>
        {!npc && (
          <label>
            Starting funds (copper)
            <input
              type="number"
              min={0}
              max={1e12}
              step={1}
              required
              value={copper}
              onChange={(e) => setCopper(e.target.value)}
            />
          </label>
        )}
        <MarketImageUpload
          label="NPC portrait"
          value={draft.portrait}
          onChange={(portrait) => setDraft({ ...draft, portrait })}
          onBusyChange={setUploadBusy}
        />
      </CommandForm>
      <Button
        onClick={() => {
          void requestConfirm({
            title: "Close this unsaved NPC draft?",
            tone: "discard",
            confirmLabel: "Discard draft",
          }).then((discard) => discard && close());
        }}
      >
        Close editor
      </Button>
      {npc && <DeleteNpc npc={npc} table={table} onDeleted={close} />}
    </section>
  );
}
/** Delete NPC (owner, 2026-12-08): DM only, after a warning that says where its things go. */
function DeleteNpc({ npc, table, onDeleted }: { npc: Npc; table: CloudTable; onDeleted: () => void }) {
  const { commandOutcome } = useEconomy(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const heir = npc.heirPurseId ? table.purses.find((p) => p.id === npc.heirPurseId) : undefined;
  const purse = table.purses.find((p) => p.id === npc.id);
  const lots = table.holdings.filter((h) => h.purseId === npc.id).length;
  const worth = purse ? formatCopper(toCopper(purse.coins)) : "no coins";
  return (
    <div className="npc-delete">
      <Button
        variant="danger"
        disabled={busy}
        onClick={() => {
          void requestConfirm({
            title: `Delete ${npc.name}?`,
            tone: "danger",
            confirmLabel: "Delete NPC",
            body: (
              <>
                <p>
                  {heir
                    ? `${npc.name}'s ${worth} and ${lots} item or property lot(s) go to ${heir.name}, the heir.`
                    : `${npc.name}'s ${worth} and ${lots} item or property lot(s) are deleted with it. Choose an heir first to pass them on.`}
                </p>
                <p>
                  The NPC can't be restored. Transaction history, conversations and quest chronicles
                  are kept; quests it gave lose their giver, and its map tokens stay as plain tokens.
                  To keep the NPC as a record, mark it Deceased instead.
                </p>
              </>
            ),
          }).then(async (yes) => {
            if (!yes) return;
            setBusy(true);
            setError("");
            try {
              await commandOutcome({ kind: "npc-delete", npcId: npc.id, before: npc });
              onDeleted();
            } catch (e) {
              setError(e instanceof Error ? e.message : "The NPC could not be deleted.");
            } finally {
              setBusy(false);
            }
          });
        }}
      >
        {busy ? "Deleting…" : "Delete NPC"}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function NpcSmithToggle({ npc }: { npc: Npc }) {
  const [allowed, setAllowed] = useState(npc.blacksmithServices === true);
  useEffect(() => setAllowed(npc.blacksmithServices === true), [npc.blacksmithServices]);
  return (
    <CommandForm
      label={`Save ${npc.name} smith permission`}
      dirty={allowed !== (npc.blacksmithServices === true)}
      submit={() => ({
        kind: "npc-save",
        before: npc,
        npc: { ...npc, blacksmithServices: allowed },
      })}
    >
      <label>
        <input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />{" "}
        Offers blacksmith services · {npc.name}
      </label>
    </CommandForm>
  );
}
function NpcInteraction({
  npc,
  table,
  showConversation = true,
}: {
  npc: Npc;
  table: CloudTable;
  /** False where the conversation hub is already shown above (the map's NPC pin). */
  showConversation?: boolean;
}) {
  const seat = useSeat(),
    dm = seat.role === "dm",
    controller = npcController(npc, seat),
    world = readWorld(table.journal?.world);
  const characters = table.purses.filter(
    (p) =>
      p.kind === "character" &&
      !p.nonParty &&
      (dm ||
        seat.purseIds.includes(p.id) ||
        world.conversations.some((c) => c.npcId === npc.id && c.purseId === p.id)),
  );
  // The seat is the default DM seat on the first render (a direct load or refresh), so
  // choices seeded from it follow the seat instead of keeping that first value.
  const [chosenCharacter, setCharacter] = useState(""),
    character = characters.some((p) => p.id === chosenCharacter)
      ? chosenCharacter
      : (characters[0]?.id ?? ""),
    [text, setText] = useState(""),
    [speakAsNpc, setAsNpc] = useState<boolean | null>(null),
    // Only the NPC's controller can speak as the NPC (the server refuses anyone else);
    // a controller starts speaking as the NPC until they untick it.
    asNpc = controller && (speakAsNpc ?? true),
    [itemName, setItemName] = useState(""),
    [qty, setQty] = useState("1"),
    [value, setValue] = useState("0"),
    [notes, setNotes] = useState(""),
    // Award item details (item-details.ts): charges, attunement and "award unidentified".
    [itemDetails, setItemDetails] = useState<ItemDetails>({}),
    [funds, setFunds] = useState(
      String(toCopper(table.purses.find((p) => p.id === npc.id)!.coins)),
    );
  const conversation = world.conversations.find(
      (c) => c.npcId === npc.id && c.purseId === character,
    ),
    // Split the party: near the chosen character's group.
    near = npcAvailableHere(npc, table, character ? actingGroups(table, character, seat.purseIds) : seatGroups(table, seat)),
    purse = table.purses.find((p) => p.id === npc.id)!;
  const stock = table.holdings.filter(
    (h) => h.purseId === npc.id && h.quantity > 0 && !h.custody && !h.reservedFor,
  );
  return (
    <section className="world-card">
      <h2>{npc.name} · interaction</h2>
      {showConversation &&
        near &&
        (npcAnswersBarter(npc) ||
          (!npc.controllerPurseId && npcServices(table, npc.id, undefined).length > 0)) && (
        <NpcConversation key={npc.id} npc={npc} table={table} />
      )}
      {(dm || stock.length > 0) && <h3>Inventory</h3>}
      {stock.map((h) => (
          <div className="world-row" key={h.id}>
            <span>
              {h.quantity} × {h.name} · {formatCopper(h.unitCopper)} each
              {h.kind === "property" ? " · Property deed" : ""}
              <p>{h.notes}</p>
            </span>
            {dm && h.kind === "item" && (
              <CommandButton
                input={{
                  kind: "npc-remove-item",
                  npcId: npc.id,
                  holdingId: h.id,
                  before: canonicalJson(h),
                }}
              >
                Remove NPC item
              </CommandButton>
            )}
          </div>
        ))}
      {dm && (
        <Fold title="Configure NPC inventory & funds">
          <CommandForm
            label="Add NPC inventory lot"
            dirty={!!itemName}
            submit={() => {
              const problem = itemDetailsProblem("item", itemDetails);
              if (problem) throw Error(problem);
              return {
                kind: "npc-item",
                npcId: npc.id,
                item: { name: itemName, quantity: Number(qty), unitCopper: Number(value), notes, ...itemDetails },
              };
            }}
            onDone={() => {
              setItemName("");
              setNotes("");
              setItemDetails({});
            }}
          >
            <label>
              Item name
              <input
                required
                value={itemName}
                maxLength={160}
                onChange={(e) => setItemName(e.target.value)}
              />
            </label>
            <label>
              Quantity
              <input
                required
                type="number"
                min={1}
                max={100000}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </label>
            <label>
              Value per item (copper)
              <input
                required
                type="number"
                min={0}
                max={1e12}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <label>
              Item notes
              <textarea maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <ItemDetailsFields value={itemDetails} onChange={setItemDetails} itemName={itemName} />
          </CommandForm>
          <CommandForm
            label="Set NPC funds"
            dirty={funds !== String(toCopper(purse.coins))}
            submit={() => ({
              kind: "npc-funds",
              npcId: npc.id,
              before: toCopper(purse.coins),
              copper: Number(funds),
            })}
          >
            <p>Current funds: {formatCopper(toCopper(purse.coins))}</p>
            <label>
              Funds (copper)
              <input
                required
                type="number"
                min={0}
                max={1e12}
                value={funds}
                onChange={(e) => setFunds(e.target.value)}
              />
            </label>
          </CommandForm>
        </Fold>
      )}
      {npc.barterAllowed && near && (
        <AppLink className="settings-link" href="/features/trading">
          Propose a barter with {npc.name} →
        </AppLink>
      )}
      <h3 id="npc-messages" style={{ scrollMarginTop: "6rem" }}>
        Conversation
      </h3>
      <label>
        Speaking character
        <SearchSelect
          aria-label="Speaking character"
          value={character}
          onValueChange={(selectedValue) => setCharacter(selectedValue)}
        >
          {characters.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SearchSelect>
      </label>
      {conversation?.messages.map((m) => (
        <p key={m.id} className={`world-message${m.id.endsWith("-rumour") ? " svc-rumour" : ""}`}>
          <strong>
            {m.author === "npc" ? npc.name : table.purses.find((p) => p.id === character)?.name}
          </strong>
          {/* A rumour bought from an inn (docs/SERVICES.md) arrives as an NPC message. */}
          {m.id.endsWith("-rumour") && <span className="svc-flag review"> Rumour</span>}: {m.text}
          {m.id.endsWith("-rumour") && conversation && (
            <>
              {" "}
              <ShareRumour text={m.text} npcName={npc.name} purseId={conversation.purseId} />
            </>
          )}
        </p>
      ))}
      {near && character ? (
        <CommandForm
          label={asNpc ? "Send NPC response" : "Speak to NPC"}
          dirty={!!text}
          submit={() => ({ kind: "npc-message", npcId: npc.id, purseId: character, asNpc, text })}
          onDone={() => setText("")}
        >
          <label>
            Message
            <textarea
              required
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {controller && (
            <label>
              <input type="checkbox" checked={asNpc} onChange={(e) => setAsNpc(e.target.checked)} />
              Speak as {npc.name}
            </label>
          )}
        </CommandForm>
      ) : (
        <p>Visit this NPC's location to interact.</p>
      )}
    </section>
  );
}

/** Reuses the same dialogue/barter controls without the NPC directory. An NPC pin opens the
 * conversation hub (Barter, Shop, Services, Talk, Farewell) directly; NPCs a player controls keep
 * the existing interaction (Talk plus the Trading & Barter table). */
export function NpcMapService({ npcId, onFarewell }: { npcId: string; onFarewell?: () => void }) {
  const table = useWorldTable(),
    seat = useSeat();
  const npc = table.journal.world?.npcs.find((n) => n.id === npcId);
  if (!npc || (seat.role !== "dm" && !npcAvailableHere(npc, table, seatGroups(table, seat))))
    return <p>This NPC is unavailable here.</p>;
  if (!npcPinOpensHub(npc))
    return (
      <>
        <p>{npc.description}</p>
        <NpcInteraction key={npc.id} npc={npc} table={table} />
      </>
    );
  return (
    <>
      <NpcConversation key={npc.id} npc={npc} table={table} onFarewell={onFarewell} />
      <Fold title={`More about ${npc.name}`}>
        <p>{npc.description}</p>
        <NpcInteraction key={npc.id} npc={npc} table={table} showConversation={false} />
      </Fold>
    </>
  );
}

/** Duplicate NPC (design Q9): the same configuration as a new record. Funds, inventory,
 * messages, a controlling character and service profiles stay with the original. */
function npcCopy(n: Npc): Npc {
  // A copy keeps the tags but starts alive, with no heir.
  const copy: Npc = { ...structuredClone(n), id: crypto.randomUUID(), name: copyName(n.name, 160), controllerPurseId: null };
  delete copy.deceased;
  delete copy.heirPurseId;
  return copy;
}

