"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { BookOpen, Menu, MessageSquare, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { UserMenu } from "@/components/layout/user-menu";
import { useNavItems } from "@/components/layout/nav-items";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { WolfLogo } from "@/components/ui/wolf-logo";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const user = useAuthStore((state) => state.user);
  const { t } = useUiPreferences();
  const { bounties, workspace } = useNavItems();

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const handleLinkClick = () => {
    setOpen(false);
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden text-[hsl(var(--foreground))]"
          aria-label={t("Open Navigation Menu")}
        >
          <Menu className="size-5" />
          <span className="sr-only">{t("Toggle navigation menu")}</span>
        </Button>
      </SheetTrigger>

      <SheetContent side="right" className="w-[300px] sm:w-[350px] flex flex-col justify-between">
        <div className="space-y-6">
          <SheetHeader className="text-left border-b border-[hsl(var(--border))] pb-4">
            <SheetTitle className="font-outfit text-xl font-bold text-[var(--ink)] flex items-center gap-2.5">
              <WolfLogo size={36} />{t("Bloody-Roar")}</SheetTitle>
          </SheetHeader>

          {/* Search bar on Mobile */}
          <form action="/marketplace" method="get" className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-[hsl(var(--muted-foreground))]" />
            <Input
              type="search"
              name="search"
              placeholder={t("searchTasks")}
              className="w-full bg-[hsl(var(--card))] pl-9 border-[hsl(var(--border))]"
            />
          </form>

          {/* Navigation Links */}
          <nav aria-label={t("Main navigation")} className="flex flex-col space-y-1 pt-2">
            {[
              bounties,
              ...(isMounted && user ? [...workspace, { id: "messages", href: "/messages", label: "Messages", icon: MessageSquare, on: false }] : workspace.filter((item) => item.id === "post-bounty")),
              { id: "guide", href: "/guide", label: "Guide", icon: BookOpen, on: false },
            ].map(({ id, href, label, icon: Icon, on }) => (
              <Link key={id} href={href} onClick={handleLinkClick} aria-current={on ? "page" : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--sunk)] ${on ? "bg-[var(--sunk)]" : ""}`}>
                <Icon aria-hidden="true" className="h-4 w-4" />
                {t(label)}
              </Link>
            ))}
          </nav>
        </div>

        {/* Footer with Wallet button */}
        <div className="border-t border-[hsl(var(--border))] pt-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs text-[hsl(var(--muted-foreground))] font-medium uppercase tracking-wider">{t("Account / Wallet")}</span>
            <div className="flex justify-start">
              <UserMenu menuPosition="-left-2 bottom-full mb-2" />
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
