import { dieMesh, drawDie, faceUp, type CompassDie, type Quat } from "@/lib/quire/die-mesh";

// The die is a drawing of a bone die with inked numbers: its own palette in either theme.
const EDGE = "rgb(74 53 32)",
  NUMBER = "rgb(42 20 8)",
  NUMBER_HALO = "rgb(246 236 212)";

function Faces({ sides, q, size, mode, dx = 0 }: { sides: number; q: Quat; size: number; mode?: "tens" | "ones"; dx?: number }) {
  return (
    <g transform={dx ? `translate(${dx} 0)` : undefined}>
      {drawDie(dieMesh(sides), q, size, mode ?? "normal").map((f, i) => (
        <g key={i}>
          <polygon points={f.points} fill={f.fill} stroke={EDGE} strokeWidth={1.25} strokeLinejoin="round" />
          <polygon points={f.inset} fill="none" stroke={EDGE} strokeOpacity={0.28} strokeWidth={0.65} />
          <text
            transform={f.matrix}
            y={f.fontSize * 0.31}
            fontSize={f.fontSize}
            fontFamily="Georgia,serif"
            textAnchor="middle"
            stroke={NUMBER_HALO}
            strokeWidth={0.5}
            paintOrder="stroke"
            fill={NUMBER}
            opacity={f.opacity}
          >
            {f.label}
          </text>
        </g>
      ))}
    </g>
  );
}

/** The compass die, drawn round 0,0. Without `q` it rests on its highest number. A d100 is two d10s. */
export function DieFaces({ die, q, size = 54 }: { die: CompassDie; q?: Quat; size?: number }) {
  if (die === 100) {
    const rest = q ?? faceUp(dieMesh(10), 10);
    return (
      <>
        <Faces sides={10} q={rest} size={size * 0.56} mode="tens" dx={-size * 0.54} />
        <Faces sides={10} q={rest} size={size * 0.56} mode="ones" dx={size * 0.54} />
      </>
    );
  }
  return <Faces sides={die} q={q ?? faceUp(dieMesh(die), die)} size={size} />;
}

/** The die as a small picture, for buttons. */
export function DieIcon({ die, q, px = 48 }: { die: CompassDie; q?: Quat; px?: number }) {
  return (
    <svg viewBox="-60 -60 120 120" width={px} height={px} aria-hidden="true" focusable="false">
      <DieFaces die={die} q={q} size={52} />
    </svg>
  );
}
