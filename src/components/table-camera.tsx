import { useEffect, useMemo, useRef, useState } from "react";
import { signedInAccountRequest, type AccountLibrary } from "@/lib/account/client";
import { useSeat } from "@/lib/quire/seat";
import { useEconomy } from "@/lib/quire/economy-context";
import { readWorld, type CampaignMap } from "@/lib/quire/world-schema";
import { canonicalJson } from "@/lib/quire/canonical-json";
import { tokenCentre, tokenFootprint } from "@/lib/quire/tabletop-geometry";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import { convexQuad, homography, project, straighten, type Pixels, type Point } from "@/lib/table-camera/homography";
import { occupancy, type Cell, type CellScore } from "@/lib/table-camera/occupancy";
import { proposeMoves, type CameraToken, type ProposedMove } from "@/lib/table-camera/propose";
import { Button, Field, Select, TextInput } from "./ui";

/**
 * Table camera, phase 1 prototype (owner, 2026-12-24: "Let's build a prototype and I'll test it on
 * my phone camera"). Owner-only. A photo of the table is straightened onto the map's grid, the
 * squares with a mini are found, and token moves are proposed; nothing is sent until the DM
 * approves, and then only as the ordinary `map-token-move` command. Photos stay on this device.
 * Design: https://claude.ai/artifact/K7tXcx45NMh5W7cF8NXpLn
 */

/** Longest side of a stored photo, in pixels: enough detail, quick on a phone. */
const PHOTO_MAX = 1600;
const CORNER_NAMES = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;

type Photo = Pixels & { url: string };

function toPhoto(source: CanvasImageSource, width: number, height: number): Photo {
  const scale = Math.min(1, PHOTO_MAX / Math.max(width, height)),
    canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: image.data, url: canvas.toDataURL("image/jpeg", 0.85) };
}
function pixelsUrl(p: Pixels) {
  const canvas = document.createElement("canvas");
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return canvas.toDataURL("image/jpeg", 0.85);
}
const cellKey = (c: Cell) => `${c.column},${c.row}`;
const whole = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)));

/** Whether the signed-in account is the site owner (null while checking). */
function useSiteOwner() {
  const [owner, setOwner] = useState<boolean | null>(null);
  useEffect(() => {
    const c = new AbortController();
    signedInAccountRequest<AccountLibrary>("library", undefined, c.signal)
      .then((r) => setOwner(r.user.role === "owner"))
      .catch(() => setOwner(false));
    return () => c.abort();
  }, []);
  return owner;
}

export function TableCamera() {
  const owner = useSiteOwner(),
    seat = useSeat();
  if (owner === null) return <p className="text-muted">Checking access…</p>;
  if (!owner)
    return <p className="max-w-prose text-muted">Table camera is being tested and is open only to the site owner for now.</p>;
  if (seat.role !== "dm") return <p className="max-w-prose text-muted">Open a campaign as its DM to use the table camera.</p>;
  return <TableCameraWorkspace />;
}

function TableCameraWorkspace() {
  const { journal, commandOutcome } = useEconomy(),
    maps = useMemo(() => readWorld(journal?.world).maps.filter((m) => m.grid), [journal?.world]),
    [mapId, setMapId] = useState(""),
    map = maps.find((m) => m.id === mapId) ?? maps[0];
  if (!map)
    return (
      <p className="max-w-prose text-muted">
        This campaign has no map with a combat grid yet. Add a grid to a map in Maps, then come back.
      </p>
    );
  return (
    <div className="space-y-6">
      <Field label="Map">
        <Select value={map.id} onChange={(e) => setMapId(e.target.value)}>
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.grid!.columns} × {m.grid!.rows} squares)
            </option>
          ))}
        </Select>
      </Field>
      <MapCamera key={map.id} map={map} commandOutcome={commandOutcome} />
    </div>
  );
}

type Outcome = ReturnType<typeof useEconomy>["commandOutcome"];

function MapCamera({ map, commandOutcome }: { map: CampaignMap; commandOutcome: Outcome }) {
  const grid = map.grid!,
    [columns, setColumns] = useState(String(Math.min(grid.columns, 10))),
    [rows, setRows] = useState(String(Math.min(grid.rows, 8))),
    [left, setLeft] = useState("0"),
    [top, setTop] = useState("0"),
    sheet = {
      columns: whole(columns, 1, grid.columns),
      rows: whole(rows, 1, grid.rows),
      column: whole(left, 0, grid.columns - 1),
      row: whole(top, 0, grid.rows - 1),
    },
    cell = Math.max(12, Math.min(40, Math.floor(1400 / Math.max(sheet.columns, sheet.rows)))),
    [photo, setPhoto] = useState<Photo | null>(null),
    [corners, setCorners] = useState<Point[]>([]),
    [empty, setEmpty] = useState<Pixels | null>(null),
    [sensitivity, setSensitivity] = useState(0.5),
    [scores, setScores] = useState<CellScore[] | null>(null),
    [straight, setStraight] = useState<{ url: string; width: number; height: number } | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [rejected, setRejected] = useState<string[]>([]),
    [assign, setAssign] = useState<Record<string, string>>({});
  const tokens: CameraToken[] = useMemo(
    () =>
      (map.tokens ?? []).flatMap((t) => {
        const footprint = tokenFootprint(t);
        // Tiny tokens sit in a quarter of a square; the prototype leaves them to the DM.
        if (footprint < 1) return [];
        const centre = tokenCentre(t);
        return [{ id: t.id, label: t.label, column: Math.floor(centre.x - (footprint > 1 ? footprint / 2 - 0.5 : 0)), row: Math.floor(centre.y - (footprint > 1 ? footprint / 2 - 0.5 : 0)), size: footprint }];
      }),
    [map.tokens],
  );
  const lined = corners.length === 4 && convexQuad(corners),
    occupied = useMemo(
      () => (scores ?? []).filter((s) => s.occupied).map((s) => ({ column: s.column + sheet.column, row: s.row + sheet.row })),
      [scores, sheet.column, sheet.row],
    ),
    proposal = useMemo(
      () => (scores ? proposeMoves(tokens, occupied, sheet) : null),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [scores, tokens, occupied, sheet.column, sheet.row, sheet.columns, sheet.rows],
    ),
    moves = (proposal?.moves ?? []).filter((m) => !rejected.includes(m.tokenId)),
    labelOf = (id: string) => map.tokens?.find((t) => t.id === id)?.label ?? "Token";

  function analyse(next: Photo, quad: Point[] = corners) {
    setError("");
    setNotice("");
    setRejected([]);
    setAssign({});
    if (quad.length !== 4 || !convexQuad(quad)) return;
    try {
      const current = straighten(next, quad, sheet.columns, sheet.rows, cell);
      const sameSize = empty && empty.width === current.width && empty.height === current.height;
      setScores(occupancy(current, { columns: sheet.columns, rows: sheet.rows, cell, empty: sameSize ? empty : undefined, sensitivity }));
      setStraight({ url: pixelsUrl(current), width: current.width, height: current.height });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The picture could not be read.");
    }
  }
  function takePhoto(next: Photo) {
    setPhoto(next);
    setScores(null);
    setStraight(null);
    // A photo of a different size means the camera changed: the corners must be tapped again.
    if (photo && (photo.width !== next.width || photo.height !== next.height)) setCorners([]);
    else if (corners.length === 4) analyse(next);
  }
  function tapCorner(point: Point) {
    if (!photo) return;
    const next = corners.length >= 4 ? [point] : [...corners, point];
    setCorners(next);
    if (next.length === 4) {
      if (!convexQuad(next)) setError("Those corners cross over. Tap them again in order: top-left, top-right, bottom-right, bottom-left.");
      else analyse(photo, next);
    }
  }
  function useAsEmpty() {
    if (!photo || !lined) return;
    setEmpty(straighten(photo, corners, sheet.columns, sheet.rows, cell));
    setScores(null);
    setNotice("Saved as the empty sheet. Put the minis on it and take the next photo.");
  }
  async function send(list: ProposedMove[]) {
    if (!list.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await commandOutcome({
        kind: "map-token-move",
        mapId: map.id,
        grid: canonicalJson(grid),
        moves: list.map((m) => {
          const token = map.tokens!.find((t) => t.id === m.tokenId)!;
          return {
            tokenId: m.tokenId,
            before: {
              column: token.column,
              row: token.row,
              ...(token.offsetX !== undefined ? { offsetX: token.offsetX } : {}),
              ...(token.offsetY !== undefined ? { offsetY: token.offsetY } : {}),
            },
            after: { column: m.to.column, row: m.to.row },
          };
        }),
        // The DM is approving what is already on the real table, so drawn walls don't block it.
        ignoreWalls: true,
      });
      setNotice(mutationNotice(result, `${list.length === 1 ? "Token" : `${list.length} tokens`} moved.`));
      setRejected((r) => [...r, ...list.map((m) => m.tokenId)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The move was refused. Take a new photo and try again.");
    } finally {
      setBusy(false);
    }
  }
  function assignMove(c: Cell): ProposedMove | null {
    const token = tokens.find((t) => t.id === assign[cellKey(c)]);
    return token ? { tokenId: token.id, label: token.label, from: { column: token.column, row: token.row }, to: c, distance: 0 } : null;
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-display text-2xl">1. The sheet</h2>
        <p className="max-w-prose text-sm text-muted">
          How many squares are inside the four corners you will tap, and which map square the sheet's top-left square is.
        </p>
        <div className="grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Columns">
            <TextInput inputMode="numeric" value={columns} onChange={(e) => setColumns(e.target.value)} />
          </Field>
          <Field label="Rows">
            <TextInput inputMode="numeric" value={rows} onChange={(e) => setRows(e.target.value)} />
          </Field>
          <Field label="Map column">
            <TextInput inputMode="numeric" value={left} onChange={(e) => setLeft(e.target.value)} />
          </Field>
          <Field label="Map row">
            <TextInput inputMode="numeric" value={top} onChange={(e) => setTop(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-muted">
          Map columns and rows count from 0 at the top-left. This map is {grid.columns} × {grid.rows} squares.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-2xl">2. Take a photo</h2>
        <CameraCapture onPhoto={takePhoto} />
      </section>

      {photo && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl">3. Line up</h2>
          <p className="max-w-prose text-sm text-muted">
            {corners.length < 4
              ? `Tap the ${CORNER_NAMES[corners.length]} corner of the squares (${corners.length + 1} of 4).`
              : "The grid drawn over the photo should sit on your squares. Tap a corner again to start over."}
          </p>
          <PhotoCanvas photo={photo} corners={corners} columns={sheet.columns} rows={sheet.rows} onTap={tapCorner} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!lined} onClick={useAsEmpty}>
              This is the empty sheet
            </Button>
            <Button variant="secondary" disabled={!corners.length} onClick={() => setCorners([])}>
              Tap corners again
            </Button>
            {empty && (
              <Button variant="ghost" onClick={() => setEmpty(null)}>
                Forget the empty sheet
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">
            {empty
              ? "Comparing with the empty sheet you saved."
              : "No empty sheet saved: squares are read as paper or not paper. Saving an empty sheet first is more reliable."}
          </p>
          <label className="block max-w-sm text-sm">
            Sensitivity: {Math.round(sensitivity * 100)}%
            <input
              className="mt-1 w-full"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              onPointerUp={() => photo && lined && analyse(photo)}
              onKeyUp={() => photo && lined && analyse(photo)}
            />
          </label>
        </section>
      )}

      {straight && scores && proposal && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl">4. What the camera found</h2>
          <ResultCanvas
            straight={straight}
            cell={cell}
            scores={scores}
            sheet={sheet}
            tokens={tokens}
            moves={moves}
          />
          <p className="text-sm text-muted">
            {scores.filter((s) => s.occupied).length} squares with something on them. {proposal.unchanged.length} tokens
            haven't moved.
          </p>
          {moves.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-medium">Proposed moves</h3>
              <ul className="space-y-2">
                {moves.map((m) => (
                  <li key={m.tokenId} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-48">
                      {m.label}: column {m.from.column}, row {m.from.row} → column {m.to.column}, row {m.to.row}
                    </span>
                    <Button disabled={busy} onClick={() => void send([m])}>
                      Approve
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => setRejected((r) => [...r, m.tokenId])}>
                      Reject
                    </Button>
                  </li>
                ))}
              </ul>
              {moves.length > 1 && (
                <Button disabled={busy} onClick={() => void send(moves)}>
                  Approve all ({moves.length})
                </Button>
              )}
            </div>
          )}
          {proposal.unassigned.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-medium">New minis</h3>
              <p className="max-w-prose text-sm text-muted">
                No token is on these squares yet. Pick which token each mini is, and it moves there when you approve.
              </p>
              <ul className="space-y-2">
                {proposal.unassigned.map((c) => {
                  const move = assignMove(c);
                  return (
                    <li key={cellKey(c)} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-40">
                        Column {c.column}, row {c.row}
                      </span>
                      <Select
                        aria-label={`Token for column ${c.column}, row ${c.row}`}
                        value={assign[cellKey(c)] ?? ""}
                        onChange={(e) => setAssign((a) => ({ ...a, [cellKey(c)]: e.target.value }))}
                      >
                        <option value="">Not a mini / skip</option>
                        {tokens
                          .filter((t) => t.size === 1)
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                      </Select>
                      <Button disabled={busy || !move} onClick={() => move && void send([move])}>
                        Move it here
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {proposal.missing.length > 0 && (
            <p className="text-sm text-muted">
              Not seen on their squares, and no empty square to match: {proposal.missing.map(labelOf).join(", ")}. They stay
              where they are.
            </p>
          )}
          {proposal.skipped.length > 0 && (
            <p className="text-sm text-muted">
              Large or bigger tokens are left for you to move by hand in this prototype: {proposal.skipped.map(labelOf).join(", ")}.
            </p>
          )}
        </section>
      )}
      {notice && <p className="text-sm">{notice}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** A live camera with Snap, or the phone's own camera app through a file picker. */
function CameraCapture({ onPhoto }: { onPhoto: (photo: Photo) => void }) {
  const video = useRef<HTMLVideoElement>(null),
    [stream, setStream] = useState<MediaStream | null>(null),
    [error, setError] = useState("");
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);
  async function start() {
    setError("");
    try {
      setStream(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
          audio: false,
        }),
      );
    } catch {
      setError("The camera didn't open. Allow camera access for this site, or use Take or choose a photo.");
    }
  }
  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    onPhoto(toPhoto(v, v.videoWidth, v.videoHeight));
  }
  function choose(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file),
      image = new Image();
    image.onload = () => {
      onPhoto(toPhoto(image, image.naturalWidth, image.naturalHeight));
      URL.revokeObjectURL(url);
    };
    image.onerror = () => setError("That file couldn't be opened as a picture.");
    image.src = url;
  }
  return (
    <div className="space-y-3">
      <p className="max-w-prose text-sm text-muted">
        Hold the camera over the sheet, or better, rest it on something so it doesn't move between photos. The photo stays on
        this device.
      </p>
      <div className="flex flex-wrap gap-2">
        {stream ? (
          <>
            <Button onClick={snap}>Snap</Button>
            <Button variant="secondary" onClick={() => setStream(null)}>
              Stop camera
            </Button>
          </>
        ) : (
          <Button onClick={() => void start()}>Start camera</Button>
        )}
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-sm border border-border bg-subtle px-4 text-sm font-medium">
          Take or choose a photo
          <input
            className="sr-only"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {stream && <video ref={video} autoPlay playsInline muted className="w-full max-w-2xl rounded-sm border border-border" />}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** The photo with the tapped corners and, once all four are in, the grid they imply. */
function PhotoCanvas({
  photo,
  corners,
  columns,
  rows,
  onTap,
}: {
  photo: Photo;
  corners: Point[];
  columns: number;
  rows: number;
  onTap: (p: Point) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!,
      image = new Image();
    image.onload = () => {
      c.width = photo.width;
      c.height = photo.height;
      ctx.drawImage(image, 0, 0);
      const line = Math.max(2, photo.width / 400);
      if (corners.length === 4 && convexQuad(corners)) {
        const h = homography(
          [
            { x: 0, y: 0 },
            { x: columns, y: 0 },
            { x: columns, y: rows },
            { x: 0, y: rows },
          ],
          corners,
        );
        ctx.strokeStyle = "rgba(0, 170, 255, 0.85)";
        ctx.lineWidth = line;
        ctx.beginPath();
        for (let x = 0; x <= columns; x++) {
          const a = project(h, { x, y: 0 }),
            b = project(h, { x, y: rows });
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        for (let y = 0; y <= rows; y++) {
          const a = project(h, { x: 0, y }),
            b = project(h, { x: columns, y });
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }
      corners.forEach((p, i) => {
        ctx.fillStyle = "rgba(255, 60, 60, 0.9)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, line * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "white";
        ctx.font = `bold ${line * 6}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), p.x, p.y);
      });
    };
    image.src = photo.url;
  }, [photo, corners, columns, rows]);
  return (
    <canvas
      ref={canvas}
      aria-label="Photo of the table: tap the four corners of the squares"
      className="w-full max-w-2xl touch-manipulation rounded-sm border border-border"
      onClick={(e) => {
        const c = e.currentTarget,
          box = c.getBoundingClientRect();
        onTap({ x: ((e.clientX - box.left) / box.width) * c.width, y: ((e.clientY - box.top) / box.height) * c.height });
      }}
    />
  );
}

/** The straightened sheet: found squares outlined, tokens labelled, proposed moves as arrows. */
function ResultCanvas({
  straight,
  cell,
  scores,
  sheet,
  tokens,
  moves,
}: {
  straight: { url: string; width: number; height: number };
  cell: number;
  scores: CellScore[];
  sheet: { column: number; row: number; columns: number; rows: number };
  tokens: CameraToken[];
  moves: ProposedMove[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!,
      image = new Image(),
      at = (column: number, row: number) => ({ x: (column - sheet.column + 0.5) * cell, y: (row - sheet.row + 0.5) * cell });
    image.onload = () => {
      c.width = straight.width;
      c.height = straight.height;
      ctx.drawImage(image, 0, 0);
      ctx.lineWidth = Math.max(2, cell / 10);
      for (const s of scores) {
        if (!s.occupied) continue;
        ctx.strokeStyle = "rgba(255, 140, 0, 0.95)";
        ctx.strokeRect(s.column * cell + 2, s.row * cell + 2, cell - 4, cell - 4);
      }
      ctx.font = `${Math.max(9, cell / 3)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const t of tokens) {
        const p = at(t.column, t.row);
        if (p.x < 0 || p.y < 0 || p.x > c.width || p.y > c.height) continue;
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        ctx.fillRect(p.x - cell / 2 + 1, p.y + cell / 6, cell - 2, cell / 3);
        ctx.fillStyle = "white";
        ctx.fillText(t.label.slice(0, 8), p.x, p.y + cell / 3);
      }
      ctx.strokeStyle = "rgba(0, 170, 255, 0.95)";
      for (const m of moves) {
        const a = at(m.from.column, m.from.row),
          b = at(m.to.column, m.to.row),
          angle = Math.atan2(b.y - a.y, b.x - a.x),
          head = cell / 3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(angle - 0.5), b.y - head * Math.sin(angle - 0.5));
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(angle + 0.5), b.y - head * Math.sin(angle + 0.5));
        ctx.stroke();
      }
    };
    image.src = straight.url;
  }, [straight, cell, scores, sheet.column, sheet.row, tokens, moves]);
  return (
    <canvas
      ref={canvas}
      aria-label="The straightened sheet: found squares outlined in orange, proposed moves as blue arrows"
      className="w-full max-w-2xl rounded-sm border border-border"
    />
  );
}
