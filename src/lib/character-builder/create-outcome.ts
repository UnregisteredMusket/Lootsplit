/**
 * What the builder does with the answer of the screen that creates the character (desktop review
 * S01). The screen used to handle a refusal, or a "no" to its own "Discard unsaved changes?", and
 * return normally; the builder took any return as success, removed the kept draft and closed.
 * Now only a character that exists ends the draft: `false` (the person backed out) and a thrown
 * refusal or failure both keep the builder open with its choices, and say so.
 */
export const NOT_CREATED = "No character was created. Your choices are kept.";
const KEPT = "Your choices are kept.";

/** A refusal's own words, then that nothing typed was lost. */
export const keptAfter = (reason: string) => {
  const text = reason.trim();
  if (!text) return `That couldn't be saved. ${KEPT}`;
  if (/choices are kept/i.test(text)) return text;
  return `${text}${/[.!?]$/.test(text) ? "" : "."} ${KEPT}`;
};

export type CreateOutcome = { created: true } | { created: false; message: string };

/**
 * Ask for the character to be created. `create` resolves to false when nothing was created and
 * nothing went wrong (a cancelled question), to anything else when the character exists, and
 * throws when it was refused or failed.
 */
export async function createOutcome(create: () => Promise<boolean | void> | boolean | void): Promise<CreateOutcome> {
  try {
    if ((await create()) === false) return { created: false, message: NOT_CREATED };
    return { created: true };
  } catch (e) {
    return { created: false, message: keptAfter(e instanceof Error ? e.message : "") };
  }
}
