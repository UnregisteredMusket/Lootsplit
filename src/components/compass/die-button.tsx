import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { Compass as CompassIcon } from "lucide-react";
import { useRouterState } from "@tanstack/react-router";
import { compassAreas, pinToDial, screenAt } from "@/lib/quire/compass";
import { dieMesh, faceUp, quatAxis, quatMul, slerp, type Quat } from "@/lib/quire/die-mesh";
import { usePrefs } from "@/lib/quire/prefs";
import { useSeat } from "@/lib/quire/seat";
import { hapticTick } from "@/lib/mobile/haptics";
import { Compass } from "./compass";
import { DieIcon } from "./die-face";
import { useGo, useOpenScreen } from "./use-go";
import { useDial } from "./use-dial";

const HOLD_MS = 320;
// Whether the overlay is open lives outside the component: each screen has its own shell, so a
// press made while one screen is replacing another would otherwise be lost with the old shell.
let overlayOpen = false;
const overlayListeners = new Set<() => void>();
function setOverlayOpen(value: boolean) {
  overlayOpen = value;
  // The page behind does not scroll while the compass is over it. A class, not a saved style:
  // two shells can be mounted for a moment while one screen replaces another.
  document.documentElement.classList.toggle("compass-open", value);
  overlayListeners.forEach((listener) => listener());
}
const subscribeOverlay = (listener: () => void) => {
  overlayListeners.add(listener);
  return () => void overlayListeners.delete(listener);
};
const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The die button on every page but Home (compass design). A tap goes Home. Press and hold to
 * pick the die up: carry it anywhere, let go, and it rolls to the middle of the screen where the
 * compass opens round it. The small Compass button opens the same compass with a tap.
 */
export function DieButton() {
  const { prefs } = usePrefs();
  const seat = useSeat();
  const dm = seat.role === "dm";
  const go = useGo();
  const openScreen = useOpenScreen();
  const dial = useDial(dm);
  const open = useSyncExternalStore(subscribeOverlay, () => overlayOpen, () => false);
  const setOpen = setOverlayOpen;
  const [fly, setFly] = useState<{ x: number; y: number; q: Quat } | null>(null);
  const hold = useRef<{ id: number; timer: ReturnType<typeof setTimeout> | undefined; carried: boolean; x: number; y: number } | null>(null);
  const frame = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const die = prefs.compassDie;
  const href = useRouterState({ select: (state) => state.location.href });
  const here = screenAt(href, dm);
  const pinned = !!here && dial.ids.includes(here.id);
  const rest = faceUp(dieMesh(die), die === 100 ? 10 : die);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOverlayOpen(false);
        opener.current?.focus();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);

  function close() {
    setOpen(false);
    opener.current?.focus();
  }
  function show(from: HTMLElement | null) {
    opener.current = from;
    setOpen(true);
  }
  /** The die rolls from where it was let go to the middle of the screen, then the compass opens there. */
  function land(x: number, y: number, from: HTMLElement) {
    const tx = window.innerWidth / 2,
      ty = window.innerHeight / 2;
    const start = performance.now(),
      duration = reducedMotion() ? 1 : 680;
    const axis: [number, number, number] = [0.6, 0.9, 0.2];
    const q0 = quatMul(quatAxis(axis, 2.2), rest);
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration),
        e = 1 - Math.pow(1 - t, 2.8);
      setFly({ x: x + (tx - x) * e, y: y + (ty - y) * e, q: quatMul(quatAxis(axis, (1 - e) * Math.PI * 4), slerp(q0, rest, e)) });
      if (t < 1) frame.current = requestAnimationFrame(step);
      else {
        setFly(null);
        show(from);
      }
    };
    frame.current = requestAnimationFrame(step);
  }
  function down(e: ReactPointerEvent<HTMLButtonElement>) {
    if (hold.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const button = e.currentTarget;
    const state = { id: e.pointerId, timer: undefined as ReturnType<typeof setTimeout> | undefined, carried: false, x: e.clientX, y: e.clientY };
    hold.current = state;
    button.setPointerCapture(e.pointerId);
    state.timer = setTimeout(() => {
      state.carried = true;
      hapticTick();
      setFly({ x: state.x, y: state.y, q: rest });
    }, HOLD_MS);
  }
  function move(e: ReactPointerEvent<HTMLButtonElement>) {
    const state = hold.current;
    if (!state || state.id !== e.pointerId) return;
    state.x = e.clientX;
    state.y = e.clientY;
    if (state.carried) setFly({ x: e.clientX, y: e.clientY, q: quatMul(quatAxis([0.5, 0.8, 0.3], (e.clientX + e.clientY) / 60), rest) });
  }
  function up(e: ReactPointerEvent<HTMLButtonElement>, cancelled = false) {
    const state = hold.current;
    if (!state || state.id !== e.pointerId) return;
    hold.current = null;
    clearTimeout(state.timer);
    if (cancelled) return setFly(null);
    if (state.carried) land(state.x, state.y, e.currentTarget);
    else go("/?view=home");
  }

  return (
    <>
      <div className="die-button-wrap" data-side={prefs.compassSide} data-open={open || undefined}>
        <button
          type="button"
          className="die-button"
          aria-label={`Home (d${die}). Press and hold to pick up the die and open the compass`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(e) => up(e)}
          onPointerCancel={(e) => up(e, true)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              go("/?view=home");
            }
          }}
          style={{ visibility: fly ? "hidden" : undefined }}
        >
          <DieIcon die={die} />
        </button>
        <button type="button" className="die-button-compass" aria-haspopup="dialog" aria-expanded={open} onClick={(e) => show(e.currentTarget)}>
          <CompassIcon aria-hidden="true" className="size-4" /> Compass
        </button>
      </div>
      {fly && (
        <div className="die-fly" style={{ left: fly.x, top: fly.y }} aria-hidden="true">
          <DieIcon die={die} q={fly.q} px={96} />
        </div>
      )}
      {open && (
        <div
          className="compass-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Compass"
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div className="compass-overlay-slot">
            <Compass
              areas={compassAreas(dm)}
              dial={prefs.compassDial ? dial.screens : null}
              die={die}
              slot={dial.slot}
              onSlot={dial.setSlot}
              onOpen={(screen) => {
                setOpen(false);
                openScreen(screen);
              }}
              onDieTap={() => {
                setOpen(false);
                go("/?view=home");
              }}
              dieLabel="Die. Press to go Home; drag it to an area, then outward to a screen"
              hint="Pick where to go, or tap outside to close"
            />
            {here && prefs.compassDial && (
              <button type="button" className="compass-overlay-pin" disabled={pinned} onClick={() => dial.save(pinToDial(dial.ids, here.id, dm))}>
                {pinned ? `★ On your dial: ${here.title}` : `☆ Pin to dial: ${here.title}`}
              </button>
            )}
            <button type="button" className="compass-overlay-close" aria-label="Close" onClick={close} autoFocus>
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
