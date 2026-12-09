import crypto from "crypto";
import { NextResponse } from "next/server";

export const COOKIE = "hl_session";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** The shared password comes from the environment (.env.local), never from the code. */
function password(): string | null {
  const p = process.env.HOME_LOCK_PASSWORD;
  return p && p.length >= 6 ? p : null;
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest();
const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(sha(a), sha(b));

/** Session token derived from the password: changing the password logs everyone out. */
function token(pw: string): string {
  return crypto.createHmac("sha256", pw).update("home-lock-session-v1").digest("hex");
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** Returns an error response if the request isn't logged in, otherwise null. */
export function requireAuth(req: Request): NextResponse | null {
  const pw = password();
  if (!pw) return NextResponse.json({ error: "password not configured" }, { status: 503 });
  const c = readCookie(req, COOKIE);
  if (!c || !safeEqual(c, token(pw))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return null;
}

/* ---------- brute-force protection (in memory, per client IP) ---------- */

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const attempts = new Map<string, { fails: number; until: number }>();

function clientKey(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

export function lockedFor(req: Request): number {
  const a = attempts.get(clientKey(req));
  return a && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0;
}

function recordFail(req: Request) {
  if (attempts.size > 1000) attempts.clear();
  const k = clientKey(req);
  const prev = attempts.get(k);
  const lockExpired = prev !== undefined && prev.until > 0 && prev.until <= Date.now();
  const fails = (prev && !lockExpired ? prev.fails : 0) + 1;
  attempts.set(k, { fails, until: fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
}

/** Checks the password; on success returns a response that sets the session cookie. */
export function login(req: Request, input: unknown): NextResponse {
  const pw = password();
  if (!pw) return NextResponse.json({ error: "password not configured" }, { status: 503 });

  const wait = lockedFor(req);
  if (wait > 0) return NextResponse.json({ error: "too many attempts", retryAfter: wait }, { status: 429 });

  if (typeof input !== "string" || input.length > 200 || !safeEqual(input, pw)) {
    recordFail(req);
    return NextResponse.json({ error: "wrong password" }, { status: 401 });
  }

  attempts.delete(clientKey(req));
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, token(pw), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:",
    path: "/",
    maxAge: ONE_YEAR,
  });
  return res;
}
