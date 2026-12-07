import { IconChartPie, IconEye, IconHome, IconLayoutDashboard, IconList, IconLogout, IconSettings } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useApp } from "../appState.tsx";
import { useAuth } from "../auth.tsx";
import { FlashMessages } from "../flash.tsx";
import { AskAssistant } from "./AskAssistant.tsx";
import { WordmarkText } from "./Wordmark.tsx";

const NAV = [
  { to: "/", label: "Dashboard", phoneLabel: "Home", icon: IconLayoutDashboard, phoneIcon: IconHome, end: true },
  { to: "/receipts", label: "Receipts", icon: IconList, badge: true },
  { to: "/insights", label: "Insights", icon: IconChartPie },
  { to: "/settings", label: "Settings", icon: IconSettings },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { status, reviewCount } = useApp();
  const { user, demoOnly, signOut } = useAuth();
  const { pathname } = useLocation();
  return (
    <div className="app">
      <aside className="sidebar" aria-label="Main">
        <Link className="wordmark" to="/" aria-label="Receipt Tracker, go to Dashboard">
          <WordmarkText />
        </Link>
        <nav style={{ display: "grid", gap: 2 }}>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={"end" in item} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
              <item.icon size={18} aria-hidden="true" />
              {item.label}
              {"badge" in item && reviewCount > 0 && (
                <span key={reviewCount} className="nav-count pop" aria-label={`${reviewCount} to review`}>{reviewCount}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <Link className="sidebar-status" to="/settings">
          <strong><span className={`dot ${status?.state ?? "unavailable"}`} aria-hidden="true" />{status?.label ?? "Checking…"}</strong>
          {status?.model && (
            <span className="faint">{status.model}{status.processor ? ` · ${status.processor}` : ""}</span>
          )}
        </Link>
        <div className="sidebar-user">
          <span className="user-avatar" aria-hidden="true">{user.username.slice(0, 1)}</span>
          <span className="sidebar-user-name">
            <strong>{user.username}</strong>
            <span className="faint">{user.demo ? "Demo" : user.type === "admin" ? "Admin" : "User"}</span>
          </span>
          {!demoOnly && (
            <button type="button" className="icon-btn plain" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
              <IconLogout size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      </aside>

      <main className="main">
        {user.demo && (
          <div className="demo-banner" role="note">
            <IconEye size={17} aria-hidden="true" />
            {demoOnly
              ? <span><strong>You're looking at a demo.</strong> Most of the receipts are made up, nothing can be changed, and Ask is turned off.</span>
              : <span><strong>You're looking at the demo.</strong> Most of the receipts are made up, and nothing can be changed.</span>}
            {!demoOnly && <button type="button" className="btn" onClick={() => void signOut()}>Sign in</button>}
          </div>
        )}
        <FlashMessages />
        {/* Keyed by page, so each page fades in when you move to it (not when only its filters change). */}
        <div key={pathname} className="page-enter">{children}</div>
      </main>

      <nav className="tabbar" aria-label="Main">
        {NAV.map((item) => {
          const Icon = "phoneIcon" in item ? item.phoneIcon : item.icon;
          return (
            <NavLink key={item.to} to={item.to} end={"end" in item} className={({ isActive }) => `tab${isActive ? " active" : ""}`}>
              <Icon size={22} aria-hidden="true" />
              {"phoneLabel" in item ? item.phoneLabel : item.label}
              {"badge" in item && reviewCount > 0 && <span key={reviewCount} className="nav-count pop">{reviewCount}</span>}
            </NavLink>
          );
        })}
      </nav>

      {!demoOnly && <AskAssistant />}
    </div>
  );
}
