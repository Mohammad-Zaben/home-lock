import { promises as fs } from "fs";
import path from "path";
import { PEOPLE, type HistoryEvent, type PersonId, type PersonState } from "./people";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

/** How many history entries to keep per person. Older ones are dropped. */
export const MAX_HISTORY = 20;

type PersonRecord = { inside: boolean; updatedAt: string | null; history: HistoryEvent[] };
type Db = { [K in PersonId]: PersonRecord };

function emptyRecord(): PersonRecord {
  // Default is "outside" — the safe answer: never tell someone it's OK to lock.
  return { inside: false, updatedAt: null, history: [] };
}

function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && !Number.isNaN(Date.parse(v));
}

/** Accept only well-formed data from disk, so a hand-edited or damaged file can't crash the app. */
function sanitize(raw: unknown): PersonRecord {
  const r = (raw ?? {}) as Partial<Record<keyof PersonRecord, unknown>>;
  const history = Array.isArray(r.history)
    ? r.history
        .filter((e): e is HistoryEvent => typeof e?.inside === "boolean" && isIsoDate(e?.at))
        .map((e) => ({ inside: e.inside, at: e.at }))
        .slice(0, MAX_HISTORY)
    : [];
  return {
    inside: typeof r.inside === "boolean" ? r.inside : false,
    updatedAt: isIsoDate(r.updatedAt) ? r.updatedAt : null,
    history,
  };
}

async function readDb(): Promise<Db> {
  let parsed: Record<string, unknown> = {};
  try {
    // Strip a UTF-8 BOM (Notepad / PowerShell add one) so a hand-edited file still parses.
    parsed = JSON.parse((await fs.readFile(DB_FILE, "utf8")).replace(/^﻿/, ""));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      // File exists but is unreadable/corrupt: keep a copy instead of silently overwriting it.
      console.error("[store] db.json is unreadable, starting fresh:", err);
      await fs.copyFile(DB_FILE, DB_FILE + `.corrupt-${Date.now()}`).catch(() => {});
    }
  }
  const db = {} as Db;
  for (const p of PEOPLE) db[p.id] = parsed?.[p.id] ? sanitize(parsed[p.id]) : emptyRecord();
  return db;
}

// Load once, and share the same promise so concurrent first requests can't each build their own copy.
let dbPromise: Promise<Db> | null = null;
function load(): Promise<Db> {
  if (!dbPromise) dbPromise = readDb().catch((e) => ((dbPromise = null), Promise.reject(e)));
  return dbPromise;
}

async function persist(db: Db) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await fs.rename(tmp, DB_FILE);
}

export async function getAll(): Promise<PersonState[]> {
  const db = await load();
  return PEOPLE.map((p) => ({
    id: p.id,
    name: p.name,
    inside: db[p.id].inside,
    updatedAt: db[p.id].updatedAt,
  }));
}

export async function getHistory(id: PersonId): Promise<HistoryEvent[]> {
  const db = await load();
  return db[id].history;
}

let writeChain: Promise<void> = Promise.resolve();

export function setInside(id: PersonId, inside: boolean): Promise<void> {
  // Serialize writes so two phones toggling at the same moment can't clobber each other.
  const run = writeChain.then(async () => {
    const db = await load();
    const rec = db[id];
    if (rec.inside === inside && rec.updatedAt) return; // no-op toggle
    const at = new Date().toISOString();
    const next: PersonRecord = {
      inside,
      updatedAt: at,
      history: [{ inside, at }, ...rec.history].slice(0, MAX_HISTORY),
    };
    // Write to disk first; only update memory if the save succeeded.
    await persist({ ...db, [id]: next });
    db[id] = next;
  });
  writeChain = run.catch(() => {});
  return run;
}
