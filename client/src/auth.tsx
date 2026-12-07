/** Who is signed in. Until someone is, the app shows the sign-in page (or first-run setup) instead of itself.
 * A demo-only copy has no sign-in page: it opens the demo straight away. */
import { createContext, Fragment, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AuthState, User } from "../../shared/types.ts";
import { api, whenSignedOut } from "./api.ts";
import { useFlash } from "./flash.tsx";
import LoginPage from "./pages/LoginPage.tsx";

interface Auth {
  user: User;
  /** A public demo copy: no signing out, no Ask. */
  demoOnly: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const value = useContext(Ctx);
  if (!value) throw new Error("useAuth must be used inside <AuthGate>");
  return value;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState | null>(null);
  const [demoFailed, setDemoFailed] = useState(false);
  const openingDemo = useRef(false);
  const { clear } = useFlash();

  /** Forgets what this tab kept for the last user: the Ask conversation and any messages on screen. */
  const forgetTab = useCallback(() => {
    sessionStorage.clear();
    clear();
  }, [clear]);

  useEffect(() => {
    api.session().then(setState).catch(() => setState({ user: null, needsSetup: false, demoAvailable: false, demoOnly: false }));
    whenSignedOut(() => {
      forgetTab();
      setState((s) => (s?.user ? { ...s, user: null } : s));
    });
  }, [forgetTab]);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    forgetTab();
    setState((s) => ({ user: null, needsSetup: false, demoAvailable: s?.demoAvailable ?? false, demoOnly: s?.demoOnly ?? false }));
  }, [forgetTab]);

  // On a demo-only copy, nobody signs in: open the demo whenever there's no session (first visit, or it expired).
  const needsDemo = !!state?.demoOnly && !state.user;
  useEffect(() => {
    if (!needsDemo || openingDemo.current) return;
    openingDemo.current = true;
    api.demo()
      .then((user) => setState((s) => (s ? { ...s, user } : s)))
      .catch(() => setDemoFailed(true))
      .finally(() => { openingDemo.current = false; });
  }, [needsDemo]);

  if (!state) return <div className="auth-loading" aria-busy="true" />;
  if (needsDemo) {
    return demoFailed
      ? <div className="auth-loading"><p className="muted">The demo couldn't open. Reload the page to try again.</p></div>
      : <div className="auth-loading" aria-busy="true" />;
  }
  if (!state.user) {
    return (
      <LoginPage setup={state.needsSetup} demo={state.demoAvailable && !state.needsSetup}
        onSignedIn={(user) => setState((s) => ({ user, needsSetup: false, demoAvailable: s?.demoAvailable ?? false, demoOnly: false }))} />
    );
  }
  // Keyed by user, so nothing from one person's session (loaded pages, counts) carries over to the next.
  return (
    <Ctx.Provider value={{ user: state.user, demoOnly: state.demoOnly, signOut }}>
      <Fragment key={state.user.id}>{children}</Fragment>
    </Ctx.Provider>
  );
}
