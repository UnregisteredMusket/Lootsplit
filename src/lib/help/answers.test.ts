import { test } from "node:test";
import assert from "node:assert/strict";
import { HELP_GUIDE_GROUPS } from "./guides.ts";
import { DM_HELP_ANSWERS, PLAYER_HELP_ANSWERS } from "./answers.ts";
import { topicMatches } from "./content.ts";

// Copy concept (2026-12-28): every Help topic opens with a short answer; its full instructions
// stay below. A new topic needs an answer, and an answer whose topic is gone is a mistake.
test("every topic in each guide has a first answer, and every answer has its topic", () => {
  for (const [guide, answers] of [
    ["dm", DM_HELP_ANSWERS],
    ["player", PLAYER_HELP_ANSWERS],
  ] as const) {
    const ids = HELP_GUIDE_GROUPS[guide].flatMap((g) => g.topics.map((t) => t.id));
    assert.deepEqual(ids.filter((id) => !answers[id]), [], `${guide} topics without an answer`);
    assert.deepEqual(Object.keys(answers).filter((id) => !ids.includes(id)), [], `${guide} orphaned answers`);
    for (const [id, a] of Object.entries(answers)) {
      assert.ok(a.title && a.lead && a.steps.length >= 1, `${guide} ${id} is complete`);
      assert.doesNotMatch(JSON.stringify(a), /@(?!lootsplitter\.com)[a-z0-9-]+\.[a-z]/i, `${guide} ${id} has no private email`);
    }
  }
});

test("Help search matches every word, in the topic or its answer", () => {
  const topic = HELP_GUIDE_GROUPS.dm.flatMap((g) => g.topics).find((t) => t.id === "downtime")!;
  assert.ok(topicMatches(topic, "downtime"));
  assert.ok(!topicMatches(topic, "downtime zzzz"));
  const answer = DM_HELP_ANSWERS.downtime!;
  const word = answer.lead.split(/\s+/).find((w) => w.length > 6 && !topicMatches(topic, w))?.replace(/[^\w]/g, "");
  if (word) assert.ok(topicMatches(topic, word, answer), "answer text is searchable");
});
