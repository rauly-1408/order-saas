export const FIXTURE_KINDS = ["BAR", "WALL", "LABEL", "DOOR", "BATHROOM"] as const;
export type FixtureKind = typeof FIXTURE_KINDS[number];
export const FIXTURE_FORMS = ["RECTANGLE", "ROUNDED", "OVAL"] as const;
export type FixtureForm = typeof FIXTURE_FORMS[number];
export type Fixture = { id: string; kind: FixtureKind; x: number; y: number; w: number; h: number; label: string; form?: FixtureForm; rotation?: number };
export const FIXTURE_NAMES: Record<FixtureKind, string> = { BAR: "Barra", WALL: "Pared", LABEL: "Texto", DOOR: "Entrada", BATHROOM: "Baño" };

export function fixtureCorner(f: Fixture) {
  if (f.form === "OVAL") return "999px";
  if (f.form === "ROUNDED") return "0.75rem";
  if (f.form === "RECTANGLE") {
    return f.kind === "DOOR" || f.kind === "BATHROOM" ? "0.5rem" : "0";
  }
  return undefined;
}

export const MONTECRISTO_ZONE = "Sala";
export const montecristoFixtures: Fixture[] = [
  { id: "mc-bar", kind: "BAR", label: "Barra", x: 5, y: 39, w: 35, h: 10, form: "ROUNDED" },
  { id: "mc-entrada", kind: "DOOR", label: "Entrada", x: 2, y: 64, w: 12, h: 8, form: "RECTANGLE" },
  { id: "mc-bano", kind: "BATHROOM", label: "Baño", x: 75, y: 3, w: 21, h: 13, form: "RECTANGLE" },
  { id: "mc-comedor", kind: "LABEL", label: "Comedor", x: 46, y: 12, w: 20, h: 7 },
];

export const montecristoTables = [
  ...Array.from({ length: 15 }, (_, i) => ({
    name: `T${i + 1}`, seats: 1, shape: "ROUND" as const, posX: 7 + (i % 8) * 4.4, posY: i < 8 ? 33 : 56,
  })),
  ...Array.from({ length: 15 }, (_, i) => ({
    name: String(i + 1), seats: i === 14 ? 6 : 4, shape: i === 14 ? "RECTANGLE" as const : "SQUARE" as const,
    posX: 49 + (i % 5) * 11, posY: 28 + Math.floor(i / 5) * 23,
  })),
].map((t, i) => ({ ...t, zone: MONTECRISTO_ZONE, sortOrder: i + 1 }));
