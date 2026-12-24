import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSiteOwner } from "@/lib/account/use-site-owner";
import { useSeat } from "@/lib/quire/seat";
import { useEconomy } from "@/lib/quire/economy-context";
import { readWorld, type CampaignMap } from "@/lib/quire/world-schema";
import { canonicalJson } from "@/lib/quire/canonical-json";
import { tokenCentre, tokenFootprint } from "@/lib/quire/tabletop-geometry";
import { mutationNotice } from "@/lib/quire/mutation-outcome";
import type { Pixels, Point } from "@/lib/table-camera/homography";
import {
  matchGrid,
  meshCentre,
  meshCorners,
  meshFromQuad,
  meshIndex,
  scaleMesh,
  similarity,
  straightenMesh,
  type Mesh,
} from "@/lib/table-camera/mesh";
import { occupancy, type Cell, type CellScore } from "@/lib/table-camera/occupancy";
import { proposeMoves, type CameraToken, type ProposedMove, type SheetArea } from "@/lib/table-camera/propose";
import { clampArea, matFit, readCameraSettings, saveCameraSettings, type CameraSettings } from "@/lib/table-camera/settings";
import { Button, Field, Select, TextInput } from "./ui";

/**
 * Table camera (owner-only prototype; design https://claude.ai/artifact/K7tXcx45NMh5W7cF8NXpLn).
 * A picture of the table is straightened onto the camera area's squares, the squares with a mini
 * are found, and token moves are proposed; nothing is sent until the DM approves, and then only
 * as the ordinary `map-token-move` command. Photos stay on this device.
 *
 * Owner, 2026-12-24 (after the first test): the grid is a drawn overlay moved with one finger
 * and pinched, turned and moved with two; "Match grid lines" finds the drawn lines, bends and
 * all; tapping a square of the result assigns its token; the overlay shows the camera area's
 * squares set on the map; snapping also runs from the map (wheel, the C key, the camera button).
 */

/** Longest side of a stored photo, in pixels: enough detail, quick on a phone. */
const PHOTO_MAX = 1600;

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

/** A starting line-up: the area's squares centred on the picture, 80% of its width or height. */
function defaultMesh(area: SheetArea, aspect: number): Mesh {
  const gridAspect = area.columns / area.rows,
    w = gridAspect / aspect > 1 ? 0.8 : (0.8 * gridAspect) / aspect,
    h = (w * aspect) / gridAspect,
    x = (1 - w) / 2,
    y = (1 - h) / 2;
  return meshFromQuad(
    [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    area.columns,
    area.rows,
  );
}

export function TableCamera({ mapId }: { mapId?: string }) {
  const owner = useSiteOwner(),
    seat = useSeat();
  if (owner === null) return <p className="text-muted">Checking access…</p>;
  if (!owner)
    return <p className="max-w-prose text-muted">Table camera is being tested and is open only to the site owner for now.</p>;
  if (seat.role !== "dm") return <p className="max-w-prose text-muted">Open a campaign as its DM to use the table camera.</p>;
  return <TableCameraWorkspace initialMap={mapId} />;
}

function TableCameraWorkspace({ initialMap }: { initialMap?: string }) {
  const { journal } = useEconomy(),
    maps = useMemo(() => readWorld(journal?.world).maps.filter((m) => m.grid), [journal?.world]),
    [mapId, setMapId] = useState(initialMap ?? ""),
    map = maps.find((m) => m.id === mapId) ?? maps[0];
  if (!map)
    return (
      <p className="max-w-prose text-muted">
        This campaign has no map with a combat grid yet. On a map, press and hold (or right-click) and choose Grid › Size from a
        square, then come back.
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
      <CameraSession key={map.id} map={map} />
    </div>
  );
}

/** The camera for one map: on the Table camera page, or in a panel over the map (`compact`). */
export function CameraSession({ map, compact = false, snapRequest = 0 }: { map: CampaignMap; compact?: boolean; snapRequest?: number }) {
  const { commandOutcome } = useEconomy(),
    grid = map.grid!,
    [settings, setSettings] = useState<CameraSettings>(() => readCameraSettings(map.id, grid)),
    area = settings.area,
    cell = Math.max(12, Math.min(40, Math.floor(1400 / Math.max(area.columns, area.rows)))),
    [stream, setStream] = useState<MediaStream | null>(null),
    video = useRef<HTMLVideoElement | null>(null),
    [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null),
    [photo, setPhoto] = useState<Photo | null>(null),
    [adjusting, setAdjusting] = useState(!settings.mesh),
    [empty, setEmpty] = useState<{ pixels: Pixels; mesh: string } | null>(null),
    [scores, setScores] = useState<CellScore[] | null>(null),
    [straight, setStraight] = useState<{ url: string; width: number; height: number } | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [rejected, setRejected] = useState<string[]>([]),
    [picks, setPicks] = useState<Record<string, string>>({}),
    [selected, setSelected] = useState<Cell | null>(null),
    pendingSnap = useRef(false);
  // Another screen (the map's Camera area) may change the area while this is open.
  useEffect(() => {
    const reload = (e: Event) => {
      if ((e as CustomEvent).detail === map.id) setSettings(readCameraSettings(map.id, grid));
    };
    window.addEventListener("lootsplit:table-camera", reload);
    return () => window.removeEventListener("lootsplit:table-camera", reload);
  }, [map.id, grid]);
  const update = useCallback(
    (next: Partial<CameraSettings>) =>
      setSettings((s) => {
        const merged = { ...s, ...next };
        saveCameraSettings(map.id, merged);
        return merged;
      }),
    [map.id],
  );
  const picture = photo ?? (videoSize ? { width: videoSize.width, height: videoSize.height } : null),
    mesh = useMemo(
      // Recomputed only when the picture's size changes, not for every new picture object.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      () => settings.mesh ?? (picture ? defaultMesh(area, picture.width / picture.height) : undefined),
      [settings.mesh, picture?.width, picture?.height, area],
    );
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
  const occupied = useMemo(
      () => (scores ?? []).filter((s) => s.occupied).map((s) => ({ column: s.column + area.column, row: s.row + area.row })),
      [scores, area.column, area.row],
    ),
    overrides = useMemo(() => {
      const fixed: { tokenId: string; cell: Cell }[] = [],
        ignore: Cell[] = [];
      for (const [k, v] of Object.entries(picks)) {
        const [column, row] = k.split(",").map(Number);
        if (v === "none") ignore.push({ column, row });
        else fixed.push({ tokenId: v, cell: { column, row } });
      }
      return { fixed, ignore };
    }, [picks]),
    proposal = useMemo(() => (scores ? proposeMoves(tokens, occupied, area, [], overrides) : null), [scores, tokens, occupied, area, overrides]),
    moves = (proposal?.moves ?? []).filter((m) => !rejected.includes(m.tokenId)),
    labelOf = (id: string) => map.tokens?.find((t) => t.id === id)?.label ?? "Token";

  // Live camera.
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
    if (!stream) setVideoSize(null);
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
      pendingSnap.current = false;
      setError("The camera didn't open. Allow camera access for this site, or use Take or choose a photo.");
    }
  }
  function grab(): Photo | null {
    const v = video.current;
    if (!v || !v.videoWidth) return null;
    return toPhoto(v, v.videoWidth, v.videoHeight);
  }
  function snap() {
    const next = grab();
    if (!next) return;
    setPhoto(next);
    analyse(next, mesh ?? defaultMesh(area, next.width / next.height));
  }
  // The latest snap, for the camera's own callbacks (they outlive the render that made them).
  const snapNow = useRef(snap);
  snapNow.current = snap;
  // Snap from the map (wheel, C key): start the camera first if it isn't running.
  useEffect(() => {
    if (!snapRequest) return;
    if (stream && videoSize) snap();
    else {
      pendingSnap.current = true;
      if (!stream) void start();
    }
    // Only a new request snaps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapRequest]);
  function choose(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file),
      image = new Image();
    image.onload = () => {
      const next = toPhoto(image, image.naturalWidth, image.naturalHeight);
      setPhoto(next);
      analyse(next, settings.mesh ?? defaultMesh(area, next.width / next.height));
      URL.revokeObjectURL(url);
    };
    image.onerror = () => setError("That file couldn't be opened as a picture.");
    image.src = url;
  }

  function analyse(next: Photo, lineUp: Mesh | undefined) {
    setError("");
    setNotice("");
    setRejected([]);
    setPicks({});
    setSelected(null);
    if (!lineUp) return;
    try {
      const inPixels = scaleMesh(lineUp, next.width, next.height),
        current = straightenMesh(next, inPixels, cell),
        sameEmpty = empty && empty.mesh === JSON.stringify(lineUp) && empty.pixels.width === current.width ? empty.pixels : undefined;
      setScores(occupancy(current, { columns: area.columns, rows: area.rows, cell, empty: sameEmpty, sensitivity: settings.sensitivity }));
      setStraight({ url: pixelsUrl(current), width: current.width, height: current.height });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The picture could not be read.");
    }
  }
  function changeMesh(next: Mesh) {
    update({ mesh: scaleMesh(next, 1, 1) });
    setScores(null);
    setStraight(null);
  }
  function matchLines() {
    const source = photo ?? grab();
    if (!source || !mesh) return setError("Snap or choose a photo first, then match the grid lines.");
    if (!photo) setPhoto(source);
    setBusy(true);
    setError("");
    // Let the button show it is working before the search takes the main thread.
    setTimeout(() => {
      try {
        const result = matchGrid(source, scaleMesh(mesh, source.width, source.height)),
          normal = scaleMesh(result.mesh, 1 / source.width, 1 / source.height);
        update({ mesh: normal });
        analyse(source, normal);
        setNotice(
          result.matched >= result.crossings * 0.6
            ? `Matched ${result.matched} of ${result.crossings} grid crossings to the drawn lines.`
            : `Only ${result.matched} of ${result.crossings} crossings found drawn lines. Line the grid up more closely by hand (within a third of a square) and match again.`,
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "The grid lines could not be matched.");
      } finally {
        setBusy(false);
      }
    }, 30);
  }
  function useAsEmpty() {
    if (!photo || !mesh) return;
    setEmpty({ pixels: straightenMesh(photo, scaleMesh(mesh, photo.width, photo.height), cell), mesh: JSON.stringify(mesh) });
    setScores(null);
    setNotice("Saved as the empty sheet for this visit. Put the minis on it and snap again.");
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
      setError(e instanceof Error ? e.message : "The move was refused. Snap again and try again.");
    } finally {
      setBusy(false);
    }
  }
  function pick(c: Cell, value: string | null) {
    setPicks((p) => {
      const next = Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== cellKey(c) && (value === "none" || v !== value)));
      if (value) next[cellKey(c)] = value;
      return next;
    });
    if (value && value !== "none") setRejected((r) => r.filter((id) => id !== value));
    setSelected(null);
  }

  const fit = matFit(grid, settings.mat),
    // The video stays mounted while the camera runs (a photo is shown over it), so Snap and the
    // map's C key always have a live frame.
    liveVideo = stream ? (
      <video
        ref={(el) => {
          // A callback ref: the element can remount (overlay on or off) and must keep the stream.
          video.current = el;
          if (el && el.srcObject !== stream) el.srcObject = stream;
        }}
        autoPlay
        playsInline
        muted
        className={photo ? "pointer-events-none absolute left-0 top-0 h-px w-px opacity-0" : "block w-full"}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setVideoSize({ width: v.videoWidth, height: v.videoHeight });
        }}
        onLoadedData={() => {
          if (pendingSnap.current) {
            pendingSnap.current = false;
            setTimeout(() => snapNow.current(), 300);
          }
        }}
      />
    ) : null,
    background: ReactNode =
      photo || stream ? (
        <>
          {liveVideo}
          {photo && <img src={photo.url} alt="" className="block w-full select-none" draggable={false} />}
        </>
      ) : null;
  const h2 = compact ? "font-display text-lg" : "font-display text-2xl";
  return (
    <div className={compact ? "space-y-4 text-sm" : "space-y-6"}>
      <section className="space-y-2">
        {!compact && <h2 className={h2}>Camera area</h2>}
        <p className="max-w-prose text-sm text-muted">
          The camera watches map columns {area.column + 1}–{area.column + area.columns} and rows {area.row + 1}–{area.row + area.rows} (
          {area.columns} × {area.rows} squares). Your mat is {settings.mat.columns} × {settings.mat.rows}.{" "}
          {fit === "fits"
            ? "The map and the mat match."
            : fit === "map-bigger"
              ? "The map is bigger than the mat: move the camera area on the map (wheel › Camera area) to the part on your table."
              : "The map is smaller than the mat: line the grid up with only the part of the mat the map covers."}
        </p>
        {!compact && <AreaFields map={map} settings={settings} update={update} />}
      </section>

      <section className="space-y-3">
        {!compact && <h2 className={h2}>Camera</h2>}
        <div className="flex flex-wrap gap-2">
          {stream ? (
            <>
              <Button onClick={snap} aria-keyshortcuts={compact ? "C" : undefined}>
                Snap{compact ? " (C)" : ""}
              </Button>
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
          {photo && stream && (
            <Button variant="ghost" onClick={() => setPhoto(null)}>
              Back to the live view
            </Button>
          )}
        </div>
        {background && mesh && picture && (photo || videoSize) ? (
          <GridOverlay width={picture.width} height={picture.height} mesh={mesh} active={adjusting} onChange={changeMesh}>
            {background}
          </GridOverlay>
        ) : (
          background
        )}
        {picture && (
          <>
            <p className="max-w-prose text-xs text-muted">
              {adjusting
                ? "Drag the grid with one finger, or a corner dot to tilt it. Use two fingers to move, turn and resize it (mouse: drag, wheel to resize, Shift + wheel to turn). Then Match grid lines."
                : "The grid is saved for this map on this device. Adjust it if the camera moved."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant={adjusting ? "primary" : "secondary"} onClick={() => setAdjusting((a) => !a)}>
                {adjusting ? "Done adjusting" : "Adjust grid"}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={matchLines}>
                {busy ? "Matching…" : "Match grid lines"}
              </Button>
              <Button variant="ghost" onClick={() => (update({ mesh: undefined }), setAdjusting(true))}>
                Reset grid
              </Button>
              <Button variant="secondary" disabled={!photo} onClick={useAsEmpty}>
                This is the empty sheet
              </Button>
              {empty && (
                <Button variant="ghost" onClick={() => setEmpty(null)}>
                  Forget the empty sheet
                </Button>
              )}
            </div>
            <label className="block max-w-sm text-sm">
              Sensitivity: {Math.round(settings.sensitivity * 100)}%
              <input
                className="mt-1 w-full"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sensitivity}
                onChange={(e) => update({ sensitivity: Number(e.target.value) })}
                onPointerUp={() => photo && analyse(photo, mesh)}
                onKeyUp={() => photo && analyse(photo, mesh)}
              />
            </label>
          </>
        )}
        <p className="text-xs text-muted">Photos stay on this device. Rest the camera on something so it doesn't move between snaps.</p>
      </section>

      {straight && scores && proposal && (
        <section className="space-y-3">
          <h2 className={h2}>What the camera found</h2>
          <p className="max-w-prose text-sm text-muted">
            Tap a square to say which token is on it, or that nothing is. {scores.filter((s) => s.occupied).length} squares with
            something on them; {proposal.unchanged.length} tokens haven't moved.
          </p>
          <ResultCanvas
            straight={straight}
            cell={cell}
            scores={scores}
            area={area}
            tokens={tokens}
            moves={moves}
            picks={picks}
            selected={selected}
            onSelect={setSelected}
          />
          {selected && (
            <SquarePicker
              cell={selected}
              tokens={tokens}
              current={picks[cellKey(selected)]}
              onPick={(v) => pick(selected, v)}
              onClose={() => setSelected(null)}
            />
          )}
          {moves.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-medium">Proposed moves</h3>
              <ul className="space-y-2">
                {moves.map((m) => (
                  <li key={m.tokenId} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-48">
                      {m.label}: column {m.from.column + 1}, row {m.from.row + 1} → column {m.to.column + 1}, row {m.to.row + 1}
                      {overrides.fixed.some((f) => f.tokenId === m.tokenId) ? " (you chose)" : ""}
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
            <p className="max-w-prose text-sm text-muted">
              {proposal.unassigned.length} square{proposal.unassigned.length === 1 ? "" : "s"} with a mini no token accounts for
              (marked with ?). Tap one to choose its token.
            </p>
          )}
          {proposal.missing.length > 0 && (
            <p className="text-sm text-muted">
              Not seen on their squares, and no empty square to match: {proposal.missing.map(labelOf).join(", ")}. They stay where
              they are unless you tap their square.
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

/** The camera area and mat by numbers (the map's Camera area box sets the same values). */
function AreaFields({ map, settings, update }: { map: CampaignMap; settings: CameraSettings; update: (s: Partial<CameraSettings>) => void }) {
  const grid = map.grid!,
    [mat, setMat] = useState({ columns: String(settings.mat.columns), rows: String(settings.mat.rows) }),
    [pos, setPos] = useState({ column: String(settings.area.column + 1), row: String(settings.area.row + 1) });
  useEffect(() => setPos({ column: String(settings.area.column + 1), row: String(settings.area.row + 1) }), [settings.area.column, settings.area.row]);
  const apply = () => {
    const nextMat = { columns: whole(mat.columns, 1, 200), rows: whole(mat.rows, 1, 200) },
      area = clampArea(
        {
          column: whole(pos.column, 1, grid.columns) - 1,
          row: whole(pos.row, 1, grid.rows) - 1,
          columns: Math.min(grid.columns, nextMat.columns),
          rows: Math.min(grid.rows, nextMat.rows),
        },
        grid,
      );
    const sameSize = area.columns === settings.area.columns && area.rows === settings.area.rows;
    update({ mat: nextMat, area, ...(sameSize ? {} : { mesh: undefined }) });
  };
  return (
    <details className="max-w-xl">
      <summary className="cursor-pointer text-sm">Mat size and camera area by numbers</summary>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Mat columns">
          <TextInput inputMode="numeric" value={mat.columns} onChange={(e) => setMat((m) => ({ ...m, columns: e.target.value }))} />
        </Field>
        <Field label="Mat rows">
          <TextInput inputMode="numeric" value={mat.rows} onChange={(e) => setMat((m) => ({ ...m, rows: e.target.value }))} />
        </Field>
        <Field label="First map column">
          <TextInput inputMode="numeric" value={pos.column} onChange={(e) => setPos((p) => ({ ...p, column: e.target.value }))} />
        </Field>
        <Field label="First map row">
          <TextInput inputMode="numeric" value={pos.row} onChange={(e) => setPos((p) => ({ ...p, row: e.target.value }))} />
        </Field>
      </div>
      <Button className="mt-2" variant="secondary" onClick={apply}>
        Save area
      </Button>
    </details>
  );
}

/**
 * The grid drawn over the live camera or a photo. One finger drags the grid or a corner dot
 * (tilt); two fingers move, turn and resize it; a mouse drags, the wheel resizes and Shift +
 * wheel turns; with focus, arrows move it, + and − resize, [ and ] turn.
 */
function GridOverlay({
  width,
  height,
  mesh,
  active,
  onChange,
  children,
}: {
  width: number;
  height: number;
  /** As fractions of the picture. */
  mesh: Mesh;
  active: boolean;
  onChange: (mesh: Mesh) => void;
  children: ReactNode;
}) {
  const svg = useRef<SVGSVGElement>(null),
    px = useMemo(() => scaleMesh(mesh, width, height), [mesh, width, height]),
    corners = meshCorners(px),
    pointers = useRef(new Map<number, Point>()),
    gesture = useRef<{ kind: "move" | "corner" | "two"; start: Mesh; corner?: number; from: Point[] } | null>(null),
    [live, setLive] = useState<Mesh | null>(null),
    shown = live ?? px;
  const toImage = (e: { clientX: number; clientY: number }): Point => {
    const box = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * width, y: ((e.clientY - box.top) / box.height) * height };
  };
  const commit = (m: Mesh) => onChange(scaleMesh(m, 1 / width, 1 / height));
  const begin = () => {
    const pts = [...pointers.current.values()],
      start = live ?? px;
    if (pts.length >= 2) gesture.current = { kind: "two", start, from: pts.slice(0, 2) };
    else {
      const p = pts[0],
        scale = width / (svg.current?.getBoundingClientRect().width || width),
        near = meshCorners(start).findIndex((c) => Math.hypot(c.x - p.x, c.y - p.y) < 28 * scale);
      gesture.current = near >= 0 ? { kind: "corner", start, corner: near, from: [p] } : { kind: "move", start, from: [p] };
    }
  };
  const move = () => {
    const g = gesture.current;
    if (!g) return;
    const pts = [...pointers.current.values()];
    if (g.kind === "two" && pts.length >= 2) {
      const [a0, b0] = g.from,
        [a1, b1] = pts,
        c0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 },
        c1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 },
        scale = Math.hypot(b1.x - a1.x, b1.y - a1.y) / Math.max(1, Math.hypot(b0.x - a0.x, b0.y - a0.y)),
        angle = Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x);
      setLive(similarity(g.start, c0, { x: c1.x - c0.x, y: c1.y - c0.y }, scale, angle));
    } else if (pts.length === 1) {
      const p = pts[0],
        d = { x: p.x - g.from[0].x, y: p.y - g.from[0].y };
      if (g.kind === "corner") {
        const quad = meshCorners(g.start).map((c, i) => (i === g.corner ? { x: c.x + d.x, y: c.y + d.y } : c));
        try {
          setLive(meshFromQuad(quad, g.start.columns, g.start.rows));
        } catch {
          // A collapsed shape: keep the last good one.
        }
      } else setLive(similarity(g.start, { x: 0, y: 0 }, d, 1, 0));
    }
  };
  const end = () => {
    if (live) commit(live);
    setLive(null);
    gesture.current = null;
  };
  const nudge = (m: Mesh) => commit(m);
  const centre = meshCentre(shown),
    lines: string[] = [];
  for (let r = 0; r <= shown.rows; r++) {
    const pts = [];
    for (let c = 0; c <= shown.columns; c++) pts.push(shown.points[meshIndex(shown, c, r)]);
    lines.push(pts.map((p) => `${p.x},${p.y}`).join(" "));
  }
  for (let c = 0; c <= shown.columns; c++) {
    const pts = [];
    for (let r = 0; r <= shown.rows; r++) pts.push(shown.points[meshIndex(shown, c, r)]);
    lines.push(pts.map((p) => `${p.x},${p.y}`).join(" "));
  }
  const stroke = Math.max(1.5, width / 700);
  return (
    <div className={`relative w-full max-w-3xl overflow-hidden rounded-sm border ${active ? "border-sky-400" : "border-border"}`}>
      {children}
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 h-full w-full"
        style={{ touchAction: active ? "none" : "auto", cursor: active ? "move" : "default", pointerEvents: active ? "auto" : "none" }}
        role="application"
        aria-label="Camera grid: drag to move, two fingers to turn and resize, corner dots to tilt"
        tabIndex={active ? 0 : -1}
        onPointerDown={(e) => {
          if (!active) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, toImage(e));
          begin();
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId)) return;
          pointers.current.set(e.pointerId, toImage(e));
          move();
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (live && pointers.current.size) {
            // One finger lifted from a pinch: carry on with the other from here.
            commit(live);
            gesture.current = { kind: "move", start: live, from: [...pointers.current.values()] };
            return;
          }
          if (!pointers.current.size) end();
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          if (!pointers.current.size) end();
        }}
        onWheel={(e) => {
          if (!active) return;
          e.preventDefault();
          const at = toImage(e);
          nudge(e.shiftKey ? similarity(px, at, { x: 0, y: 0 }, 1, e.deltaY > 0 ? 0.01 : -0.01) : similarity(px, at, { x: 0, y: 0 }, e.deltaY > 0 ? 0.98 : 1.02, 0));
        }}
        onKeyDown={(e) => {
          const step = width / 300,
            map: Record<string, () => Mesh> = {
              ArrowLeft: () => similarity(px, centre, { x: -step, y: 0 }, 1, 0),
              ArrowRight: () => similarity(px, centre, { x: step, y: 0 }, 1, 0),
              ArrowUp: () => similarity(px, centre, { x: 0, y: -step }, 1, 0),
              ArrowDown: () => similarity(px, centre, { x: 0, y: step }, 1, 0),
              "+": () => similarity(px, centre, { x: 0, y: 0 }, 1.01, 0),
              "=": () => similarity(px, centre, { x: 0, y: 0 }, 1.01, 0),
              "-": () => similarity(px, centre, { x: 0, y: 0 }, 0.99, 0),
              "[": () => similarity(px, centre, { x: 0, y: 0 }, 1, -0.005),
              "]": () => similarity(px, centre, { x: 0, y: 0 }, 1, 0.005),
            };
          if (!map[e.key]) return;
          e.preventDefault();
          nudge(map[e.key]());
        }}
      >
        <polyline
          points={[...corners, corners[0]].map((p) => `${p.x},${p.y}`).join(" ")}
          fill={active ? "rgba(0,170,255,0.06)" : "none"}
          stroke="none"
        />
        {lines.map((points, i) => (
          <polyline key={i} points={points} fill="none" stroke="rgba(0,170,255,0.85)" strokeWidth={stroke} vectorEffect="non-scaling-stroke" />
        ))}
        {active &&
          meshCorners(shown).map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={stroke * 6} fill="rgba(255,60,60,0.9)" stroke="white" strokeWidth={stroke} />
          ))}
      </svg>
    </div>
  );
}

/** Choose which token is on a tapped square, or that nothing is. */
function SquarePicker({
  cell,
  tokens,
  current,
  onPick,
  onClose,
}: {
  cell: Cell;
  tokens: CameraToken[];
  current?: string;
  onPick: (value: string | null) => void;
  onClose: () => void;
}) {
  const sorted = tokens
    .filter((t) => t.size === 1)
    .sort((a, b) => Math.hypot(a.column - cell.column, a.row - cell.row) - Math.hypot(b.column - cell.column, b.row - cell.row));
  return (
    <div role="group" aria-label={`Column ${cell.column + 1}, row ${cell.row + 1}`} className="space-y-2 rounded-sm border border-border p-3">
      <p className="font-medium">
        Column {cell.column + 1}, row {cell.row + 1}: which token is here?
      </p>
      <div className="flex flex-wrap gap-2">
        {sorted.map((t) => (
          <Button key={t.id} variant={current === t.id ? "primary" : "secondary"} onClick={() => onPick(t.id)}>
            {t.label}
          </Button>
        ))}
        <Button variant={current === "none" ? "primary" : "ghost"} onClick={() => onPick("none")}>
          Nothing here
        </Button>
        {current && (
          <Button variant="ghost" onClick={() => onPick(null)}>
            Let the camera decide
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {!sorted.length && <p className="text-sm text-muted">No tokens on this map yet. Add them from the map's wheel first.</p>}
    </div>
  );
}

/** The straightened area: found squares outlined, tokens labelled, moves as arrows; tap a square. */
function ResultCanvas({
  straight,
  cell,
  scores,
  area,
  tokens,
  moves,
  picks,
  selected,
  onSelect,
}: {
  straight: { url: string; width: number; height: number };
  cell: number;
  scores: CellScore[];
  area: SheetArea;
  tokens: CameraToken[];
  moves: ProposedMove[];
  picks: Record<string, string>;
  selected: Cell | null;
  onSelect: (c: Cell) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!,
      image = new Image(),
      at = (column: number, row: number) => ({ x: (column - area.column + 0.5) * cell, y: (row - area.row + 0.5) * cell }),
      taken = new Set([...tokens.map((t) => cellKey(t)), ...moves.map((m) => cellKey(m.to))]);
    image.onload = () => {
      c.width = straight.width;
      c.height = straight.height;
      ctx.drawImage(image, 0, 0);
      ctx.lineWidth = Math.max(2, cell / 10);
      ctx.font = `bold ${Math.max(9, cell / 2)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const s of scores) {
        const k = cellKey({ column: s.column + area.column, row: s.row + area.row });
        if (picks[k] === "none" || (!s.occupied && !picks[k])) continue;
        ctx.strokeStyle = picks[k] ? "rgba(40, 200, 90, 0.95)" : "rgba(255, 140, 0, 0.95)";
        ctx.strokeRect(s.column * cell + 2, s.row * cell + 2, cell - 4, cell - 4);
        if (!taken.has(k) && !picks[k]) {
          ctx.fillStyle = "rgba(255, 140, 0, 0.95)";
          ctx.fillText("?", (s.column + 0.5) * cell, (s.row + 0.5) * cell);
        }
      }
      ctx.font = `${Math.max(9, cell / 3)}px sans-serif`;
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
      if (selected) {
        ctx.strokeStyle = "white";
        ctx.setLineDash([cell / 6, cell / 8]);
        ctx.strokeRect((selected.column - area.column) * cell, (selected.row - area.row) * cell, cell, cell);
        ctx.setLineDash([]);
      }
    };
    image.src = straight.url;
  }, [straight, cell, scores, area.column, area.row, tokens, moves, picks, selected]);
  return (
    <canvas
      ref={canvas}
      aria-label="The straightened table: found squares in orange, your choices in green, proposed moves as blue arrows. Tap a square to choose its token."
      className="w-full max-w-3xl cursor-pointer touch-manipulation rounded-sm border border-border"
      onClick={(e) => {
        const c = e.currentTarget,
          box = c.getBoundingClientRect(),
          x = ((e.clientX - box.left) / box.width) * c.width,
          y = ((e.clientY - box.top) / box.height) * c.height,
          column = Math.floor(x / cell),
          row = Math.floor(y / cell);
        if (column < 0 || row < 0 || column >= area.columns || row >= area.rows) return;
        onSelect({ column: column + area.column, row: row + area.row });
      }}
    />
  );
}
