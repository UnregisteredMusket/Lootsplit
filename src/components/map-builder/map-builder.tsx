import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Brush,
  DoorOpen,
  Eraser,
  Eye,
  EyeOff,
  Hand,
  MousePointer2,
  Redo2,
  Save,
  Shapes,
  Square,
  Stamp,
  Type,
  Undo2,
  Waves,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { AppLink } from "@/components/app-link";
import { Button, Field, Select, TextInput } from "@/components/ui";
import { SearchSelect } from "@/components/search-select";
import { LocationOptions } from "@/components/market-locations";
import { useEconomy } from "@/lib/quire/economy-context";
import { useSeat } from "@/lib/quire/seat";
import { readWorld, type CampaignMap } from "@/lib/quire/world-schema";
import { readMapTabletop } from "@/lib/quire/tabletop";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import {
  LAYERS,
  PATH_STYLES,
  WALL_KINDS,
  buildBytes,
  itemId,
  mapBuildSchema,
  moveItem,
  newBuild,
  roomItems,
  simplify,
  type BuildItem,
  type Layer,
  type MapBuild,
  type TextureId,
  MAX_BUILD_BYTES,
} from "@/lib/map-builder/document";
import { mapBuildFor } from "@/lib/map-builder/builds";
import { buildGrid, buildLights, buildWalls, mergeBuilt } from "@/lib/map-builder/export";
import { stampInfo } from "@/lib/map-builder/stamp-catalog";
import { encodeBuild, stampPixels } from "@/lib/map-builder/render";
import { BATTLE_TEXTURES, WORLD_TEXTURES, TEXTURE_NAMES } from "@/lib/map-builder/textures";
import { BuilderCanvas, type Gesture, type Tool, type View } from "./builder-canvas";
import { StampLibrary, TextureSwatches } from "./builder-panels";

/**
 * Map builder (owner, 2026-12-24: "Build an in-house map builder/ editor for Lootsplitter. Take
 * inspiration from inkarnate and roll20"). Battle maps on squares and world or region maps, in one
 * editor: paint terrain, fill areas and coastlines, draw rooms, walls, doors, windows and secret
 * doors, rivers and roads, place stamps, write labels. Saving draws the picture to the map (within
 * the 500 KB artwork limit) and keeps the layers with it (`map-build-save`), so it opens again for
 * editing; walls, doors and light-giving stamps become the map's own walls and lights. DM only.
 * Unsaved work is kept on this device.
 */
const DRAFT_KEY = "lootsplit.map-builder.draft.";
/** The save note, carried across the reopen that follows saving a new map. */
let carriedNote = "";
const LAYER_NAMES: Record<Layer, string> = { ground: "Ground", paths: "Rivers & roads", objects: "Stamps", walls: "Walls & doors", labels: "Labels" };
const PATH_NAMES: Record<(typeof PATH_STYLES)[number], string> = { river: "River", road: "Road", trail: "Trail", cliff: "Cliff", border: "Border" };
const WALL_NAMES: Record<(typeof WALL_KINDS)[number], string> = { wall: "Wall", door: "Door", window: "Window", "secret-door": "Secret door" };

export function MapBuilder({ mapId }: { mapId?: string }) {
  const seat = useSeat(),
    { journal } = useEconomy();
  if (seat.role !== "dm") return <p className="p-6 text-muted">Open a campaign as its DM to build maps.</p>;
  const map = mapId ? readWorld(journal?.world).maps.find((m) => m.id === mapId) : undefined;
  if (mapId && !map)
    return (
      <p className="p-6 text-muted">
        That map isn't in this campaign. <AppLink href="/maps">Back to Maps</AppLink>
      </p>
    );
  const saved = map ? mapBuildFor(journal, map.id) : undefined;
  return <Workspace key={map?.id ?? "new"} map={map} saved={saved} />;
}

function readDraft(key: string): MapBuild | undefined {
  try {
    const parsed = mapBuildSchema.safeParse(JSON.parse(localStorage.getItem(DRAFT_KEY + key) ?? "null"));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function Workspace({ map, saved }: { map?: CampaignMap; saved?: MapBuild }) {
  const draftKey = map?.id ?? "new",
    [build, setBuild] = useState<MapBuild | null>(() => readDraft(draftKey) ?? saved ?? null),
    [restored] = useState(() => !!readDraft(draftKey));
  if (!build) return <Setup map={map} onStart={setBuild} />;
  return <Editor map={map} initial={build} restored={restored} draftKey={draftKey} saved={saved} />;
}

/** A new build: kind, size, base and name. */
function Setup({ map, onStart }: { map?: CampaignMap; onStart: (b: MapBuild) => void }) {
  const [kind, setKind] = useState<"battle" | "world">(map?.grid || !map ? "battle" : "world"),
    [columns, setColumns] = useState(String(map?.grid?.columns ?? 30)),
    [rows, setRows] = useState(String(map?.grid?.rows ?? 20)),
    [feet, setFeet] = useState(String(map?.grid?.feetPerTile ?? 5)),
    [worldSize, setWorldSize] = useState("medium"),
    [base, setBase] = useState<TextureId>("cave-rock");
  const sizes = { small: [1600, 1100], medium: [2400, 1700], large: [3600, 2500] } as const;
  useEffect(() => setBase(kind === "battle" ? "cave-rock" : "ocean"), [kind]);
  const whole = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || min)));
  return (
    <div className="mx-auto max-w-2xl space-y-5 p-6">
      <h1 className="font-display text-3xl">{map ? `Build ${map.name}` : "Build a map"}</h1>
      <p className="text-sm text-muted">
        Choose a battle map or world map. Lay out the terrain, place landmarks and label the places
        your party will visit.
      </p>
      {map && <p className="text-sm text-muted">This map has no build yet. Saving replaces its picture with the one you build here; its markers, tokens, fog and pins stay.</p>}
      <div role="radiogroup" aria-label="Kind of map" className="flex flex-wrap gap-2">
        {(["battle", "world"] as const).map((k) => (
          <Button key={k} role="radio" aria-checked={kind === k} variant={kind === k ? "primary" : "secondary"} onClick={() => setKind(k)}>
            {k === "battle" ? "Battle map (squares)" : "World or region map"}
          </Button>
        ))}
      </div>
      {kind === "battle" ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Squares across">
            <TextInput inputMode="numeric" value={columns} onChange={(e) => setColumns(e.target.value)} />
          </Field>
          <Field label="Squares down">
            <TextInput inputMode="numeric" value={rows} onChange={(e) => setRows(e.target.value)} />
          </Field>
          <Field label="Feet per square">
            <TextInput inputMode="decimal" value={feet} onChange={(e) => setFeet(e.target.value)} />
          </Field>
        </div>
      ) : (
        <Field label="Size">
          <Select value={worldSize} onChange={(e) => setWorldSize(e.target.value)}>
            <option value="small">Small (1600 × 1100)</option>
            <option value="medium">Medium (2400 × 1700)</option>
            <option value="large">Large (3600 × 2500)</option>
          </Select>
        </Field>
      )}
      <div>
        <p className="mb-2 text-sm font-medium">Start with</p>
        <TextureSwatches textures={kind === "battle" ? BATTLE_TEXTURES : WORLD_TEXTURES} value={base} onChange={setBase} seed={1} label="Base terrain" />
      </div>
      <Button
        onClick={() =>
          onStart(
            kind === "battle"
              ? newBuild({ kind, columns: whole(columns, 4, 100), rows: whole(rows, 4, 100), cell: 70, feetPerTile: Number(feet) > 0 ? Number(feet) : 5, base })
              : newBuild({ kind, width: sizes[worldSize as keyof typeof sizes][0], height: sizes[worldSize as keyof typeof sizes][1], base }),
          )
        }
      >
        Start building
      </Button>
    </div>
  );
}

const TOOLS: Array<{ id: Tool; label: string; key: string; icon: React.ReactNode; battleOnly?: boolean }> = [
  { id: "select", label: "Select", key: "V", icon: <MousePointer2 size={18} /> },
  { id: "pan", label: "Pan", key: "H", icon: <Hand size={18} /> },
  { id: "paint", label: "Paint", key: "B", icon: <Brush size={18} /> },
  { id: "erase", label: "Erase", key: "E", icon: <Eraser size={18} /> },
  { id: "area", label: "Area", key: "A", icon: <Shapes size={18} /> },
  { id: "room", label: "Room", key: "R", icon: <Square size={18} />, battleOnly: true },
  { id: "wall", label: "Walls & doors", key: "W", icon: <DoorOpen size={18} />, battleOnly: true },
  { id: "path", label: "River & road", key: "P", icon: <Waves size={18} /> },
  { id: "stamp", label: "Stamp", key: "S", icon: <Stamp size={18} /> },
  { id: "text", label: "Label", key: "T", icon: <Type size={18} /> },
];

function Editor({ map, initial, restored, draftKey, saved }: { map?: CampaignMap; initial: MapBuild; restored: boolean; draftKey: string; saved?: MapBuild }) {
  const { journal, commandOutcome } = useEconomy(),
    navigate = useNavigate(),
    market = readMarketLocations(journal?.market),
    [build, setBuildState] = useState(initial),
    history = useRef<{ past: MapBuild[]; future: MapBuild[] }>({ past: [], future: [] }),
    [, bump] = useState(0),
    [tool, setTool] = useState<Tool>(initial.kind === "battle" ? "room" : "area"),
    [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 }),
    [hidden, setHidden] = useState<ReadonlySet<Layer>>(new Set()),
    [selected, setSelected] = useState<string | null>(null),
    [snap, setSnap] = useState(initial.kind === "battle"),
    [tex, setTex] = useState<TextureId>(initial.kind === "battle" ? "flagstones" : "grassland"),
    [brushSquares, setBrushSquares] = useState(initial.kind === "battle" ? 1 : 60),
    [rough, setRough] = useState(initial.kind === "battle" ? 0 : 2),
    [outline, setOutline] = useState(initial.kind === "battle"),
    [pathStyle, setPathStyle] = useState<(typeof PATH_STYLES)[number]>("river"),
    [wallKind, setWallKind] = useState<(typeof WALL_KINDS)[number]>("wall"),
    [stamp, setStamp] = useState(initial.kind === "battle" ? "barrel" : "mountain"),
    [stampSize, setStampSize] = useState(100),
    [stampTurn, setStampTurn] = useState(0),
    [scatterTurn, setScatterTurn] = useState(true),
    [label, setLabel] = useState(""),
    [labelStyle, setLabelStyle] = useState<"title" | "label" | "note">("label"),
    [labelSize, setLabelSize] = useState(initial.kind === "battle" ? 28 : 56),
    [name, setName] = useState(map?.name ?? (initial.kind === "battle" ? "New battle map" : "New world map")),
    [locationId, setLocationId] = useState(map?.locationId ?? ""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(() => {
      const note = carriedNote;
      carriedNote = "";
      return note || (restored ? "Unsaved work from this device was put back. Save to keep it with the map." : "");
    }),
    [error, setError] = useState("");
  const brush = initial.kind === "battle" ? brushSquares * (build.cell ?? 70) : brushSquares;

  const setBuild = useCallback((next: MapBuild | ((b: MapBuild) => MapBuild)) => {
    setBuildState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      if (value === current) return current;
      history.current.past.push(current);
      if (history.current.past.length > 100) history.current.past.shift();
      history.current.future = [];
      bump((n) => n + 1);
      return value;
    });
  }, []);
  const undo = () =>
    setBuildState((current) => {
      const prev = history.current.past.pop();
      if (!prev) return current;
      history.current.future.push(current);
      bump((n) => n + 1);
      return prev;
    });
  const redo = () =>
    setBuildState((current) => {
      const next = history.current.future.pop();
      if (!next) return current;
      history.current.past.push(current);
      bump((n) => n + 1);
      return next;
    });
  // Keep unsaved work on this device (docs/FOOTPRINT.md: drafts live on the device).
  const savedJson = useMemo(() => (saved ? JSON.stringify(saved) : ""), [saved]),
    justSaved = useRef("");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const json = JSON.stringify(build);
        if (json === savedJson || json === justSaved.current) localStorage.removeItem(DRAFT_KEY + draftKey);
        else localStorage.setItem(DRAFT_KEY + draftKey, json);
      } catch {
        // Storage full: the work stays in this tab.
      }
    }, 600);
    return () => clearTimeout(t);
  }, [build, draftKey, savedJson]);

  const add = (items: BuildItem[]) => items.length && setBuild((b) => ({ ...b, items: [...b.items, ...items] }));
  const newId = () => itemId(build);
  const onGesture = (g: Gesture) => {
    setError("");
    if (g.kind === "move") return setBuild((b) => ({ ...b, items: b.items.map((i) => (i.id === g.id ? moveItem(i, g.dx, g.dy) : i)) }));
    if (g.kind === "box") return add(roomItems(build, g.a, g.b, tex));
    if (g.kind === "line") return add([{ id: newId(), t: "wall", kind: wallKind, pts: [g.a.x, g.a.y, g.b.x, g.b.y].map(Math.round) }]);
    if (g.kind === "tap") {
      if (g.tool === "stamp") {
        const cell = build.cell ?? 0,
          at = snap && cell ? { x: Math.round(g.at.x / (cell / 2)) * (cell / 2), y: Math.round(g.at.y / (cell / 2)) * (cell / 2) } : g.at;
        return add([{ id: newId(), t: "stamp", s: stamp, x: Math.round(at.x), y: Math.round(at.y), ...(stampTurn ? { r: stampTurn } : {}), ...(stampSize !== 100 ? { k: stampSize } : {}) }]);
      }
      if (g.tool === "text") {
        if (!label.trim()) return setError("Type the label's words first, then tap where it goes.");
        return add([{ id: newId(), t: "text", x: Math.round(g.at.x), y: Math.round(g.at.y), text: label.trim().slice(0, 120), size: labelSize, style: labelStyle }]);
      }
      return;
    }
    // Strokes.
    if (g.tool === "stamp") {
      // Scatter along the stroke (forests, rubble): one stamp per step, turned at random.
      const used = { items: [...build.items] },
        items: BuildItem[] = [];
      for (let i = 0; i < g.points.length; i += 2) {
        const id = itemId(used);
        used.items.push({ id } as BuildItem);
        items.push({
          id,
          t: "stamp",
          s: stamp,
          x: g.points[i],
          y: g.points[i + 1],
          ...(scatterTurn ? { r: Math.round(Math.random() * 360) - 180 } : stampTurn ? { r: stampTurn } : {}),
          k: Math.max(10, Math.round(stampSize * (scatterTurn ? 0.85 + Math.random() * 0.3 : 1))),
        });
      }
      return add(items);
    }
    const pts = simplify(g.points, g.tool === "area" ? 3 : 1.5);
    if (g.tool === "area") {
      if (pts.length < 6) return;
      return add([{ id: newId(), t: "area", tex, pts, ...(rough ? { rough } : {}), ...(outline ? { outline } : {}) }]);
    }
    if (g.tool === "path") return add([{ id: newId(), t: "path", style: pathStyle, w: Math.max(1, Math.round(brush)), pts: pts.length >= 4 ? pts : [...pts, pts[0] + 1, pts[1]] }]);
    return add([{ id: newId(), t: "paint", tex, w: Math.max(1, Math.round(brush)), pts, ...(g.tool === "erase" ? { erase: true } : {}) }]);
  };

  const sel = selected ? build.items.find((i) => i.id === selected) : undefined;
  const change = (patch: (i: BuildItem) => BuildItem) => sel && setBuild((b) => ({ ...b, items: b.items.map((i) => (i.id === sel.id ? patch(i) : i)) }));
  const remove = () => {
    if (!sel) return;
    setBuild((b) => ({ ...b, items: b.items.filter((i) => i.id !== sel.id) }));
    setSelected(null);
  };
  const duplicate = () => {
    if (!sel) return;
    const copy = { ...moveItem(sel, build.cell ?? 20, build.cell ?? 20), id: newId() };
    add([copy]);
    setSelected(copy.id);
  };
  const reorder = (dir: 1 | -1) =>
    sel &&
    setBuild((b) => {
      const items = [...b.items],
        i = items.findIndex((x) => x.id === sel.id),
        j = i + dir;
      if (j < 0 || j >= items.length) return b;
      [items[i], items[j]] = [items[j], items[i]];
      return { ...b, items };
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((k === "delete" || k === "backspace") && sel) {
        e.preventDefault();
        remove();
        return;
      }
      if (k === "escape") return setSelected(null);
      if (sel && (k === "[" || k === "]")) {
        e.preventDefault();
        change((i) => (i.t === "stamp" || i.t === "text" ? { ...i, r: ((i.r ?? 0) + (k === "]" ? 15 : -15)) % 360 } : i));
        return;
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k && (!x.battleOnly || build.kind === "battle"));
      if (t) {
        e.preventDefault();
        setTool(t.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (buildBytes(build) > MAX_BUILD_BYTES) throw Error("This build is over 300 KB. Remove some strokes or stamps before saving.");
      const { image } = encodeBuild(build),
        id = map?.id ?? crypto.randomUUID(),
        current = map ?? null,
        base: CampaignMap = current ?? {
          id,
          name,
          image,
          locationId: locationId || null,
          visible: false,
          anchors: [],
          markers: [],
          type: build.kind === "battle" ? "battle" : "regional",
        },
        grid = buildGrid(build) ?? (build.kind === "world" ? current?.grid : undefined),
        walls = buildWalls(build),
        lights = buildLights(build),
        tabletopNow = readMapTabletop(base),
        keepTabletop = !!current?.tabletop || walls.length > 0 || lights.length > 0,
        tokens = grid && current?.tokens?.map((t) => ({ ...t, column: Math.max(0, Math.min(grid.columns - 1, t.column)), row: Math.max(0, Math.min(grid.rows - 1, t.row)) }));
      const next: CampaignMap = {
        ...base,
        name: name.trim().slice(0, 160) || base.name,
        image,
        locationId: locationId || null,
        ...(grid ? { grid } : {}),
        ...(tokens ? { tokens } : {}),
        ...(keepTabletop ? { tabletop: { ...tabletopNow, walls: mergeBuilt(tabletopNow.walls, walls), lights: mergeBuilt(tabletopNow.lights, lights) } } : {}),
      };
      // The map first (picture, grid, walls, lights), then its layers. If the second step fails
      // the map keeps its new picture and the layers stay on this device to save again.
      await commandOutcome({ kind: "map-save", mapId: id, before: current, map: next });
      const outcome = await commandOutcome({ kind: "map-build-save", mapId: id, build } as never);
      justSaved.current = JSON.stringify(build);
      try {
        localStorage.removeItem(DRAFT_KEY + draftKey);
      } catch {
        /* nothing to tidy */
      }
      const note = mutationNotice(outcome, `Saved to ${next.name}. Players see the new picture${walls.length ? `, and its ${walls.length} walls and doors block sight` : ""}.`);
      setMessage(note);
      if (!map) {
        carriedNote = note;
        void navigate({ href: `/map-builder?map=${encodeURIComponent(id)}`, replace: true });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The map could not be saved. Nothing changed.");
    } finally {
      setBusy(false);
    }
  }

  const textures = build.kind === "battle" ? BATTLE_TEXTURES : WORLD_TEXTURES,
    canUndo = history.current.past.length > 0,
    canRedo = history.current.future.length > 0,
    zoomBy = (k: number) =>
      setView((v) => {
        const zoom = Math.min(8, Math.max(0.05, v.zoom * k)),
          cx = window.innerWidth / 2,
          cy = window.innerHeight / 2;
        return { zoom, x: cx - ((cx - v.x) / v.zoom) * zoom, y: cy - ((cy - v.y) / v.zoom) * zoom };
      });

  return (
    <div className="map-builder">
      <header className="map-builder-bar">
        <AppLink href={map ? `/maps?map=${encodeURIComponent(map.id)}` : "/maps"} className="map-builder-back">
          ← Maps
        </AppLink>
        <input className="map-builder-name" aria-label="Map name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
        <div className="map-builder-actions">
          <button type="button" aria-label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
            <Undo2 size={18} />
          </button>
          <button type="button" aria-label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
            <Redo2 size={18} />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
            <ZoomOut size={18} />
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
            <ZoomIn size={18} />
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            <Save size={18} /> <span className="map-builder-save-label">{busy ? "Saving…" : "Save to map"}</span>
          </button>
        </div>
      </header>
      <nav className="map-builder-tools" aria-label="Map builder tools">
        {TOOLS.filter((t) => !t.battleOnly || build.kind === "battle").map((t) => (
          <button key={t.id} type="button" aria-pressed={tool === t.id} aria-keyshortcuts={t.key} title={`${t.label} (${t.key})`} onClick={() => setTool(t.id)}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <BuilderCanvas build={build} tool={tool} hidden={hidden} selected={selected} snap={snap} brush={tool === "stamp" ? stampPixels(build, stamp) * (stampSize / 100) : brush} onGesture={onGesture} onSelect={setSelected} view={view} setView={setView} />
      <aside className="map-builder-panel" aria-label="Tool options">
        {(message || error) && (
          <p role={error ? "alert" : "status"} className={error ? "map-builder-error" : "map-builder-note"}>
            {error || message}
          </p>
        )}
        {tool === "select" && (
          <section>
            <h2>Select</h2>
            {!sel ? (
              <p className="text-sm text-muted">Tap something on the map to select it, then drag to move it. Drag empty space to pan.</p>
            ) : (
              <>
                <p className="text-sm">
                  {sel.t === "stamp"
                    ? stampInfo(sel.s)?.name ?? "Stamp"
                    : sel.t === "text"
                      ? `Label: ${sel.text}`
                      : sel.t === "wall"
                        ? WALL_NAMES[sel.kind]
                        : sel.t === "path"
                          ? PATH_NAMES[sel.style]
                          : sel.t === "area"
                            ? `Area: ${TEXTURE_NAMES[sel.tex]}`
                            : sel.erase
                              ? "Eraser stroke"
                              : `Paint: ${TEXTURE_NAMES[sel.tex]}`}
                </p>
                <div className="map-builder-row">
                  {(sel.t === "stamp" || sel.t === "text") && (
                    <>
                      <Button variant="secondary" onClick={() => change((i) => (i.t === "stamp" || i.t === "text" ? { ...i, r: ((i.r ?? 0) - 15) % 360 } : i))}>
                        Turn left
                      </Button>
                      <Button variant="secondary" onClick={() => change((i) => (i.t === "stamp" || i.t === "text" ? { ...i, r: ((i.r ?? 0) + 15) % 360 } : i))}>
                        Turn right
                      </Button>
                    </>
                  )}
                  {sel.t === "stamp" && (
                    <>
                      <Button variant="secondary" onClick={() => change((i) => (i.t === "stamp" ? { ...i, k: Math.max(10, Math.round((i.k ?? 100) / 1.2)) } : i))}>
                        Smaller
                      </Button>
                      <Button variant="secondary" onClick={() => change((i) => (i.t === "stamp" ? { ...i, k: Math.min(2000, Math.round((i.k ?? 100) * 1.2)) } : i))}>
                        Larger
                      </Button>
                      <Button variant="secondary" onClick={() => change((i) => (i.t === "stamp" ? { ...i, flip: !i.flip } : i))}>
                        Flip
                      </Button>
                    </>
                  )}
                  {sel.t === "text" && (
                    <TextInput aria-label="Label words" value={sel.text} maxLength={120} onChange={(e) => e.target.value.trim() && change((i) => (i.t === "text" ? { ...i, text: e.target.value } : i))} />
                  )}
                  {sel.t === "wall" && (
                    <Select aria-label="Wall kind" value={sel.kind} onChange={(e) => change((i) => (i.t === "wall" ? { ...i, kind: e.target.value as typeof i.kind } : i))}>
                      {WALL_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {WALL_NAMES[k]}
                        </option>
                      ))}
                    </Select>
                  )}
                  {(sel.t === "area" || sel.t === "paint") && !("erase" in sel && sel.erase) && (
                    <Select aria-label="Terrain" value={sel.tex} onChange={(e) => change((i) => (i.t === "area" || i.t === "paint" ? { ...i, tex: e.target.value as TextureId } : i))}>
                      {textures.map((t) => (
                        <option key={t} value={t}>
                          {TEXTURE_NAMES[t]}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
                <div className="map-builder-row">
                  <Button variant="secondary" onClick={() => reorder(-1)}>
                    Send back
                  </Button>
                  <Button variant="secondary" onClick={() => reorder(1)}>
                    Bring forward
                  </Button>
                  <Button variant="secondary" onClick={duplicate}>
                    Duplicate
                  </Button>
                  <Button variant="ghost" onClick={remove}>
                    Delete
                  </Button>
                </div>
              </>
            )}
          </section>
        )}
        {(tool === "paint" || tool === "area" || tool === "room") && (
          <section>
            <h2>{tool === "paint" ? "Paint terrain" : tool === "area" ? "Fill an area" : "Draw a room"}</h2>
            <p className="text-sm text-muted">
              {tool === "paint"
                ? "Drag to paint."
                : tool === "area"
                  ? "Drag round the shape to fill it: a lake, a forest's floor, a cave, a whole landmass."
                  : "Drag from corner to corner: floor and four walls, on the squares. Add doors with Walls & doors."}
            </p>
            <TextureSwatches textures={textures} value={tex} onChange={setTex} seed={build.seed} label="Terrain" />
          </section>
        )}
        {(tool === "paint" || tool === "erase" || tool === "path") && (
          <section>
            <label className="block text-sm">
              {build.kind === "battle" ? `Brush: ${brushSquares} square${brushSquares === 1 ? "" : "s"}` : `Brush: ${brushSquares} px`}
              <input
                className="w-full"
                type="range"
                aria-label="Brush size"
                min={build.kind === "battle" ? 0.25 : 4}
                max={build.kind === "battle" ? 6 : 300}
                step={build.kind === "battle" ? 0.25 : 2}
                value={brushSquares}
                onChange={(e) => setBrushSquares(Number(e.target.value))}
              />
            </label>
            {tool === "erase" && <p className="text-sm text-muted">Erasing paint and areas shows the base terrain again.</p>}
          </section>
        )}
        {tool === "area" && (
          <section className="map-builder-row">
            <label className="text-sm">
              Edge
              <Select aria-label="Edge" value={String(rough)} onChange={(e) => setRough(Number(e.target.value))}>
                <option value="0">Straight</option>
                <option value="1">Ragged</option>
                <option value="2">Coastline</option>
                <option value="3">Wild</option>
              </Select>
            </label>
            <label className="text-sm">
              <input type="checkbox" checked={outline} onChange={(e) => setOutline(e.target.checked)} /> Dark wall edge
            </label>
          </section>
        )}
        {tool === "path" && (
          <section>
            <h2>River, road, trail, cliff or border</h2>
            <div role="radiogroup" aria-label="Line style" className="map-builder-chips">
              {PATH_STYLES.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={pathStyle === s} onClick={() => setPathStyle(s)}>
                  {PATH_NAMES[s]}
                </button>
              ))}
            </div>
          </section>
        )}
        {tool === "wall" && (
          <section>
            <h2>Walls & doors</h2>
            <p className="text-sm text-muted">Drag along a wall. They snap to the squares' corners and run straight (hold Shift for an angle). On the map they block sight and movement; windows let sight through; secret doors look like wall to players.</p>
            <div role="radiogroup" aria-label="Wall kind" className="map-builder-chips">
              {WALL_KINDS.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={wallKind === k} onClick={() => setWallKind(k)}>
                  {WALL_NAMES[k]}
                </button>
              ))}
            </div>
          </section>
        )}
        {tool === "stamp" && (
          <section>
            <h2>Stamps</h2>
            <p className="text-sm text-muted">Tap to place one; drag to scatter a line of them (forests, rubble). Torches, campfires, braziers and candles light the map.</p>
            <div className="map-builder-row">
              <label className="text-sm">
                Size {stampSize}%
                <input type="range" aria-label="Stamp size" min={20} max={400} step={5} value={stampSize} onChange={(e) => setStampSize(Number(e.target.value))} />
              </label>
              <label className="text-sm">
                Turn {stampTurn}°
                <input type="range" aria-label="Stamp turn" min={-180} max={180} step={15} value={stampTurn} onChange={(e) => setStampTurn(Number(e.target.value))} />
              </label>
              <label className="text-sm">
                <input type="checkbox" checked={scatterTurn} onChange={(e) => setScatterTurn(e.target.checked)} /> Vary when scattering
              </label>
            </div>
            <StampLibrary build={build} value={stamp} onChange={setStamp} />
          </section>
        )}
        {tool === "text" && (
          <section>
            <h2>Label</h2>
            <TextInput aria-label="Label text" placeholder="The Sunken Keep" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
            <div className="map-builder-row">
              <Select aria-label="Label style" value={labelStyle} onChange={(e) => setLabelStyle(e.target.value as typeof labelStyle)}>
                <option value="title">Title</option>
                <option value="label">Place name</option>
                <option value="note">Note</option>
              </Select>
              <label className="text-sm">
                Size {labelSize}
                <input type="range" aria-label="Label size" min={8} max={160} value={labelSize} onChange={(e) => setLabelSize(Number(e.target.value))} />
              </label>
            </div>
            <p className="text-sm text-muted">Then tap the map where it goes.</p>
          </section>
        )}
        {tool === "pan" && <p className="text-sm text-muted">Drag to move around. Pinch or use the mouse wheel to zoom.</p>}
        <details className="map-builder-more">
          <summary>Layers, grid and map</summary>
          <ul className="map-builder-layers" aria-label="Layers">
            {[...LAYERS].reverse().map((l) => (
              <li key={l}>
                <button
                  type="button"
                  aria-pressed={!hidden.has(l)}
                  aria-label={`${hidden.has(l) ? "Show" : "Hide"} ${LAYER_NAMES[l]}`}
                  onClick={() =>
                    setHidden((h) => {
                      const n = new Set(h);
                      if (n.has(l)) n.delete(l);
                      else n.add(l);
                      return n;
                    })
                  }
                >
                  {hidden.has(l) ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
                {LAYER_NAMES[l]} <span className="text-muted">({build.items.filter((i) => (l === "ground" ? i.t === "paint" || i.t === "area" : l === "paths" ? i.t === "path" : l === "objects" ? i.t === "stamp" : l === "walls" ? i.t === "wall" : i.t === "text")).length})</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">Hidden layers are only hidden while you edit; the saved picture has everything.</p>
          {build.kind === "battle" && (
            <>
              <label className="block text-sm">
                <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap to squares
              </label>
              <label className="block text-sm">
                <input type="checkbox" checked={!!build.gridInPicture} onChange={(e) => setBuild((b) => ({ ...b, gridInPicture: e.target.checked || undefined }))} /> Draw the grid into the picture
              </label>
            </>
          )}
          <Field label="Base terrain">
            <Select value={build.base} onChange={(e) => setBuild((b) => ({ ...b, base: e.target.value as TextureId }))}>
              {textures.map((t) => (
                <option key={t} value={t}>
                  {TEXTURE_NAMES[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Place (optional)">
            <SearchSelect aria-label="Map place" value={locationId} onValueChange={setLocationId}>
              <option value="">No place</option>
              {LocationOptions({ market })}
            </SearchSelect>
          </Field>
          <p className="text-xs text-muted">
            {build.kind === "battle" ? `${Math.round(build.width / (build.cell ?? 70))} × ${Math.round(build.height / (build.cell ?? 70))} squares of ${build.feetPerTile ?? 5} ft` : `${build.width} × ${build.height} px`} ·{" "}
            {build.items.length} items · {Math.round(buildBytes(build) / 1000)} of 300 KB
          </p>
          {!map && <p className="text-xs text-muted">A new map starts hidden from players.</p>}
        </details>
      </aside>
    </div>
  );
}
