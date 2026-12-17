"use client";

import type { PosGroup } from "@/app/lib/posCategoryGroups";

export default function PosGroupTabs({ groups, activeId, onPick }: { groups: PosGroup[]; activeId: string; onPick: (id: string) => void }) {
  if (groups.length < 2) return null;
  return (
    <nav aria-label="Grupos del TPV" className="mb-2 flex flex-wrap gap-2">
      {groups.map((group) => (
        <button key={group.id} type="button" aria-pressed={activeId === group.id} onClick={() => onPick(group.id)}
          className={`p-press min-h-11 rounded-xl border px-4 py-2 text-sm font-bold ${activeId === group.id ? "border-[var(--p-brand)] bg-[var(--p-brand)] text-white" : "border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-ink)]"}`}>
          {group.name}
        </button>
      ))}
    </nav>
  );
}
