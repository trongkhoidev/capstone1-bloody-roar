"use client";

import Link from "next/link";
import { useNavItems } from "./nav-items";
import { useUiPreferences } from "@/lib/ui-preferences";

export function LeftSidebar() {
  const { t } = useUiPreferences();
  const { bounties, heading, workspace } = useNavItems();
  const link = ({ id, href, label, icon: Icon, on }: typeof bounties) => (
    <Link key={id} href={href} className={on ? "on" : ""} aria-current={on ? "page" : undefined} data-testid={`left-nav-${id}`}>
      <Icon aria-hidden="true" />
      <span>{t(label)}</span>
    </Link>
  );
  return (
    <aside className="lnav shrink-0 hidden md:flex sticky top-16" aria-label={t("Sidebar navigation")}>
      {link(bounties)}
      <div className="lab">{t(heading)}</div>
      {workspace.map(link)}
    </aside>
  );
}
