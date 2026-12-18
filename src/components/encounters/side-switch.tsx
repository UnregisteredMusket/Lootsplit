// Allied, neutral or enemy, one tap (owner, 2026-12-18: "easily … before and during combat").
import { SIDE_LABEL, SIDE_MARK, SIDES, type Side } from "@/lib/encounters/tracker";

export function SideSwitch({
  name,
  value,
  onChange,
  disabled,
}: {
  name: string;
  value: Side;
  onChange: (side: Side) => void;
  disabled?: boolean;
}) {
  return (
    <div className="side-switch" role="group" aria-label={`Side of ${name}`}>
      {SIDES.map((side) => (
        <button
          key={side}
          type="button"
          className={`side-${side}`}
          aria-pressed={value === side}
          disabled={disabled}
          onClick={() => value !== side && onChange(side)}
        >
          <span aria-hidden="true" className="side-mark">
            {SIDE_MARK[side]}
          </span>{" "}
          {SIDE_LABEL[side]}
        </button>
      ))}
    </div>
  );
}
