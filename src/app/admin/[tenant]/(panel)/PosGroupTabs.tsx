"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { CupSoda, LayoutGrid, Utensils } from "lucide-react";
import type { PosGroup } from "@/app/lib/posCategoryGroups";

export default function PosGroupTabs({ groups, activeId, onPick }: { groups: PosGroup[]; activeId: string; onPick: (id: string) => void }) {
  if (groups.length < 2) return null;
  return (
    <nav aria-label="Grupos del TPV" className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {groups.map((group) => {
        const selected = activeId === group.id;
        const Icon = group.id === "drinks" ? CupSoda : group.id === "food" ? Utensils : LayoutGrid;
        return (
          <button key={group.id} type="button" aria-pressed={selected} onClick={() => onPick(group.id)}
            className={`p-press grid min-h-14 min-w-0 grid-cols-[auto_1fr_auto] items-center gap-2 rounded-xl border-2 px-2.5 py-2 text-left text-base font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--p-brand)] sm:gap-3 sm:px-4 md:min-h-16 md:text-lg ${selected ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-white" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)]"}`}>
            <Icon aria-hidden="true" size={22} />
            <span className="min-w-0 wrap-anywhere leading-tight">{group.name}</span>
            <NoraCheckmark size={18} className={selected ? "" : "invisible"} />
          </button>
        );
      })}
    </nav>
  );
}
