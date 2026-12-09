import { z } from "zod";
import type { MarketLocation } from "./shop-locations.ts";

/**
 * Map pins file (owner, 2026-12-09): a list of place names with positions on one map image,
 * imported in the map editor as anchors. Positions are fractions of the image's width and
 * height (0–1), so they only line up on the image they were measured on.
 *
 * JSON: `{ format: "lootsplit.map-pins", version: 1, pins: [{ name, inside?, x, y }] }`.
 * `inside` names the parent place; `null` means a top-level place; leaving it out matches by
 * name alone. CSV: a header row with `name`, `x`, `y` and optionally `inside`.
 */
export const MAP_PINS_FORMAT = "lootsplit.map-pins";
export const MAP_PINS_FILE_LIMIT = 512 * 1024;
const MAX_PINS = 500;
const pinSchema = z.object({
  name: z.string().trim().min(1).max(160),
  inside: z.string().trim().max(160).nullable().optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type MapPin = z.infer<typeof pinSchema>;
const fileSchema = z.object({
  format: z.literal(MAP_PINS_FORMAT),
  version: z.literal(1),
  pins: z.array(pinSchema).min(1).max(MAX_PINS),
});

function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endCell();
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell || row.length) {
    endCell();
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Reads a map pins file (JSON or CSV). Throws a message a DM can act on. */
export function parseMapPins(text: string): MapPin[] {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (trimmed.startsWith("{")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      throw Error("This pins file is not valid JSON.");
    }
    const parsed = fileSchema.safeParse(raw);
    if (!parsed.success)
      throw Error(
        `Choose a ${MAP_PINS_FORMAT} file (version 1) with 1–${MAX_PINS} pins, each with a name and x and y between 0 and 1.`,
      );
    return parsed.data.pins;
  }
  const [header, ...rows] = csvRows(trimmed);
  const columns = (header ?? []).map((h) => h.trim().toLowerCase());
  const at = (name: string) => columns.indexOf(name);
  if (at("name") < 0 || at("x") < 0 || at("y") < 0)
    throw Error("A pins CSV needs a header row with name, x and y (and optionally inside).");
  if (!rows.length || rows.length > MAX_PINS) throw Error(`A pins file holds 1–${MAX_PINS} pins.`);
  return rows.map((r, i) => {
    const inside = at("inside") >= 0 ? r[at("inside")]?.trim() : undefined;
    const parsed = pinSchema.safeParse({
      name: r[at("name")] ?? "",
      x: Number(r[at("x")]),
      y: Number(r[at("y")]),
      ...(inside ? { inside } : {}),
    });
    if (!parsed.success)
      throw Error(`Row ${i + 2}: give a place name and x and y between 0 and 1.`);
    return parsed.data;
  });
}

const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Matches pins to the campaign's places by name (and parent, when given). A pin that matches
 * several places with the same name and parent pins them all; one that matches several places
 * by name alone is reported as ambiguous and left out.
 */
export function matchMapPins(pins: MapPin[], locations: MarketLocation[]) {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const anchors: { locationId: string; x: number; y: number }[] = [];
  const unmatched: string[] = [],
    ambiguous: string[] = [];
  for (const pin of pins) {
    const label = pin.inside ? `${pin.name} (in ${pin.inside})` : pin.name;
    let found = locations.filter((l) => normalize(l.name) === normalize(pin.name));
    if (pin.inside !== undefined)
      found = found.filter((l) => {
        const parent = l.parentId ? byId.get(l.parentId) : undefined;
        if (!pin.inside) return !parent;
        return !!parent && normalize(parent.name) === normalize(pin.inside);
      });
    if (!found.length) unmatched.push(label);
    else if (found.length > 1 && pin.inside === undefined) ambiguous.push(label);
    else
      for (const l of found)
        if (!anchors.some((a) => a.locationId === l.id))
          anchors.push({ locationId: l.id, x: pin.x, y: pin.y });
  }
  return { anchors, unmatched, ambiguous };
}

/** Adds the matched anchors to a map's anchors; a place already anchored moves to the file's spot. */
export function mergeMapPins(
  current: { locationId: string; x: number; y: number }[],
  incoming: { locationId: string; x: number; y: number }[],
) {
  const moved = incoming.filter((a) => current.some((b) => b.locationId === a.locationId)).length;
  const anchors = [
    ...current.map((b) => incoming.find((a) => a.locationId === b.locationId) ?? b),
    ...incoming.filter((a) => !current.some((b) => b.locationId === a.locationId)),
  ];
  if (anchors.length > MAX_PINS)
    throw Error(`A map holds up to ${MAX_PINS} anchors. Remove some before importing these pins.`);
  return { anchors, added: incoming.length - moved, moved };
}
