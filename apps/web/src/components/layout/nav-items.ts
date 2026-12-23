import { usePathname, useSearchParams } from "next/navigation";
import { Activity, ClipboardList, Compass, FileWarning, Flag, Gauge, LayoutDashboard, ListChecks, PlusCircle, User, Users, Wallet } from "lucide-react";
import { useAuthStore } from "@/lib/store/use-auth-store";

export const ADMIN_LINKS = [
  ["overview", "Admin overview", Gauge], ["disputes", "Disputes", Flag], ["users", "Users", Users],
  ["bounties", "Bounty moderation", ListChecks], ["reports", "File reports", FileWarning], ["ops", "Operations", Activity],
] as const;

export function useNavItems() {
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const onAdmin = pathname.startsWith("/admin");
  return {
    heading: isAdmin ? "Admin console" : "Your workspace",
    bounties: { id: "bounties", href: "/marketplace", label: "Bounties", icon: Compass, on: pathname === "/" || pathname === "/marketplace" },
    workspace: [
      ...(isAdmin ? ADMIN_LINKS.map(([key, label, icon]) => ({
        id: `admin-${key}`, href: key === "overview" ? "/admin" : `/admin?tab=${key}`, label, icon, on: onAdmin && (tab ?? "overview") === key,
      })) : [
        { id: "overview", href: "/dashboard", label: "My work", icon: LayoutDashboard, on: pathname === "/dashboard" && !tab },
        { id: "my-bounties", href: "/dashboard?tab=bounties", label: "My bounties", icon: ClipboardList, on: pathname === "/dashboard" && tab === "bounties" },
        { id: "post-bounty", href: "/issues/create", label: "Post a bounty", icon: PlusCircle, on: pathname === "/issues/create" },
        { id: "wallet", href: "/wallet", label: "Wallet", icon: Wallet, on: pathname === "/wallet" },
      ]),
      { id: "settings", href: "/profile", label: "Profile", icon: User, on: pathname === "/profile" },
    ],
  };
}
