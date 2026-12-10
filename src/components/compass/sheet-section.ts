/**
 * The compass asks the character sheet on Home to show one of its sections. The request waits
 * here until a sheet is on screen (the compass may be opened from another page), then the sheet
 * takes it once.
 */
export type SheetSection = "actions" | "spells" | "skills" | "features" | "dice";
const EVENT = "lootsplit:sheet-section";
export type SheetAsk = { section: SheetSection; /** Asked from another screen: Home is still arriving. */ arriving: boolean };
let pending: SheetAsk | null = null;

export function requestSheetSection(section: SheetSection, arriving = false) {
  pending = { section, arriving };
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
/** The sheet calls this when it is ready; the request is handed over once. */
export function takeSheetSection(): SheetAsk | null {
  const ask = pending;
  pending = null;
  return ask;
}
export function onSheetSection(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
