/** Settings cards: your account (password, sign out) and, for admins, the people who can sign in. */
import { IconLogout, IconUserPlus } from "@tabler/icons-react";
import { type FormEvent, useState } from "react";
import { MIN_PASSWORD_LENGTH, type User, type UserType } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useAuth } from "../auth.tsx";
import { useFlash } from "../flash.tsx";
import { useAsync } from "../useAsync.ts";

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

function TypeBadge({ type }: { type: UserType }) {
  return <span className={`type-badge ${type}`}>{type === "admin" ? "Admin" : "User"}</span>;
}

export function AccountCard() {
  const { user, demoOnly, signOut } = useAuth();
  const { flash } = useFlash();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.changePassword({ current, next });
      setCurrent("");
      setNext("");
      flash("ok", "Password changed. Other browsers signed in as you have been signed out.");
    } catch (err) {
      flash("error", errorText(err, "Couldn't change the password."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Your Account</h2>
        {!demoOnly && <button type="button" className="btn" onClick={() => void signOut()}><IconLogout size={15} aria-hidden="true" />Sign Out</button>}
      </div>
      <dl className="kv">
        <dt>Username</dt><dd>{user.username}</dd>
        <dt>Type</dt><dd>{user.demo ? <span className="type-badge">Demo</span> : <TypeBadge type={user.type} />}</dd>
      </dl>
      {!user.demo && <form onSubmit={changePassword} style={{ marginTop: 18 }}>
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Current Password</span>
            <span className="input-wrap">
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </span>
          </label>
          <label className="field">
            <span className="field-label">New Password</span>
            <span className="input-wrap">
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password"
                placeholder={`${MIN_PASSWORD_LENGTH}+ characters`} />
            </span>
          </label>
        </div>
        <div className="form-row-actions">
          <button type="submit" className="btn" disabled={busy || !current || !next}>Change Password</button>
        </div>
      </form>}
    </section>
  );
}

export function UsersCard() {
  const { flash } = useFlash();
  const [version, setVersion] = useState(0);
  const { data: users } = useAsync(() => api.users(), [version]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [type, setType] = useState<UserType>("user");
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const user: User = await api.addUser({ username: username.trim(), password, type });
      setUsername("");
      setPassword("");
      setType("user");
      setVersion((v) => v + 1);
      flash("ok", `Added ${user.username}. Give them their password so they can sign in.`);
    } catch (err) {
      flash("error", errorText(err, "Couldn't add that user."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head"><h2>People</h2><span className="faint">Admins can add people</span></div>
      <ul className="user-list">
        {(users ?? []).map((u) => (
          <li key={u.id}>
            <span className="user-avatar" aria-hidden="true">{u.username.slice(0, 1)}</span>
            <span style={{ flex: 1, fontWeight: 500 }}>{u.username}</span>
            <TypeBadge type={u.type} />
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Username</span>
            <span className="input-wrap">
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            </span>
          </label>
          <label className="field">
            <span className="field-label">Password</span>
            <span className="input-wrap">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password"
                placeholder={`${MIN_PASSWORD_LENGTH}+ characters`} />
            </span>
          </label>
          <label className="field">
            <span className="field-label">Type</span>
            <span className="input-wrap">
              <select value={type} onChange={(e) => setType(e.target.value as UserType)}>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </span>
          </label>
        </div>
        <div className="form-row-actions">
          <button type="submit" className="btn primary" disabled={busy || !username.trim() || !password}>
            <IconUserPlus size={15} aria-hidden="true" />Add Person
          </button>
          <span className="faint">Each person only sees their own receipts.</span>
        </div>
      </form>
    </section>
  );
}
