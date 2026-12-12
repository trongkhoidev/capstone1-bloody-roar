// apps/web/src/components/layout/left-sidebar.tsx
// Claude Design System — Sticky Left Navigation Rail (.lnav)

"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Activity, BadgeCheck, ClipboardList, Compass, Flag, LayoutDashboard, PlusCircle, Settings, Wallet } from "lucide-react";
import { useAuthStore } from "@/lib/store/use-auth-store";
export function LeftSidebar() {
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");

  const isBounties = pathname === "/" || pathname === "/marketplace";

  return (
    <aside className="lnav shrink-0 hidden md:flex sticky top-16" aria-label="Sidebar navigation">
      <Link
        href="/marketplace"
        className={isBounties ? "on" : ""}
        data-testid="left-nav-bounties"
      >
        <Compass aria-hidden="true" />
        <span>Bounties</span>
      </Link>
      {isAdmin ? <>
      <div className="lab">Admin console</div>
      <Link href="/admin?tab=disputes" className={pathname === "/admin" && tab !== "ops" && tab !== "credentials" ? "on" : ""} data-testid="left-nav-admin-disputes">
        <Flag aria-hidden="true" />
        <span>Disputes</span>
      </Link>
      <Link href="/admin?tab=ops" className={pathname === "/admin" && tab === "ops" ? "on" : ""} data-testid="left-nav-admin-ops">
        <Activity aria-hidden="true" />
        <span>Operations</span>
      </Link>
      <Link href="/admin?tab=credentials" className={pathname === "/admin" && tab === "credentials" ? "on" : ""} data-testid="left-nav-admin-credentials">
        <BadgeCheck aria-hidden="true" />
        <span>Credentials</span>
      </Link>
      </> : <>
      <div className="lab">Your workspace</div>
      <Link
        href="/dashboard"
        className={pathname === "/dashboard" && !tab ? "on" : ""}
        data-testid="left-nav-overview"
      >
        <LayoutDashboard aria-hidden="true" />
        <span>Overview</span>
      </Link>
      <Link
        href="/dashboard?tab=bounties"
        className={pathname === "/dashboard" && tab === "bounties" ? "on" : ""}
        data-testid="left-nav-my-bounties"
      >
        <ClipboardList aria-hidden="true" />
        <span>My bounties</span>
      </Link>
      <Link
        href="/issues/create"
        className={pathname === "/issues/create" ? "on" : ""}
        data-testid="left-nav-post-bounty"
      >
        <PlusCircle aria-hidden="true" />
        <span>Post a bounty</span>
      </Link>
      <Link
        href="/dashboard#wallet"
        className={false ? "on" : ""}
        data-testid="left-nav-wallet"
      >
        <Wallet aria-hidden="true" />
        <span>Wallet & claims</span>
      </Link>
      </>}
      <Link
        href="/profile"
        className={pathname === "/profile" ? "on" : ""}
        data-testid="left-nav-settings"
      >
        <Settings aria-hidden="true" />
        <span>Settings</span>
      </Link>
    </aside>
  );
}
