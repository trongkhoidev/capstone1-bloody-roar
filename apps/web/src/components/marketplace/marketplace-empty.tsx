// apps/web/src/components/marketplace/marketplace-empty.tsx
// Trâm (UI/UX Designer) — Friendly Empty State Component

import React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "../ui/button";
import { useUiPreferences } from "@/lib/ui-preferences";

interface MarketplaceEmptyProps {
  onResetFilters: () => void;
}

export function MarketplaceEmpty({ onResetFilters }: MarketplaceEmptyProps) {
  const { t } = useUiPreferences();
  return (
    <div
      className="p-12 text-center rounded-2xl border border-dashed border-[hsl(var(--border))] bg-[hsl(var(--card)/0.5)] space-y-4"
      data-testid="marketplace-empty-state"
    >
      <div className="text-4xl">🔍</div>
      <h3 className="text-base font-bold text-[hsl(var(--foreground))]">{t("No matching bounties found")}</h3>
      <p className="text-xs text-[hsl(var(--foreground-muted))] max-w-sm mx-auto leading-relaxed">{t("Try different keywords, clear the skill tag, or change the category to see more bounties.")}</p>
      <Button
        variant="secondary"
        size="sm"
        onClick={onResetFilters}
        className="mt-2"
        data-testid="reset-filters-btn"
      >
        <RotateCcw />{t("Reset filters")}</Button>
    </div>
  );
}
