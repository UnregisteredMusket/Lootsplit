/**
 * Saved map builds (map builder, 2026-12-24): one editable build per map, in
 * `journal.mapBuilds`, outside every strict room schema like quests and the shared encounter:
 * older clients' journal parser drops the key, `preserveJournalMetadata` keeps the stored copy,
 * and no tabletop protocol bump is needed. It changes only through the commands below, which a
 * room and a device campaign run the same way.
 *
 * Privacy: a build is the DM's working file (secret doors, notes, hidden labels). Players never
 * receive it (`session-records.ts` drops the key for every seat but the DM); they see the map's
 * picture, which the builder draws without secret-door markings.
 *
 * Footprint: at most one build per map, each under 300 KB and all together under 1.2 MB
 * (docs/FOOTPRINT.md); removing a map removes its build.
 */
import { z } from "zod";
import { MAX_BUILD_BYTES, MAX_BUILDS_BYTES, buildBytes, mapBuildSchema, type MapBuild } from "./document.ts";

const id = z.string().min(1).max(150);
export const mapBuildEntrySchema = z.object({ mapId: id, at: z.number().int().nonnegative(), build: mapBuildSchema }).strict();
export const mapBuildsSchema = z.array(mapBuildEntrySchema).max(100);
export type MapBuildEntry = z.infer<typeof mapBuildEntrySchema>;

export const mapBuildCommands = [
  /** DM: save the build for a map (the map itself is saved with `map-save` in the same batch). */
  z.object({ id, kind: z.literal("map-build-save"), mapId: id, build: mapBuildSchema }).strict(),
  /** DM: forget a map's build (the map and its picture stay). */
  z.object({ id, kind: z.literal("map-build-delete"), mapId: id }).strict(),
] as const;
export type MapBuildCommand = z.infer<(typeof mapBuildCommands)[number]>;
export const mapBuildKinds: ReadonlySet<string> = new Set(mapBuildCommands.map((c) => c.shape.kind.value));

type WithBuilds = { mapBuilds?: unknown; world?: { maps?: Array<{ id: string }> } };

/** The saved builds, or none when missing or unreadable. */
export function readMapBuilds(value: unknown): MapBuildEntry[] {
  const parsed = mapBuildsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}
export const mapBuildFor = (journal: unknown, mapId: string): MapBuild | undefined =>
  readMapBuilds((journal as WithBuilds | undefined)?.mapBuilds).find((b) => b.mapId === mapId)?.build;

export function applyMapBuildCommand(journal: WithBuilds, seat: { role: string }, cmd: MapBuildCommand, at: number) {
  if (seat.role !== "dm") throw Error("Only the DM can build maps.");
  const builds = readMapBuilds(journal.mapBuilds).filter((b) => b.mapId !== cmd.mapId);
  if (cmd.kind === "map-build-delete") {
    if (builds.length) journal.mapBuilds = builds;
    else delete journal.mapBuilds;
    return;
  }
  if (!(journal.world?.maps ?? []).some((m) => m.id === cmd.mapId)) throw Error("Save the map before its build.");
  if (buildBytes(cmd.build) > MAX_BUILD_BYTES)
    throw Error("This map's build is too large to save (over 300 KB). Merge some strokes or remove items.");
  const next = [...builds, { mapId: cmd.mapId, at, build: cmd.build }];
  if (next.reduce((n, b) => n + buildBytes(b.build), 0) > MAX_BUILDS_BYTES)
    throw Error("This campaign's map builds are too large together (over 1.2 MB). Remove a build you no longer edit.");
  journal.mapBuilds = next;
}

/** A removed map takes its build with it. */
export function dropMapBuild(journal: WithBuilds, mapId: string) {
  const builds = readMapBuilds(journal.mapBuilds);
  if (!builds.some((b) => b.mapId === mapId)) return;
  const rest = builds.filter((b) => b.mapId !== mapId);
  if (rest.length) journal.mapBuilds = rest;
  else delete journal.mapBuilds;
}
