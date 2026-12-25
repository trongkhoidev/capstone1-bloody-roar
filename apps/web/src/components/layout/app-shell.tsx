"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { LeftSidebar } from "./left-sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const signedIn = useAuthStore((state) => Boolean(state.user));
  const withSidebar = signedIn || pathname === "/marketplace";
  return (
    <div className={withSidebar ? "shell" : undefined}>
      {withSidebar && <LeftSidebar />}
      <div className={withSidebar ? "shell-main" : undefined}>{children}</div>
    </div>
  );
}
