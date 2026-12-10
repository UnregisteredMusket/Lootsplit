import "./compass.css";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  COMPASS,
  DIAL_SLOTS,
  FAN_STEP,
  areaAngle,
  dialRotation,
  dialSlot,
  dialSlotAt,
  diePosition,
  dragTarget,
  fanAngle,
  sectorPath,
  type CompassArea,
  type CompassScreen,
  type DragTarget,
} from "@/lib/quire/compass";
import { dieMesh, faceUp, quatAxis, quatMul, slerp, type CompassDie, type Quat } from "@/lib/quire/die-mesh";
import { hapticTick } from "@/lib/mobile/haptics";
import { DieFaces } from "./die-face";

/** One small line drawing per area, drawn round 0,0 in a 28-unit box. */
const GLYPHS: Record<string, string> = {
  character: "M-12 -10L0 -14L12 -10V1Q9 10 0 14Q-9 10 -12 1Z M0 -8V8 M-6 -1H6",
  gear: "M-9 -6H9L11 12H-11Z M-5 -6V-9Q0 -15 5 -9V-6 M-4 2H4",
  money: "M-12 -6A12 5 0 1 0 12 -6A12 5 0 1 0 -12 -6 M-12 -6V6A12 5 0 0 0 12 6V-6 M-12 0A12 5 0 0 0 12 0",
  treasury: "M-12 -6A12 5 0 1 0 12 -6A12 5 0 1 0 -12 -6 M-12 -6V6A12 5 0 0 0 12 6V-6 M-12 0A12 5 0 0 0 12 0",
  world: "M-13 0A13 13 0 1 0 13 0A13 13 0 1 0 -13 0 M0 -9L3 -3L9 0L3 3L0 9L-3 3L-9 0L-3 -3Z",
  story: "M-13 -10Q-6 -13 0 -9Q6 -13 13 -10V10Q6 7 0 11Q-6 7 -13 10Z M0 -9V11",
  campaign: "M-12 -9H12V6H-2L-8 12V6H-12Z",
  session: "M-8 -13H8 M-8 13H8 M-7 -13Q-7 -3 0 0Q7 3 7 13 M7 -13Q7 -3 0 0Q-7 3 -7 13",
  encounters: "M-13 -13L-10 -5L8 13L13 8L-5 -10Z M-13 13L13 -13 M7 -13L13 -13L13 -7 M-13 7L-7 13",
  party: "M-10 -7A4 4 0 1 0 -2 -7A4 4 0 1 0 -10 -7 M2 -7A4 4 0 1 0 10 -7A4 4 0 1 0 2 -7 M-13 12V7Q-6 -1 0 6Q6 -1 13 7V12Z",
  people: "M-5 -8A5 5 0 1 0 5 -8A5 5 0 1 0 -5 -8 M-10 13V8Q0 -3 10 8V13Z",
  market: "M-13 -4L-10 -12H10L13 -4Z M-11 -4V12H11V-4 M-3 12V3H3V12 M-13 -4Q-9 1 -6.5 -4Q-3 1 0 -4Q3 1 6.5 -4Q9 1 13 -4",
};
const FALLBACK_GLYPH = "M0 -13L4 -4L13 0L4 4L0 13L-4 4L-13 0L-4 -4Z";
const C = COMPASS.size / 2;
const point = (r: number, a: number) => `${(C + r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(C + r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
/** An arc for text to follow; on the lower half it runs the other way so words stay upright. */
function textArc(r: number, from: number, to: number) {
  const mid = (((from + to) / 2) % 360 + 360) % 360;
  return mid > 0 && mid < 180
    ? `M${point(r + 5, to)} A${r + 5} ${r + 5} 0 0 0 ${point(r + 5, from)}`
    : `M${point(r - 5, from)} A${r - 5} ${r - 5} 0 0 1 ${point(r - 5, to)}`;
}
const FONT = '"Source Sans 3", system-ui, sans-serif';

export type CompassProps = {
  areas: CompassArea[];
  /** The six dial shortcuts, or null when the dial is turned off. */
  dial: CompassScreen[] | null;
  die: CompassDie;
  /** The dial slot at the pointer. */
  slot?: number;
  onSlot?: (slot: number) => void;
  /** A screen was chosen: tapped, or the die was dragged to it. */
  onOpen: (screen: CompassScreen) => void;
  onDieTap: () => void;
  dieLabel: string;
  hint?: string;
};

/**
 * The compass: an inner ring of areas; the outer ring fans out the screens of the area pointed
 * at and is otherwise the shortcut dial. The die in the middle is tapped, or dragged to an area
 * and then outward to one of its screens.
 */
export function Compass(props: CompassProps) {
  const { areas, dial, die, onOpen } = props;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const svg = useRef<SVGSVGElement>(null);
  const [pointed, setPointed] = useState(-1);
  const [drag, setDrag] = useState<{ x: number; y: number; target: DragTarget } | null>(null);
  // The die turns as it is dragged and tumbles back to the middle when let go, like a real die
  // pushed across a table. `roll` is where it is and how it is turned while that plays.
  const [turn, setTurn] = useState<Quat | null>(null);
  const [roll, setRoll] = useState<{ x: number; y: number; q: Quat } | null>(null);
  const rollFrame = useRef(0);
  const rest = faceUp(dieMesh(die), die === 100 ? 10 : die);
  useEffect(() => () => cancelAnimationFrame(rollFrame.current), []);
  function tumbleHome(from: { x: number; y: number }, q0: Quat) {
    cancelAnimationFrame(rollFrame.current);
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now(),
      duration = still ? 60 : 800;
    const axis: [number, number, number] = [0.62 + Math.random() * 0.5, 0.5 + Math.random() * 0.5, Math.random() - 0.5];
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / duration),
        e = 1 - Math.pow(1 - t, 2.8),
        spring = t === 1 ? 0 : Math.exp(-6 * t) * Math.cos(t * 7.1);
      if (t < 1) {
        setRoll({ x: from.x * spring, y: from.y * spring, q: quatMul(quatAxis(axis, e * Math.PI * 6), slerp(q0, rest, e)) });
        rollFrame.current = requestAnimationFrame(frame);
      } else setRoll(null);
    };
    rollFrame.current = requestAnimationFrame(frame);
  }
  const dragState = useRef<{ id: number; sx: number; sy: number; moved: boolean; held: number | undefined } | null>(null);
  const [turning, setTurning] = useState<number | null>(null);
  const turnState = useRef<{ id: number; from: number; base: number; moved: boolean } | null>(null);
  const slot = props.slot ?? 0;
  const count = areas.length;
  const step = 360 / count;
  // Touch: the die and the dial are dragged, so a finger that starts on them must not scroll the
  // page (the browser would take the gesture and cancel the drag). React's touch listeners are
  // passive, and touch-action is not honoured on every SVG element, so this is a native listener.
  const dieRef = useRef<SVGGElement>(null);
  const dialRef = useRef<SVGCircleElement>(null);
  useEffect(() => {
    const still = (e: TouchEvent) => e.preventDefault();
    const nodes = [dieRef.current, dialRef.current].filter((n): n is SVGGElement | SVGCircleElement => !!n);
    nodes.forEach((n) => n.addEventListener("touchstart", still as EventListener, { passive: false }));
    return () => nodes.forEach((n) => n.removeEventListener("touchstart", still as EventListener));
  });
  // A pointed-at area that no longer exists (the seat changed) is forgotten.
  useEffect(() => {
    if (pointed >= count) setPointed(-1);
  }, [pointed, count]);

  const local = (e: { clientX: number; clientY: number }) => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return { x: 0, y: 0 };
    const p = el.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const at = p.matrixTransform(m.inverse());
    return { x: at.x - C, y: at.y - C };
  };

  const shown = drag?.target ? drag.target.area : pointed;
  const fanArea = shown >= 0 && shown < count && areas[shown].screens.length > 1 ? shown : -1;
  const fanScreens = fanArea >= 0 ? areas[fanArea].screens : [];

  function tapArea(i: number) {
    const area = areas[i];
    if (area.screens.length === 1) return onOpen(area.screens[0]);
    setPointed(pointed === i ? -1 : i);
  }
  function areaKey(e: KeyboardEvent<SVGGElement>, i: number) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      tapArea(i);
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : count - 1)) % count;
      svg.current?.querySelector<SVGGElement>(`[data-area="${next}"]`)?.focus();
    } else if (e.key === "Escape" && pointed >= 0) setPointed(-1);
  }

  // The die: a tap, or a drag to an area and outward to a screen.
  function dieDown(e: ReactPointerEvent<SVGGElement>) {
    if (dragState.current) return;
    const at = local(e);
    cancelAnimationFrame(rollFrame.current);
    setRoll(null);
    dragState.current = { id: e.pointerId, sx: at.x, sy: at.y, moved: false, held: undefined };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ x: 0, y: 0, target: undefined });
  }
  function dieMove(e: ReactPointerEvent<SVGGElement>) {
    const d = dragState.current;
    if (!d || d.id !== e.pointerId) return;
    const at = local(e);
    const dx = at.x - d.sx,
      dy = at.y - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    const target = dragTarget(dx, dy, areas, d.held);
    const before = drag?.target;
    if (target && (target.area !== before?.area || target.screen !== before?.screen)) hapticTick();
    d.held = target?.area;
    setDrag({ ...diePosition(dx, dy), target });
    setTurn(quatMul(quatMul(quatAxis([1, 0, 0], dy * 0.012), quatAxis([0, 1, 0], dx * 0.012)), rest));
  }
  function dieUp(e: ReactPointerEvent<SVGGElement>, cancelled = false) {
    const d = dragState.current;
    if (!d || d.id !== e.pointerId) return;
    dragState.current = null;
    const target = drag?.target;
    const left = drag ? { x: drag.x, y: drag.y } : { x: 0, y: 0 };
    const turned = turn ?? rest;
    setDrag(null);
    setTurn(null);
    // Wherever it was let go, the die rolls back to the middle.
    if (d.moved) tumbleHome(left, turned);
    if (cancelled) return;
    if (!d.moved) return props.onDieTap();
    if (!target) return;
    const area = areas[target.area];
    if (target.screen >= 0) onOpen(area.screens[target.screen]);
    else if (area.screens.length === 1) onOpen(area.screens[0]);
    else setPointed(target.area);
  }
  function dieKey(e: KeyboardEvent<SVGGElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      props.onDieTap();
    }
  }

  // The dial: turn it, or tap a name.
  const rotation = turning ?? dialRotation(slot);
  const pickSlot = (k: number) => {
    props.onSlot?.(k);
    if (dial) onOpen(dial[k]);
  };
  function dialDown(e: ReactPointerEvent<SVGCircleElement>) {
    if (turnState.current) return;
    const at = local(e);
    turnState.current = { id: e.pointerId, from: (Math.atan2(at.y, at.x) * 180) / Math.PI, base: dialRotation(slot), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function dialMove(e: ReactPointerEvent<SVGCircleElement>) {
    const t = turnState.current;
    if (!t || t.id !== e.pointerId) return;
    const at = local(e);
    let delta = (Math.atan2(at.y, at.x) * 180) / Math.PI - t.from;
    delta = ((((delta + 180) % 360) + 360) % 360) - 180;
    if (!t.moved && Math.abs(delta) < 4) return;
    t.moved = true;
    const next = t.base + delta;
    if (turning !== null && dialSlot(next) !== dialSlot(turning)) hapticTick();
    setTurning(next);
  }
  function dialUp(e: ReactPointerEvent<SVGCircleElement>, cancelled = false) {
    const t = turnState.current;
    if (!t || t.id !== e.pointerId) return;
    turnState.current = null;
    const end = turning;
    setTurning(null);
    if (cancelled || !dial) return;
    if (t.moved && end !== null) {
      // Turning only changes which shortcut is at the pointer; a tap is what opens one.
      props.onSlot?.(dialSlot(end));
      return;
    }
    const at = local(e);
    pickSlot(dialSlotAt((Math.atan2(at.y, at.x) * 180) / Math.PI, dialRotation(slot)));
  }
  function dialKey(e: KeyboardEvent<SVGCircleElement>) {
    if (!dial) return;
    const move = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (move) {
      e.preventDefault();
      props.onSlot?.((slot + move + DIAL_SLOTS) % DIAL_SLOTS);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(dial[slot]);
    }
  }

  const dieAt = drag ?? roll ?? { x: 0, y: 0 };
  const calloutText = drag?.target
    ? drag.target.screen >= 0
      ? areas[drag.target.area].screens[drag.target.screen].title
      : areas[drag.target.area].title
    : "";
  const calloutWidth = Math.max(70, calloutText.length * 8.6 + 26);
  const calloutX = Math.max(calloutWidth / 2 + 4, Math.min(COMPASS.size - 4 - calloutWidth / 2, C + dieAt.x));
  const calloutY = C + dieAt.y - 92 < 20 ? C + dieAt.y + 92 : C + dieAt.y - 92;
  const dialShown = dial && fanArea < 0;

  return (
    <div className="compass-wrap">
      <svg ref={svg} className="compass" viewBox={`0 0 ${COMPASS.size} ${COMPASS.size}`} role="group" aria-label="Compass: every screen, by area">
        <circle className="compass-ink compass-ring" cx={C} cy={C} r={COMPASS.rim} strokeWidth={2.2} />
        <circle className="compass-ink" cx={C} cy={C} r={COMPASS.rim - 5.5} fill="none" strokeWidth={0.8} />
        {dial && (
          <>
            <g className="compass-dial" style={{ transform: `rotate(${rotation}deg)`, transition: turning === null ? undefined : "none", opacity: dialShown ? 1 : 0 }} aria-hidden="true">
              {dial.map((screen, k) => {
                const centre = -90 + (k * 360) / DIAL_SLOTS;
                return (
                  <g key={k}>
                    <path id={`${uid}d${k}`} fill="none" d={`M${point(159, centre - 28)} A159 159 0 0 1 ${point(159, centre + 28)}`} />
                    <text fontSize={13.5} letterSpacing={2.2} fontWeight={600} fontFamily={FONT}>
                      <textPath href={`#${uid}d${k}`} startOffset="50%" textAnchor="middle">
                        {screen.short.toUpperCase()}
                      </textPath>
                    </text>
                    <path className="compass-tick" d={`M${point(141, centre + 30)} L${point(184, centre + 30)}`} />
                  </g>
                );
              })}
            </g>
            {dialShown && (
              <>
                <circle
                  className="compass-dialhit"
                  ref={dialRef}
                  cx={C}
                  cy={C}
                  r={163}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={48}
                  pointerEvents="stroke"
                  tabIndex={0}
                  role="slider"
                  aria-label="Shortcut dial. Turn to choose a shortcut; press Enter to open it"
                  aria-valuemin={1}
                  aria-valuemax={DIAL_SLOTS}
                  aria-valuenow={slot + 1}
                  aria-valuetext={dial[slot].title}
                  onPointerDown={dialDown}
                  onPointerMove={dialMove}
                  onPointerUp={(e) => dialUp(e)}
                  onPointerCancel={(e) => dialUp(e, true)}
                  onKeyDown={dialKey}
                />
                <path className="compass-pointer" d={`M${C - 9} 1H${C + 9}L${C} 16Z`} pointerEvents="none" />
              </>
            )}
          </>
        )}
        <g>
          {areas.map((area, i) => {
            const a = areaAngle(i, count);
            const hover = drag?.target?.area === i;
            const active = !drag && pointed === i;
            const lr = (COMPASS.well + COMPASS.inner) / 2 + 1;
            const lx = C + lr * Math.cos((a * Math.PI) / 180),
              ly = C + lr * Math.sin((a * Math.PI) / 180);
            return (
              <g
                key={area.id}
                className={`compass-area${i % 2 ? " is-alt" : ""}${hover ? " is-hover" : ""}${active ? " is-active" : ""}`}
                data-area={i}
                data-area-id={area.id}
                role="button"
                tabIndex={0}
                aria-label={area.screens.length === 1 ? area.title : `${area.title}: ${area.screens.length} screens`}
                aria-expanded={area.screens.length > 1 ? active : undefined}
                onClick={() => tapArea(i)}
                onKeyDown={(e) => areaKey(e, i)}
              >
                <path className="compass-wedge" d={sectorPath(a - step / 2, a + step / 2, COMPASS.well, COMPASS.inner)} />
                <g transform={`translate(${lx.toFixed(2)} ${(ly - 8).toFixed(2)}) scale(.66)`} pointerEvents="none">
                  <path className="compass-glyph" d={GLYPHS[area.id] ?? FALLBACK_GLYPH} />
                </g>
                <text x={lx.toFixed(2)} y={(ly + 15).toFixed(2)} textAnchor="middle" fontSize={count > 7 ? 11.5 : 13.5} fontWeight={600} fontFamily={FONT} pointerEvents="none">
                  {area.title}
                </text>
              </g>
            );
          })}
        </g>
        <g>
          {fanScreens.map((screen, k) => {
            const centre = fanAngle(fanArea, count, k, fanScreens.length);
            const from = centre - FAN_STEP / 2,
              to = centre + FAN_STEP / 2;
            const hover = drag?.target?.area === fanArea && drag.target.screen === k;
            const r = (COMPASS.outerFrom + COMPASS.outerTo) / 2;
            return (
              <g
                key={screen.id}
                className={`compass-screen${hover ? " is-hover" : ""}`}
                data-screen={screen.id}
                role="button"
                tabIndex={0}
                aria-label={`Open ${screen.title}`}
                onClick={() => onOpen(screen)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(screen);
                  } else if (e.key === "Escape") {
                    setPointed(-1);
                    svg.current?.querySelector<SVGGElement>(`[data-area="${fanArea}"]`)?.focus();
                  }
                }}
              >
                <path className="compass-wedge" d={sectorPath(from, to, COMPASS.outerFrom, COMPASS.outerTo)} />
                <path id={`${uid}s${k}`} fill="none" d={textArc(r, from + 1.5, to - 1.5)} />
                <text fontSize={screen.short.length > 10 ? 11.5 : 13.5} fontWeight={600} fontFamily={FONT} pointerEvents="none">
                  <textPath href={`#${uid}s${k}`} startOffset="50%" textAnchor="middle">
                    {screen.short}
                  </textPath>
                </text>
              </g>
            );
          })}
        </g>
        <circle className="compass-ink compass-ring" cx={C} cy={C} r={COMPASS.well - 3} strokeWidth={2} pointerEvents="none" />
        <circle className="compass-ink compass-well" cx={C} cy={C} r={COMPASS.well - 9} strokeWidth={0.8} pointerEvents="none" />
        {drag && (drag.x || drag.y) ? <line className="compass-trail" x1={C} y1={C} x2={C + drag.x} y2={C + drag.y} pointerEvents="none" /> : null}
        <g
          className="compass-die"
          ref={dieRef}
          transform={`translate(${C + dieAt.x} ${C + dieAt.y})`}
          tabIndex={0}
          role="button"
          aria-label={props.dieLabel}
          onPointerDown={dieDown}
          onPointerMove={dieMove}
          onPointerUp={(e) => dieUp(e)}
          onPointerCancel={(e) => dieUp(e, true)}
          onKeyDown={dieKey}
        >
          <ellipse cy={36} rx={40} ry={9} fill="black" opacity={0.28} />
          <DieFaces die={die} q={drag ? (turn ?? undefined) : roll?.q} />
          <circle r={61} fill="transparent" />
        </g>
        {calloutText && (
          <g className="compass-callout" transform={`translate(${calloutX} ${calloutY})`} pointerEvents="none">
            <rect x={-calloutWidth / 2} y={-17} width={calloutWidth} height={34} rx={9} />
            <text y={6} textAnchor="middle" fontSize={17} fontWeight={600} fontFamily={FONT}>
              {calloutText}
            </text>
          </g>
        )}
        {!drag && (
          <text className="compass-dietype" x={C} y={C + 64} fontSize={12} fontFamily={FONT} fontWeight={600} letterSpacing={2} textAnchor="middle" pointerEvents="none">
            D{die}
          </text>
        )}
      </svg>
      {props.hint && <p className="compass-hint">{props.hint}</p>}
    </div>
  );
}
