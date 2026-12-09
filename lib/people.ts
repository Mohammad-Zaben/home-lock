export const PEOPLE = [
  { id: "suleiman", name: "سليمان" },
  { id: "saji", name: "ساجي" },
  { id: "mohammad", name: "محمد" },
] as const;

export type PersonId = (typeof PEOPLE)[number]["id"];

export type HistoryEvent = { inside: boolean; at: string };

export type PersonState = {
  id: PersonId;
  name: string;
  inside: boolean;
  updatedAt: string | null;
};

export function isPersonId(v: unknown): v is PersonId {
  return PEOPLE.some((p) => p.id === v);
}
