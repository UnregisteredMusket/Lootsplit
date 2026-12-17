import { useState, type FormEvent } from "react";
import { accountRequest } from "@/lib/account/client";

/**
 * Changes the email address this account signs in with. The address is a sign-in name only
 * (nothing is sent to it), so the server asks for the current password and no email confirmation.
 */
export function SignInEmail({ email, onSaved }: { email: string; onSaved: () => Promise<void> }) {
  const [next, setNext] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await accountRequest<{ email: string }>("email", { email: next, password });
      setNext("");
      setPassword("");
      await onSaved();
      setNotice(`Sign-in email changed. Sign in with ${saved.email} from now on.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the sign-in email.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="account-sign-in-email" className="portal-card">
      <h2>Sign-in email</h2>
      <p>
        Signed in as {email}. Lootsplitter never sends anything to this address; it is only the name
        you sign in with, so you can change it to any address no other account uses.
      </p>
      <p className="portal-subtle">
        Your password, recovery key, campaigns and backups stay the same, and devices that are
        signed in stay signed in.
      </p>
      {error && (
        <p role="alert" className="portal-message error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="portal-message">
          {notice}
        </p>
      )}
      <form className="portal-form profile-form" onSubmit={save}>
        <label>
          New sign-in email
          <input
            required
            type="email"
            maxLength={254}
            autoComplete="email"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        <label>
          Current password
          <input
            required
            type="password"
            maxLength={128}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="portal-button" disabled={busy}>
          Change sign-in email
        </button>
      </form>
    </section>
  );
}
