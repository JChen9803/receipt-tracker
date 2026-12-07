/** Who is signed in. Until someone is, the app shows the sign-in page (or first-run setup) instead of itself. */
import { createContext, Fragment, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import type { AuthState, User } from "../../shared/types.ts";
import { api, whenSignedOut } from "./api.ts";
import { useFlash } from "./flash.tsx";
import LoginPage from "./pages/LoginPage.tsx";

interface Auth {
  user: User;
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
  const { clear } = useFlash();

  /** Forgets what this tab kept for the last user: the Ask conversation and any messages on screen. */
  const forgetTab = useCallback(() => {
    sessionStorage.clear();
    clear();
  }, [clear]);

  useEffect(() => {
    api.session().then(setState).catch(() => setState({ user: null, needsSetup: false }));
    whenSignedOut(() => {
      forgetTab();
      setState((s) => (s?.user ? { user: null, needsSetup: false } : s));
    });
  }, [forgetTab]);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    forgetTab();
    setState({ user: null, needsSetup: false });
  }, [forgetTab]);

  if (!state) return <div className="auth-loading" aria-busy="true" />;
  if (!state.user) {
    return <LoginPage setup={state.needsSetup} onSignedIn={(user) => setState({ user, needsSetup: false })} />;
  }
  // Keyed by user, so nothing from one person's session (loaded pages, counts) carries over to the next.
  return (
    <Ctx.Provider value={{ user: state.user, signOut }}>
      <Fragment key={state.user.id}>{children}</Fragment>
    </Ctx.Provider>
  );
}
