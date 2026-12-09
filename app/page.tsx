"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryEvent, PersonId, PersonState } from "@/lib/people";

const POLL_MS = 4000;

/* ---------- time helpers (Levantine Arabic, Latin digits) ---------- */

function ago(iso: string | null, now: number): string {
  if (!iso) return "ما في تحديث";
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (m < 1) return "الان";
  if (m === 1) return "قبل دقيقة";
  if (m === 2) return "قبل دقيقتين";
  if (m < 11) return `قبل ${m} دقايق`;
  if (m < 60) return `قبل ${m} دقيقة`;
  if (h === 1) return "قبل ساعة";
  if (h === 2) return "قبل ساعتين";
  if (h < 11) return `قبل ${h} ساعات`;
  if (h < 24) return `قبل ${h} ساعة`;
  if (d === 1) return "مبارح";
  if (d === 2) return "قبل يومين";
  if (d < 11) return `قبل ${d} أيام`;
  return `قبل ${d} يوم`;
}

const timeFmt = new Intl.DateTimeFormat("ar-u-nu-latn", { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "long", day: "numeric", month: "numeric" });

function dayLabel(d: Date): string {
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "اليوم";
  if (d.toDateString() === y.toDateString()) return "مبارح";
  return dayFmt.format(d);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return names.slice(0, -1).join("، ") + " و" + names[names.length - 1];
}

/* ---------- page ---------- */

export default function Home() {
  const [people, setPeople] = useState<PersonState[] | null>(null);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [openId, setOpenId] = useState<PersonId | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const inFlight = useRef(0);
  // Bumped on every toggle; a poll that started before a toggle must not overwrite it with older data.
  const mutationSeq = useRef(0);
  const [locked, setLocked] = useState(false);

  const refresh = useCallback(async () => {
    const seqAtStart = mutationSeq.current;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.status === 401 || res.status === 503) {
        setLocked(true);
        return;
      }
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { people: PersonState[] };
      if (inFlight.current === 0 && seqAtStart === mutationSeq.current) setPeople(data.people);
      setOnline(true);
    } catch {
      setOnline(false);
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  async function toggle(id: PersonId) {
    if (!people) return;
    const current = people.find((p) => p.id === id);
    if (!current) return;
    const inside = !current.inside;
    navigator.vibrate?.(15);
    // optimistic
    setPeople((ps) =>
      ps ? ps.map((p) => (p.id === id ? { ...p, inside, updatedAt: new Date().toISOString() } : p)) : ps,
    );
    inFlight.current++;
    mutationSeq.current++;
    try {
      const res = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, inside }),
        cache: "no-store",
      });
      if (res.status === 401) {
        inFlight.current--;
        setPeople(null);
        setLocked(true);
        return;
      }
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { people: PersonState[] };
      inFlight.current--;
      if (inFlight.current === 0) setPeople(data.people);
      setOnline(true);
    } catch {
      inFlight.current--;
      // Undo the optimistic change right away (even if offline), then re-sync with the server.
      setPeople((ps) => (ps ? ps.map((p) => (p.id === id ? current : p)) : ps));
      setToast("ما زبط التحديث، جرّب كمان مرة");
      refresh();
    }
  }

  const outside = people?.filter((p) => !p.inside) ?? [];
  const allIn = people !== null && outside.length === 0;
  const openPerson = people?.find((p) => p.id === openId) ?? null;

  if (locked) {
    return (
      <Login
        onDone={() => {
          setLocked(false);
          refresh();
        }}
      />
    );
  }

  return (
    <main className="app">
      <header className="top">
        <h1>مين بالبيت؟</h1>
        <span className={`net ${online ? "ok" : "bad"}`}>{online ? "متصل" : "مش متصل"}</span>
      </header>

      <section className={`verdict ${people === null || !online ? "wait" : allIn ? "safe" : "warn"}`} aria-live="polite">
        <div className="verdict-icon" aria-hidden>
          {people === null ? "…" : !online ? "!" : allIn ? <LockIcon /> : <UnlockIcon />}
        </div>
        <div className="verdict-text">
          {people === null ? (
            <strong>لحظة…</strong>
          ) : !online ? (
            // Never say "lock it" from stale data.
            <>
              <strong>مش متصل</strong>
              <span>المعلومات ممكن تكون قديمة</span>
            </>
          ) : allIn ? (
            <>
              <strong>كلهم جوا</strong>
              <span>سكّر الباب بالمفتاح</span>
            </>
          ) : (
            <>
              <strong>{outside.length === people.length ? "كلهم برا" : `${joinNames(outside.map((p) => p.name))} برا`}</strong>
              <span>لا تسكّر بالمفتاح</span>
            </>
          )}
        </div>
      </section>

      <section className="list">
        {(people ?? []).map((p) => (
          <div key={p.id} className={`card ${p.inside ? "in" : "out"}`}>
            <button className="who" onClick={() => setOpenId(p.id)} aria-label={`سجل ${p.name}`}>
              <span className="name">{p.name}</span>
              <span className="meta">
                <span className="dot" />
                {p.inside ? "جوا البيت" : "برا البيت"} · {ago(p.updatedAt, now)}
              </span>
            </button>
            <button
              role="switch"
              aria-checked={p.inside}
              aria-label={`${p.name}: ${p.inside ? "جوا" : "برا"}`}
              className={`switch ${p.inside ? "on" : "off"}`}
              onClick={() => toggle(p.id)}
            >
              <span className="switch-label">{p.inside ? "جوا" : "برا"}</span>
              <span className="thumb" />
            </button>
          </div>
        ))}
      </section>

      <p className="hint">اضغط على الاسم لتشوف السجل</p>

      {openPerson && <HistorySheet person={openPerson} onClose={() => setOpenId(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

/* ---------- login ---------- */

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
        cache: "no-store",
      });
      if (res.ok) return onDone();
      if (res.status === 429) setError("محاولات كثيرة غلط، جرّب بعد شوي");
      else if (res.status === 503) setError("السيرفر ما إله كلمة سر معرّفة");
      else setError("كلمة السر غلط");
    } catch {
      setError("مش متصل بالسيرفر");
    }
    setBusy(false);
  }

  return (
    <main className="app login">
      <form onSubmit={submit}>
        <div className="login-icon" aria-hidden>
          <LockIcon />
        </div>
        <h1>مين بالبيت؟</h1>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          placeholder="كلمة السر"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
        {error && <p className="login-error">{error}</p>}
        <button type="submit" disabled={busy || !pw}>
          {busy ? "لحظة…" : "دخول"}
        </button>
      </form>
    </main>
  );
}

/* ---------- history sheet ---------- */

function HistorySheet({ person, onClose }: { person: PersonState; onClose: () => void }) {
  const [history, setHistory] = useState<HistoryEvent[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/state?id=${person.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { history?: unknown }) => {
        if (alive) setHistory(Array.isArray(d.history) ? (d.history as HistoryEvent[]) : []);
      })
      .catch(() => alive && setHistory((h) => h ?? []));
    return () => {
      alive = false;
    };
  }, [person.id, person.updatedAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // group by day
  const groups: { label: string; items: HistoryEvent[] }[] = [];
  for (const ev of history ?? []) {
    const label = dayLabel(new Date(ev.at));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(ev);
    else groups.push({ label, items: [ev] });
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={`سجل ${person.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <div className="sheet-head">
          <div>
            <h2>{person.name}</h2>
            <span className={`pill ${person.inside ? "in" : "out"}`}>{person.inside ? "جوا البيت" : "برا البيت"}</span>
          </div>
          <button className="close" onClick={onClose} aria-label="سكّر">
            ✕
          </button>
        </div>
        <div className="sheet-body">
          {history === null ? (
            <p className="empty">لحظة…</p>
          ) : history.length === 0 ? (
            <p className="empty">لسا ما في ولا تحديث</p>
          ) : (
            groups.map((g) => (
              <div key={g.label} className="day">
                <h3>{g.label}</h3>
                <ul>
                  {g.items.map((ev, i) => (
                    <li key={`${ev.at}-${i}`} className={ev.inside ? "in" : "out"}>
                      <span className="dot" />
                      <span className="what">{ev.inside ? "دخل البيت" : "طلع من البيت"}</span>
                      <span className="when">{timeFmt.format(new Date(ev.at))}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- icons ---------- */

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function UnlockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 7.5-2" />
    </svg>
  );
}
