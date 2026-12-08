import { useEffect, useRef, useState } from "react";
import { Dices } from "lucide-react";
import { Button, TextInput } from "./ui";
import { SearchSelect } from "./search-select";
import { LocationOptions } from "./market-locations";
import { useEconomy } from "@/lib/quire/economy-context";
import { rngFrom } from "@/lib/quire/names";
import { areaPoint, generateDungeon, type Dungeon, type DungeonStyle } from "@/lib/quire/dungeon-generator";
import { readMarketLocations } from "@/lib/quire/shop-locations";
import type { CloudTable } from "@/lib/quire/cloud";
import type { CampaignMap } from "@/lib/quire/world-schema";

const SIZES = {
  small: { label: "Small (30 × 22 squares)", columns: 30, rows: 22 },
  medium: { label: "Medium (40 × 30 squares)", columns: 40, rows: 30 },
  large: { label: "Large (60 × 44 squares)", columns: 60, rows: 44 },
} as const;
type Size = keyof typeof SIZES;
const TILE = 24;
/** The stored image's limit (artwork.ts); the picture is re-encoded smaller until it fits. */
const MAX_IMAGE = 500_000;

/** Draws the layout: rock, floor, a 5-ft grid, and wall edges. No key numbers: those are DM-only markers. */
export function drawDungeon(canvas: HTMLCanvasElement, d: Dungeon, tile = TILE) {
  canvas.width = d.columns * tile;
  canvas.height = d.rows * tile;
  const g = canvas.getContext("2d");
  if (!g) return;
  g.fillStyle = "rgb(43, 38, 34)";
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < d.rows; y += 1)
    for (let x = 0; x < d.columns; x += 1)
      if (d.floor[y * d.columns + x]) {
        g.fillStyle = "rgb(233, 220, 192)";
        g.fillRect(x * tile, y * tile, tile, tile);
      }
  g.strokeStyle = "rgba(90, 70, 50, 0.35)";
  g.lineWidth = 1;
  for (let y = 0; y < d.rows; y += 1)
    for (let x = 0; x < d.columns; x += 1)
      if (d.floor[y * d.columns + x]) g.strokeRect(x * tile + 0.5, y * tile + 0.5, tile - 1, tile - 1);
  g.strokeStyle = "rgb(26, 21, 18)";
  g.lineWidth = 3;
  const rock = (x: number, y: number) => x < 0 || y < 0 || x >= d.columns || y >= d.rows || !d.floor[y * d.columns + x];
  g.beginPath();
  for (let y = 0; y < d.rows; y += 1)
    for (let x = 0; x < d.columns; x += 1) {
      if (!d.floor[y * d.columns + x]) continue;
      const px = x * tile,
        py = y * tile;
      const edge = (x1: number, y1: number, x2: number, y2: number) => {
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
      };
      if (rock(x, y - 1)) edge(px, py, px + tile, py);
      if (rock(x, y + 1)) edge(px, py + tile, px + tile, py + tile);
      if (rock(x - 1, y)) edge(px, py, px, py + tile);
      if (rock(x + 1, y)) edge(px + tile, py, px + tile, py + tile);
    }
  g.stroke();
}

/** The picture as a data URL within the artwork limit (WebP first, smaller tiles if needed). */
function encode(d: Dungeon): string {
  for (const tile of [TILE, 18, 12]) {
    const canvas = document.createElement("canvas");
    drawDungeon(canvas, d, tile);
    for (const quality of [0.85, 0.7, 0.5]) {
      const url = canvas.toDataURL("image/webp", quality);
      if (url.startsWith("data:image/webp") && url.length <= MAX_IMAGE) return url;
    }
    const png = canvas.toDataURL("image/png");
    if (png.length <= MAX_IMAGE) return png;
  }
  throw Error("The map picture is too large. Choose a smaller size.");
}

/**
 * Maps → Generate a dungeon (owner, 2026-12-08: built in, no AI). A rooms-and-corridors dungeon or
 * a cave, drawn on a 5-ft grid; each room's key entry becomes a DM-only marker. Saved as an
 * ordinary hidden map with `map-save`; reveal it, add fog or place tokens like any map.
 */
export function DungeonGeneratorPanel({ table, onCreated }: { table: CloudTable; onCreated: (id: string) => void }) {
  const { commandOutcome } = useEconomy();
  const market = readMarketLocations(table.journal?.market);
  const [style, setStyle] = useState<DungeonStyle>("rooms"),
    [size, setSize] = useState<Size>("medium"),
    [rooms, setRooms] = useState(8),
    [name, setName] = useState(""),
    [locationId, setLocationId] = useState(""),
    [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9)),
    [dungeon, setDungeon] = useState<Dungeon | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (dungeon && preview.current) drawDungeon(preview.current, dungeon, 12);
  }, [dungeon]);

  function roll() {
    const next = seed + 1;
    setSeed(next);
    setError("");
    setDungeon(generateDungeon({ style, ...SIZES[size], rooms }, rngFrom(next)));
    if (!name.trim()) setName(style === "caves" ? "Generated caves" : "Generated dungeon");
  }

  async function save() {
    if (!dungeon) return;
    setBusy(true);
    setError("");
    try {
      const map: CampaignMap = {
        id: crypto.randomUUID(),
        name: name.trim().slice(0, 160) || "Generated dungeon",
        image: encode(dungeon),
        locationId: locationId || null,
        visible: false,
        anchors: [],
        type: "dungeon",
        grid: { columns: dungeon.columns, rows: dungeon.rows, feetPerTile: 5, diagonal: "alternating", x: 0, y: 0, width: 1, height: 1 },
        markers: dungeon.areas.map((a) => ({
          id: crypto.randomUUID(),
          label: a.label,
          description: a.description,
          visibility: "dm" as const,
          ...areaPoint(dungeon, a),
        })),
      };
      await commandOutcome({ kind: "map-save", mapId: map.id, before: null, map });
      setDungeon(null);
      onCreated(map.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The map could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="npc-generator" aria-label="Dungeon generator">
      <h2>Generate a dungeon</h2>
      <p className="text-sm text-muted">
        A dungeon or cave on 5-foot squares. Each room&apos;s key entry is a marker only you can see.
        The map starts hidden from players.
      </p>
      <div className="npc-generator-grid">
        <label>
          Kind
          <select aria-label="Dungeon kind" value={style} onChange={(e) => setStyle(e.target.value as DungeonStyle)}>
            <option value="rooms">Rooms and corridors</option>
            <option value="caves">Natural caves</option>
          </select>
        </label>
        <label>
          Size
          <select aria-label="Dungeon size" value={size} onChange={(e) => setSize(e.target.value as Size)}>
            {Object.entries(SIZES).map(([value, s]) => (
              <option key={value} value={value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {style === "caves" ? "Key caverns" : "Rooms"}
          <input
            type="number"
            min={2}
            max={30}
            aria-label="Dungeon rooms"
            value={rooms}
            onChange={(e) => setRooms(Math.max(2, Math.min(30, Math.floor(Number(e.target.value) || 2))))}
          />
        </label>
        <label>
          Place (optional)
          <SearchSelect aria-label="Dungeon place" value={locationId} onValueChange={setLocationId}>
            <option value="">No place</option>
            {LocationOptions({ market })}
          </SearchSelect>
        </label>
      </div>
      <Button onClick={roll}>
        <Dices className="size-4" aria-hidden="true" /> {dungeon ? "Generate another" : "Generate"}
      </Button>
      {dungeon && (
        <div className="npc-generator-draft" role="region" aria-label="Generated dungeon draft">
          <label>
            Map name
            <TextInput aria-label="Dungeon map name" maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <canvas ref={preview} className="dungeon-preview" aria-label="Dungeon preview" role="img" />
          <ol aria-label="Dungeon key">
            {dungeon.areas.map((a) => (
              <li key={a.id}>{a.description}</li>
            ))}
          </ol>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : "Save as a map"}
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
