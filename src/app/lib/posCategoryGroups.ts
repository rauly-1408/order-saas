import { isDrinkCategory } from "./printRouting";

export type PosGroup = { id: string; name: string };
export type PosGrouping = { groups: PosGroup[]; assignments: Record<string, string> };
export type PosCategory = { id: string; name: string; slug?: string; posGroup?: PosGroup };

export const DEFAULT_POS_GROUPS: readonly PosGroup[] = [
  { id: "food", name: "Comida" },
  { id: "drinks", name: "Bebidas" },
];
export const POS_GROUP_LIMIT = 12;

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const cleanPosGroupName = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 40) : "";
export const posGroupNameKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function readPosGrouping(settings: unknown): PosGrouping {
  const raw = object(object(settings).posCategoryGroups);
  const groups = DEFAULT_POS_GROUPS.map((group) => ({ ...group }));
  const known = new Set(groups.map((g) => g.id));
  const renamed = new Set<string>();
  for (const rawGroup of Array.isArray(raw.groups) ? raw.groups.slice(0, POS_GROUP_LIMIT) : []) {
    const { id, name } = object(rawGroup);
    const clean = cleanPosGroupName(name);
    const defaultIndex = DEFAULT_POS_GROUPS.findIndex((group) => group.id === id);
    if (defaultIndex >= 0 && clean && typeof id === "string" && !renamed.has(id)) {
      groups[defaultIndex] = { id, name: clean };
      renamed.add(id);
      continue;
    }
    if (typeof id !== "string" || !/^group-[\da-f-]{36}$/.test(id) || !clean || known.has(id) || groups.length >= POS_GROUP_LIMIT) continue;
    groups.push({ id, name: clean });
    known.add(id);
  }
  const assignments = Object.fromEntries(Object.entries(object(raw.assignments))
    .filter((entry): entry is [string, string] => {
      const [id, groupId] = entry;
      return /^[a-z\d_-]{1,100}$/i.test(id) && typeof groupId === "string" && known.has(groupId);
    }));
  return { groups, assignments };
}

export function defaultPosGroup(category: PosCategory): PosGroup {
  const legacyDrink = /(?:^|[^\p{L}])(?:ron|ginebra|gin|whisk(?:e)?y|vodka|tequila|brandy|verm[uú]t|sidra)(?!\p{L})/iu;
  const drink = [category.name, category.slug ?? ""].some((value) => isDrinkCategory(value) || legacyDrink.test(value));
  return DEFAULT_POS_GROUPS[drink ? 1 : 0];
}

export function resolvePosGroup(category: PosCategory, config?: PosGrouping): PosGroup {
  const fallback = category.posGroup ?? defaultPosGroup(category);
  return config?.groups.find((g) => g.id === (config.assignments[category.id] ?? fallback.id)) ?? fallback;
}

export function isPosDrink(category: PosCategory, config?: PosGrouping): boolean {
  return defaultPosGroup(category).id === "drinks" || resolvePosGroup(category, config).id === "drinks";
}

export function activePosGroup<T extends PosCategory>(categories: readonly T[], selected: string) {
  const groups = new Map<string, PosGroup>();
  for (const category of categories) {
    const group = resolvePosGroup(category);
    groups.set(group.id, group);
  }
  const order = new Map([["drinks", 0], ["food", 1]]);
  const ordered = [...groups.values()].sort((a, b) => (order.get(a.id) ?? 2) - (order.get(b.id) ?? 2));
  const activeId = groups.has(selected) ? selected : ordered[0]?.id ?? "";
  return { groups: ordered, activeId, visible: categories.filter((category) => resolvePosGroup(category).id === activeId) };
}
