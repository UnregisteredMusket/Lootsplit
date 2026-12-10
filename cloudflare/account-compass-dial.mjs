import { normalizeDial } from "../src/lib/quire/compass.ts";

/**
 * The compass dial's six shortcuts for the signed-in account, per role. A dial is six known
 * screen IDs for that role (a player's dial can never name a DM-only screen): anything else is
 * replaced by the default for its slot. Saves carry the revision they were read at.
 */
export async function accountCompassDial(db, userId, method, input) {
  const role = input.role;
  if (!["dm", "player"].includes(role))
    throw Object.assign(Error("Choose a dial role."), { status: 400 });
  const dm = role === "dm";
  if (method === "POST") {
    if (!Number.isSafeInteger(input.revision) || input.revision < 0)
      throw Object.assign(Error("Invalid dial revision."), { status: 400 });
    if (!Array.isArray(input.dial) || input.dial.length > 12)
      throw Object.assign(Error("Send the six dial shortcuts."), { status: 400 });
    const body = JSON.stringify(normalizeDial(input.dial, dm));
    const result =
      input.revision === 0
        ? await db
            .prepare(
              "INSERT INTO account_compass_dial (user_id,role,body,revision) VALUES (?,?,?,1) ON CONFLICT(user_id,role) DO NOTHING",
            )
            .bind(userId, role, body)
            .run()
        : await db
            .prepare(
              "UPDATE account_compass_dial SET body=?,revision=revision+1 WHERE user_id=? AND role=? AND revision=?",
            )
            .bind(body, userId, role, input.revision)
            .run();
    if (!result.meta.changes)
      throw Object.assign(Error("The dial changed on another device. Reload before saving."), {
        status: 409,
      });
  }
  const row = await db
    .prepare("SELECT body,revision FROM account_compass_dial WHERE user_id=? AND role=?")
    .bind(userId, role)
    .first();
  let saved = null;
  try {
    saved = row ? JSON.parse(row.body) : null;
  } catch {
    saved = null;
  }
  return { dial: normalizeDial(saved, dm), revision: row?.revision || 0 };
}
