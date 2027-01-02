import assert from "node:assert/strict";
import test from "node:test";
import { createOutcome, keptAfter, NOT_CREATED } from "./create-outcome.ts";

// Desktop review S01: refusal, a cancelled discard, a failure with no words and success, each by
// itself. Only success lets the builder give up its draft.
test("only a character that exists ends the builder's draft", async () => {
  assert.deepEqual(await createOutcome(async () => true), { created: true });
  // An older caller that returns nothing on success still counts as created.
  assert.deepEqual(await createOutcome(async () => undefined), { created: true });
  assert.deepEqual(await createOutcome(() => undefined), { created: true });

  // "Discard unsaved changes?" answered no: nothing was created and nothing went wrong.
  assert.deepEqual(await createOutcome(async () => false), { created: false, message: NOT_CREATED });
  assert.equal(NOT_CREATED, "No character was created. Your choices are kept.");

  // A refusal keeps its own words and adds that the choices are kept.
  assert.deepEqual(
    await createOutcome(async () => {
      throw Error("This campaign already has 12 characters.");
    }),
    { created: false, message: "This campaign already has 12 characters. Your choices are kept." },
  );
  // A time-out or a failure with no words.
  assert.deepEqual(
    await createOutcome(async () => {
      throw Error("The request timed out");
    }),
    { created: false, message: "The request timed out. Your choices are kept." },
  );
  assert.deepEqual(
    await createOutcome(() => {
      throw "not an error";
    }),
    { created: false, message: "That couldn't be saved. Your choices are kept." },
  );
});

test("a refusal that already says the choices are kept is not said twice", () => {
  assert.equal(keptAfter("Not saved. Your choices are kept."), "Not saved. Your choices are kept.");
  assert.equal(keptAfter("Refused!"), "Refused! Your choices are kept.");
  assert.equal(keptAfter("  "), "That couldn't be saved. Your choices are kept.");
});
