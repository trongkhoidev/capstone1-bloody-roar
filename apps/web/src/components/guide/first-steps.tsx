"use client";

import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";

const POSTER = {
  title: "You need something built or fixed", href: "/issues/create", action: "Post a bounty",
  steps: ["Describe the work and set a reward. Posting is free.", "Choose one applicant, then deposit the reward plus a 10% fee. The contract locks it.", "Review the delivery within 7 days and release the payment."],
};
const SOLVER = {
  title: "You want to earn by solving bounties", href: "/marketplace", action: "Browse bounties",
  steps: ["Pick a bounty that fits your skills and apply.", "Wait until the client has deposited. Before that, no money is locked for you.", "Submit your work. Once it is approved, withdraw the reward on the Wallet page."],
};

export function FirstSteps({ onDismiss }: { onDismiss?: () => void }) {
  const { t } = useUiPreferences();
  const developer = useAuthStore((state) => state.user?.role === "DEVELOPER");
  return (
    <section className="card" aria-labelledby="first-steps">
      <div className="card-h">
        <h2 id="first-steps">{t("New here? Start with one of these")}</h2>
        {onDismiss && <button type="button" className="ibtn ml-auto" aria-label={t("Hide this guide")} onClick={onDismiss}><X aria-hidden="true" className="h-4 w-4" /></button>}
      </div>
      <div className="grid gap-6 p-4 md:grid-cols-2">
        {(developer ? [SOLVER, POSTER] : [POSTER, SOLVER]).map(({ title, href, action, steps }, index) => (
          <div key={href} className="flex flex-col gap-3">
            <h3 className="text-[15px] font-semibold">{t(title)}</h3>
            <ol className="steps list-decimal">{steps.map((step) => <li key={step}>{t(step)}</li>)}</ol>
            <Link href={href} className={`btn ${index ? "btn-o" : "btn-p"} mt-auto self-start`}>{t(action)}<ArrowRight aria-hidden="true" /></Link>
          </div>
        ))}
      </div>
      <p className="border-t border-[var(--line)] px-5 py-3 text-sm text-[var(--ink-2)]"><Link href="/guide" className="text-[var(--link)] hover:underline">{t("Read the full guide")}</Link></p>
    </section>
  );
}
