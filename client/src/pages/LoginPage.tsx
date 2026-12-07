/** The landing page: sign in, or on first run create the admin account. */
import { IconAlertCircle, IconCamera, IconChartPie, IconEye, IconEyeOff, IconLock, IconSparkles } from "@tabler/icons-react";
import { type FormEvent, useState } from "react";
import { MIN_PASSWORD_LENGTH, type User } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { WordmarkText } from "../components/Wordmark.tsx";

export default function LoginPage({ setup, demo, onSignedIn }: { setup: boolean; demo: boolean; onSignedIn: (user: User) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"form" | "demo" | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (setup && password !== confirm) return setError("The two passwords don't match.");
    setBusy("form");
    setError(null);
    try {
      const credentials = { username: username.trim(), password };
      onSignedIn(await (setup ? api.setup(credentials) : api.login(credentials)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't sign in. Try again.");
      setBusy(null);
    }
  }

  async function tryDemo() {
    setBusy("demo");
    setError(null);
    try {
      onSignedIn(await api.demo());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open the demo. Try again.");
      setBusy(null);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-brand">
        <div className="wordmark large"><WordmarkText /></div>
        <div className="auth-pitch">
          <p className="auth-tagline">Snap a receipt.<br />See where the money goes.</p>
          <ul className="auth-points">
            <li><span className="auth-point-icon"><IconCamera size={18} aria-hidden="true" /></span>Take a photo or paste one in, and it's read for you</li>
            <li><span className="auth-point-icon"><IconChartPie size={18} aria-hidden="true" /></span>Spending by month, category and store</li>
            <li><span className="auth-point-icon"><IconLock size={18} aria-hidden="true" /></span>Private: your receipts stay on your own server</li>
          </ul>
        </div>
        <div className="auth-receipt" aria-hidden="true">
          <span className="auth-receipt-line w60" />
          <span className="auth-receipt-line w40" />
          <span className="auth-receipt-row"><span className="auth-receipt-line w50" /><span className="auth-receipt-line w15" /></span>
          <span className="auth-receipt-row"><span className="auth-receipt-line w40" /><span className="auth-receipt-line w15" /></span>
          <span className="auth-receipt-row"><span className="auth-receipt-line w55" /><span className="auth-receipt-line w15" /></span>
          <span className="auth-receipt-total"><span>Total</span><span>$27.36</span></span>
        </div>
      </aside>

      <main className="auth-main">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="wordmark auth-card-mark"><WordmarkText /></div>
          <h1>{setup ? "Create Your Admin Account" : "Welcome Back"}</h1>
          <p className="muted">
            {setup
              ? "This first account is the admin. It can add other people, and it keeps the receipts already in the app."
              : "Sign in to see your receipts."}
          </p>

          <label className="field">
            <span className="field-label">Username</span>
            <span className="input-wrap">
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
                autoCapitalize="none" spellCheck={false} autoFocus required />
            </span>
          </label>

          <label className="field">
            <span className="field-label">
              Password
              {setup && <span className="faint">At least {MIN_PASSWORD_LENGTH} characters</span>}
            </span>
            <span className="input-wrap">
              <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={setup ? "new-password" : "current-password"} required />
              <button type="button" className="icon-btn plain auth-peek" onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide Password" : "Show Password"} aria-pressed={showPassword}>
                {showPassword ? <IconEyeOff size={17} aria-hidden="true" /> : <IconEye size={17} aria-hidden="true" />}
              </button>
            </span>
          </label>

          {setup && (
            <label className="field">
              <span className="field-label">Confirm Password</span>
              <span className="input-wrap">
                <input type={showPassword ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password" required />
              </span>
            </label>
          )}

          {error && <p className="auth-error" role="alert"><IconAlertCircle size={16} aria-hidden="true" />{error}</p>}

          <button type="submit" className="btn primary large" disabled={busy !== null || !username.trim() || !password}>
            {busy === "form" ? <span className="spinner" aria-hidden="true" /> : null}
            {setup ? "Create Account" : "Sign In"}
          </button>
          {demo && (
            <>
              <div className="auth-or" aria-hidden="true"><span>or</span></div>
              <button type="button" className="btn large auth-demo" onClick={() => void tryDemo()} disabled={busy !== null}>
                {busy === "demo" ? <span className="spinner" aria-hidden="true" /> : <IconSparkles size={17} aria-hidden="true" />}
                Try the Demo
              </button>
              <p className="faint auth-foot">Look around with six months of receipts, mostly made up. Nothing can be changed.</p>
            </>
          )}
          {!setup && !demo && <p className="faint auth-foot">No account yet? Ask the admin to add you.</p>}
        </form>
      </main>
    </div>
  );
}
