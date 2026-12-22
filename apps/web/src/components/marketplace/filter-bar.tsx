// apps/web/src/components/marketplace/filter-bar.tsx
// Claude Design System — Filter Drawer, Search & Segmented Sort (.seg)

"use client";

import React, { useState } from "react";
import { Search, Filter as FilterIcon, ChevronDown, ChevronUp, Clock, Coins, Hourglass, Eye, X } from "lucide-react";
import { CATEGORY_LABELS, ISSUE_STATUS } from "@/lib/issue-status";
import { useUiPreferences } from "@/lib/ui-preferences";

export type SortOption = "NEWEST" | "HIGHEST_BOUNTY" | "MOST_VIEWED" | "DEADLINE";

export interface FilterState {
  search: string;
  category: string;
  sortBy: SortOption;
  selectedSkill?: string | undefined;
  status?: string;
  bountyMin?: number | undefined;
  bountyMax?: number | undefined;
}

interface FilterBarProps {
  filters: FilterState;
  totalCount: number;
  onFilterChange: (filters: Partial<FilterState>) => void;
}

const CATEGORIES = [{ id: "ALL", label: "All bounties" }, ...Object.entries(CATEGORY_LABELS).filter(([id]) => id !== "OTHER").map(([id, label]) => ({ id, label }))];

const STATUSES = [
  { id: "", label: "Any status" },
  ...(["OPEN", "AWAITING_FUNDING", "IN_PROGRESS", "COMPLETED", "DISPUTED"] as const).map((id) => ({ id, label: ISSUE_STATUS[id].label })),
];

export function MarketplaceFilterBar({
  filters,
  totalCount,
  onFilterChange,
}: FilterBarProps) {
  const { t } = useUiPreferences();
  const [showDrawer, setShowDrawer] = useState(false);

  return (
    <div className="space-y-3.5">
      {/* Top Controls: Segments & Filter Toggle */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {/* Claude Design Segmented Sort Buttons (.seg) */}
        <div aria-label={t("Sort bounties")} className="seg" role="group">
          <button
            type="button"
            className={filters.sortBy === "NEWEST" ? "on" : ""}
            onClick={() => onFilterChange({ sortBy: "NEWEST" })}
            data-testid="sort-tab-newest"
          ><Clock aria-hidden="true" />{t("Newest")}</button>
          <button
            type="button"
            className={filters.sortBy === "HIGHEST_BOUNTY" ? "on" : ""}
            onClick={() => onFilterChange({ sortBy: "HIGHEST_BOUNTY" })}
            data-testid="sort-tab-highest_bounty"
          ><Coins aria-hidden="true" />{t("Highest reward")}</button>
          <button
            type="button"
            className={filters.sortBy === "DEADLINE" ? "on" : ""}
            onClick={() => onFilterChange({ sortBy: "DEADLINE" })}
            data-testid="sort-tab-deadline"
          ><Hourglass aria-hidden="true" />{t("Ending soon")}</button>
          <button
            type="button"
            className={filters.sortBy === "MOST_VIEWED" ? "on" : ""}
            onClick={() => onFilterChange({ sortBy: "MOST_VIEWED" })}
            data-testid="sort-tab-most_viewed"
          ><Eye aria-hidden="true" />{t("Most viewed")}</button>
        </div>

        {/* Filter Drawer Toggle & Total Count */}
        <div className="flex items-center gap-3 ml-auto">
          <span className="text-xs text-[var(--ink-3)]">
            <b className="mono font-semibold text-[var(--ink)]">{totalCount}</b>{" "}{t("results")}</span>

          <button
            type="button"
            onClick={() => setShowDrawer(!showDrawer)}
            className="btn btn-o btn-sm flex items-center gap-1.5"
            data-testid="toggle-filters-button"
          >
            <FilterIcon className="w-3.5 h-3.5 text-[var(--ink-2)]" />
            <span>{t("Filter")}</span>
            {showDrawer ? <ChevronUp className="w-3 h-3 text-[var(--ink-3)]" /> : <ChevronDown className="w-3 h-3 text-[var(--ink-3)]" />}
          </button>
        </div>
      </div>

      {/* Collapsible Filter Drawer (.filters) */}
      {showDrawer && (
        <form
          aria-label={t("Filter bounties")}
          className="filters"
          onSubmit={(e) => e.preventDefault()}
        >
          {/* Status Group */}
          <div className="fgroup">
            <span className="lab">{t("Status")}</span>
            {STATUSES.map((status) => (
              <label key={status.id} className="text-xs">
                <input
                  type="radio"
                  name="status"
                  checked={(filters.status ?? "") === status.id}
                  onChange={() => onFilterChange({ status: status.id })}
                />
                <span>{t(status.label)}</span>
              </label>
            ))}
          </div>

          {/* Reward Range Group */}
          <div className="fgroup">
            <span className="lab">{t("Reward (USDC)")}</span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                placeholder={t("Min")}
                className="tin mono text-xs"
                value={filters.bountyMin ?? ""}
                onChange={(e) => onFilterChange({ bountyMin: e.target.value ? Number(e.target.value) : undefined })}
                data-testid="bounty-min-filter"
              />
              <span className="text-[var(--ink-3)]">-</span>
              <input
                type="number"
                placeholder={t("Max")}
                className="tin mono text-xs"
                value={filters.bountyMax ?? ""}
                onChange={(e) => onFilterChange({ bountyMax: e.target.value ? Number(e.target.value) : undefined })}
                data-testid="bounty-max-filter"
              />
            </div>
          </div>

          {/* Skills quick filter */}
          <div className="fgroup">
            <span className="lab">{t("Active Skill")}</span>
            {filters.selectedSkill ? (
              <div className="flex items-center justify-between p-1.5 rounded-md bg-[var(--surface)] border border-[var(--line-2)] text-xs">
                <span className="font-medium text-[var(--brand)]">#{filters.selectedSkill}</span>
                <button
                  type="button"
                  onClick={() => onFilterChange({ selectedSkill: undefined })}
                  className="text-[var(--ink-3)] hover:text-[var(--ink)] font-bold px-1"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            ) : (
              <span className="text-xs text-[var(--ink-3)]">{t("Click any tag on a bounty card")}</span>
            )}
          </div>
        </form>
      )}

      {/* Search Input Bar with Icon */}
      <div className="relative flex items-center">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-3)]" />
        <input
          type="search"
          placeholder={t("Search titles, technical details, or skills…")}
          value={filters.search}
          onChange={(e) => onFilterChange({ search: e.target.value })}
          className="tin pl-9 h-9 w-full bg-[var(--surface)] border-[var(--line-2)] rounded-md text-xs sm:text-sm text-[var(--ink)]"
          data-testid="marketplace-search-input"
        />
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
        {CATEGORIES.map((cat) => {
          const isSelected = (cat.id === "ALL" && !filters.category) || filters.category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onFilterChange({ category: cat.id === "ALL" ? "" : cat.id })}
              className={`inline-flex h-[30px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border px-3 text-xs transition-all ${
                isSelected
                  ? "bg-[var(--ink)] text-[var(--surface)] font-semibold border-[var(--ink)]"
                  : "bg-[var(--surface)] text-[var(--ink-2)] font-semibold border-[var(--line)] hover:bg-[var(--sunk)]"
              }`}
              data-testid={`category-chip-${cat.id.toLowerCase()}`}
            >
              {t(cat.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
