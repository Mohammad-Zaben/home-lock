import { NextResponse } from "next/server";
import { getAll, getHistory, setInside } from "@/lib/store";
import { isPersonId } from "@/lib/people";
import { requireAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

// GET /api/state            -> current state of everyone
// GET /api/state?id=saji    -> history of one person
export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (id !== null) {
    if (!isPersonId(id)) return NextResponse.json({ error: "unknown id" }, { status: 400 });
    return NextResponse.json({ history: await getHistory(id) }, { headers: noStore });
  }
  return NextResponse.json({ people: await getAll() }, { headers: noStore });
}

// POST /api/state  { id, inside }
export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const { id, inside } = (body ?? {}) as { id?: unknown; inside?: unknown };
  if (!isPersonId(id) || typeof inside !== "boolean") {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  try {
    await setInside(id, inside);
  } catch (err) {
    console.error("[api] could not save:", err);
    return NextResponse.json({ error: "save failed" }, { status: 500 });
  }
  return NextResponse.json({ people: await getAll() }, { headers: noStore });
}
