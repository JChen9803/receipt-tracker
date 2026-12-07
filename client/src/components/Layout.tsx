import { IconChartPie, IconHome, IconLayoutDashboard, IconList, IconSettings } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useApp } from "../appState.tsx";
import { FlashMessages } from "../flash.tsx";
import { AskAssistant } from "./AskAssistant.tsx";
import { Snow } from "./Snow.tsx";

const NAV = [
  { to: "/", label: "Dashboard", phoneLabel: "Home", icon: IconLayoutDashboard, phoneIcon: IconHome, end: true },
  { to: "/receipts", label: "Receipts", icon: IconList, badge: true },
  { to: "/insights", label: "Insights", icon: IconChartPie },
  { to: "/settings", label: "Settings", icon: IconSettings },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { status, reviewCount } = useApp();
  return (
    <div className="app">
      <aside className="sidebar" aria-label="Main">
        <Link className="wordmark" to="/" aria-label="Receipt Tracker, go to Dashboard">
          <span className="wordmark-main">Receipt</span>
          <span className="wordmark-sub"><span className="wordmark-perf" aria-hidden="true" />Tracker</span>
        </Link>
        <nav style={{ display: "grid", gap: 2 }}>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={"end" in item} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
              <item.icon size={18} aria-hidden="true" />
              {item.label}
              {"badge" in item && reviewCount > 0 && (
                <span className="nav-count" aria-label={`${reviewCount} to review`}>{reviewCount}</span>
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
      </aside>

      <main className="main">
        <FlashMessages />
        {children}
      </main>

      <nav className="tabbar" aria-label="Main">
        {NAV.map((item) => {
          const Icon = "phoneIcon" in item ? item.phoneIcon : item.icon;
          return (
            <NavLink key={item.to} to={item.to} end={"end" in item} className={({ isActive }) => `tab${isActive ? " active" : ""}`}>
              <Icon size={22} aria-hidden="true" />
              {"phoneLabel" in item ? item.phoneLabel : item.label}
              {"badge" in item && reviewCount > 0 && <span className="nav-count">{reviewCount}</span>}
            </NavLink>
          );
        })}
      </nav>

      <AskAssistant />
      <Snow />
    </div>
  );
}
