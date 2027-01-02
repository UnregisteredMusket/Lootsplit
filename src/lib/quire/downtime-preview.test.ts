import assert from "node:assert/strict";
import test from "node:test";
import { downtimePreviewStale } from "./downtime-preview.ts";

// Desktop review T02: preview seven days, change the box to two, and both approve buttons still
// applied the seven-day preview.
test("an edited downtime form makes its preview out of date until it is recalculated", () => {
  const seven = { name: "Between sessions", days: 7, season: true };
  assert.equal(downtimePreviewStale(undefined, { ...seven, days: 2 }, seven), "", "no preview, nothing to be out of date");
  assert.equal(downtimePreviewStale(seven, { ...seven }, seven), "", "the form still matches its preview");
  assert.equal(downtimePreviewStale(seven, { ...seven, name: "  Between sessions " }, seven), "", "spaces round the description are not a change");
  assert.match(downtimePreviewStale(seven, { ...seven, days: 2 }, seven), /^This preview is for 7 days; the form now says 2 days\. Recalculate downtime before approving\.$/);
  assert.match(downtimePreviewStale({ ...seven, days: 1 }, { ...seven, days: 2 }, { ...seven, days: 1 }), /for 1 day; the form now says 2 days/);
  assert.match(downtimePreviewStale(seven, { ...seven, days: Number.NaN }, seven), /the form now says something else/);
  assert.match(downtimePreviewStale(seven, { ...seven, season: false }, seven), /different market season choice/);
  assert.match(downtimePreviewStale(seven, { ...seven, name: "A week in Gullhaven" }, seven), /description changed/);
  // Put back, or recalculated: the preview is the form again.
  assert.equal(downtimePreviewStale(seven, { ...seven, days: 7 }, seven), "");
  const two = { ...seven, days: 2 };
  assert.equal(downtimePreviewStale(two, two, two), "");
});

// A preview made elsewhere (a journey reviewed on the map, five days) while this form sits
// untouched at seven is approved from here as before: the form was not edited.
test("a preview this form did not make is not held back by the form's untouched values", () => {
  const untouched = { name: "Between sessions", days: 7, season: false };
  const journey = { name: "Journey to Gullhaven", days: 5, season: false };
  assert.equal(downtimePreviewStale(journey, untouched, untouched), "");
  // Edited afterwards to something else, it waits; edited to what the preview says, it does not.
  assert.match(downtimePreviewStale(journey, { ...untouched, days: 9 }, untouched), /for 5 days; the form now says 9 days/);
  assert.equal(downtimePreviewStale(journey, journey, untouched), "");
});
