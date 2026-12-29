import { useEffect, useRef, useState } from "react";
import { ALIGNMENTS, DETAILS, detailsOf, withDetail, type DetailKey } from "@/lib/character-builder/details";

/**
 * The personal details on the builder's Review step (owner, 2026-12-29: "The builder doesn't
 * allow the user to fill out alignment, ideals, bonds, player name, flaws, or personality
 * traits"). They are kept as labelled lines in the character's Personality & background text
 * (`story`), which fills the matching boxes on the PDF and printed sheets.
 */
export function BuilderDetails({
  story,
  onChange,
}: {
  story: string;
  onChange: (story: string) => void;
}) {
  // What is in the boxes as typed: the text is tidied when it is written into the story (a
  // space at the end of a line goes), so the boxes can't be read back from it at every key.
  const [typed, setTyped] = useState(() => detailsOf(story));
  const sent = useRef(story);
  useEffect(() => {
    // The story changed somewhere else (another character, a new story seed): show that one.
    if (story !== sent.current) {
      sent.current = story;
      setTyped(detailsOf(story));
    }
  }, [story]);
  const change = (key: DetailKey, value: string) => {
    setTyped((t) => ({ ...t, [key]: value }));
    sent.current = withDetail(sent.current, key, value);
    onChange(sent.current);
  };
  return (
    <fieldset className="cb-choice cb-details">
      <legend>Personality &amp; background</legend>
      <div className="cb-row">
        {DETAILS.filter((d) => d.key === "player" || d.key === "alignment").map((d) =>
          d.key === "alignment" ? (
            <label key={d.key} data-field={`detail:${d.key}`}>
              {d.label}
              <select
                aria-label={d.label}
                value={typed.alignment}
                onChange={(e) => change("alignment", e.target.value)}
              >
                <option value="">Choose</option>
                {/* An alignment the sheet already holds in other words stays choosable. */}
                {typed.alignment && !ALIGNMENTS.some((a) => a === typed.alignment) && (
                  <option value={typed.alignment}>{typed.alignment}</option>
                )}
                {ALIGNMENTS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label key={d.key} data-field={`detail:${d.key}`}>
              {d.label}
              <input
                aria-label={d.label}
                value={typed[d.key]}
                maxLength={d.max}
                autoComplete="off"
                onChange={(e) => change(d.key, e.target.value)}
              />
            </label>
          ),
        )}
      </div>
      <div className="cb-row cb-details-text">
        {DETAILS.filter((d) => d.key !== "player" && d.key !== "alignment").map((d) => (
          <label key={d.key} data-field={`detail:${d.key}`}>
            {d.label}
            <textarea
              aria-label={d.label}
              rows={2}
              value={typed[d.key]}
              maxLength={d.max}
              onChange={(e) => change(d.key, e.target.value)}
            />
          </label>
        ))}
      </div>
      <p className="cb-note">
        Optional. These fill the matching boxes on the PDF sheet and go in the sheet’s Personality
        &amp; background box, where you can keep changing them.
      </p>
    </fieldset>
  );
}
