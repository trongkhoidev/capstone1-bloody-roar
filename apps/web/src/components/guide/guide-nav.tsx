"use client";

import { useEffect, useState } from "react";
import { BookOpen, CircleHelp, ClipboardCheck, ClipboardList, Compass, FileText, Flag, GitBranch, Lock, Map as MapIcon, PlusCircle, Scale, Send, Settings, UserCheck, Wallet } from "lucide-react";
import { useUiPreferences } from "@/lib/ui-preferences";

const GROUPS = [
  { label: "Start here", icon: BookOpen, items: [{ id: "overview", title: "Overview", icon: MapIcon }, { id: "account", title: "Account & roles", icon: Settings }] },
  { label: "When you post", icon: ClipboardList, items: [{ id: "post-a-bounty", title: "Posting a bounty", icon: PlusCircle }, { id: "source-checks", title: "Criteria & checks", icon: GitBranch }, { id: "select-fund", title: "Select & fund", icon: Lock }, { id: "review", title: "Review a delivery", icon: ClipboardCheck }] },
  { label: "When you solve", icon: UserCheck, items: [{ id: "find-apply", title: "Find & apply", icon: Compass }, { id: "submit-work", title: "Submit your code", icon: Send }, { id: "get-paid", title: "Get paid", icon: Wallet }] },
  { label: "Reference", icon: FileText, items: [{ id: "rules", title: "Escrow rules", icon: Scale }, { id: "disputes", title: "Disputes", icon: Flag }, { id: "faq", title: "FAQ", icon: CircleHelp }] },
];

const IDS = GROUPS.flatMap((group) => group.items.map((item) => item.id));

export function GuideNav() {
  const { t } = useUiPreferences();
  const [active, setActive] = useState(IDS[0]);

  useEffect(() => {
    const top = (id: string) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
    const onScroll = () => {
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom && window.scrollY > 0) {
        const hash = decodeURIComponent(window.location.hash.slice(1));
        const hashVisible = IDS.includes(hash) && top(hash) >= 0 && top(hash) < window.innerHeight;
        setActive(hashVisible ? hash : IDS.at(-1));
        return;
      }
      setActive(IDS.filter((id) => top(id) < 120).at(-1) ?? IDS[0]);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav aria-label={t("Guide sections")} className="lnav" style={{ position: "sticky", top: 76, maxHeight: "calc(100vh - 96px)", overflowY: "auto", paddingTop: 0 }}>
      {GROUPS.map(({ label, icon: GroupIcon, items }) => {
        const open = items.some((item) => item.id === active);
        return (
          <div key={label} style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 12 }}>
            <p style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", margin: 0, fontWeight: 600, color: "var(--ink)" }}>
              <GroupIcon aria-hidden="true" style={{ width: 16, height: 16, color: open ? "var(--brand)" : "var(--ink-3)" }} />
              {t(label)}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, marginLeft: 17, paddingLeft: 8, borderLeft: "1px solid var(--line)" }}>
              {items.map(({ id, title, icon: Icon }) => (
                <a key={id} href={`#${id}`} className={active === id ? "on" : ""} aria-current={active === id ? "location" : undefined}>
                  <Icon aria-hidden="true" />
                  {t(title)}
                </a>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

export function GuideChips() {
  const { t } = useUiPreferences();
  return (
    <nav aria-label={t("Jump to a section")} className="g-chips lg:hidden">
      {GROUPS.flatMap((group) => group.items).filter((item) => item.id !== "overview").map(({ id, title, icon: Icon }) => (
        <a key={id} href={`#${id}`}><Icon aria-hidden="true" />{t(title)}</a>
      ))}
    </nav>
  );
}

export function GuideSpotlight() {
  useEffect(() => {
    const reset = () => {
      document.querySelectorAll(".g-lit").forEach((node) => node.classList.remove("g-lit"));
      document.querySelectorAll(".g-sec[data-lit]").forEach((node) => node.removeAttribute("data-lit"));
    };
    const light = (event: Event) => {
      const hit = event.target instanceof Element ? event.target.closest("[data-step], .g-spot[data-pin]") : null;
      const section = hit?.closest(".g-sec");
      reset();
      if (!hit || !section) return;
      const n = hit.getAttribute("data-step") ?? hit.getAttribute("data-pin");
      section.setAttribute("data-lit", "");
      section.querySelectorAll(`[data-step="${n}"], .g-spot[data-pin="${n}"]`).forEach((node) => node.classList.add("g-lit"));
    };
    document.addEventListener("pointerover", light);
    return () => {
      document.removeEventListener("pointerover", light);
      reset();
    };
  }, []);
  return null;
}
