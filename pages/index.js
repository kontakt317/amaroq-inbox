import { useState, useEffect, useCallback, useRef } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import Head from "next/head";

/* ---------- Faste data ---------- */
// Kanaler: tre mailindbakker + Instagram og Facebook (Messenger)
const CH = {
  dk: { code: "DK", name: "Danmark", bg: "#FBE4E2", fg: "#9B1C14", via: "amaroq-glamping.dk" },
  se: { code: "SE", name: "Sverige", bg: "#FFF3C4", fg: "#6B5200", via: "amaroq-glamping.se" },
  de: { code: "DE", name: "Tyskland & øvrige", bg: "#E3ECF7", fg: "#1F4E8C", via: "amaroq-glamping.de" },
  ig: { code: "IG", name: "Instagram", bg: "#F6E3F1", fg: "#8A1F6E" },
  fb: { code: "FB", name: "Facebook", bg: "#E6E8FB", fg: "#2E3A9E" },
};
const FROM = { de: "kontakt@amaroq-glamping.de", dk: "kontakt@amaroq-glamping.dk", se: "kontakt@amaroq-glamping.se" };
const PEOPLE = {
  claus: { name: "Claus", initial: "C", color: "#2F5D4E" },
  henrik: { name: "Henrik", initial: "H", color: "#B4531F" },
  jane: { name: "Jane", initial: "J", color: "#5B4B9A" },
};
const LANGS = { da: "dansk", sv: "svensk", de: "tysk", fr: "fransk", en: "engelsk", nl: "hollandsk", it: "italiensk", es: "spansk", no: "norsk", pl: "polsk", fi: "finsk", pt: "portugisisk" };
const FIN = { PAID: "Betalt", PENDING: "Afventer betaling", REFUNDED: "Refunderet", PARTIALLY_REFUNDED: "Delvist refunderet", AUTHORIZED: "Autoriseret", VOIDED: "Annulleret", PARTIALLY_PAID: "Delvist betalt" };
const FUL = { FULFILLED: "Afsendt", UNFULFILLED: "Ikke afsendt", PARTIALLY_FULFILLED: "Delvist afsendt", IN_PROGRESS: "Under behandling", ON_HOLD: "På hold", SCHEDULED: "Planlagt" };
const META_INBOX = "https://business.facebook.com/latest/inbox/all?business_id=924170945073263";
const RECENT = 14 * 24 * 3600 * 1000;
const HUB = "contact@amaroq-glamping.nl";

/* ---------- Hjælpere ---------- */
function fmtDate(d) {
  const x = new Date(d); if (isNaN(x)) return "";
  const now = new Date();
  if (x.toDateString() === now.toDateString()) return "I dag " + x.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (x.toDateString() === y.toDateString()) return "I går";
  return x.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}
const fmtFull = (d) => new Date(d).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const langName = (code, name) => name || LANGS[code] || code || "";
const clean1 = (s) => (s || "").replace(/\s+/g, " ").trim();
function store(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; } }
function keep(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

async function api(url, opts) {
  const r = await fetch(url, opts && opts.body ? { method: "POST", headers: { "Content-Type": "application/json" }, ...opts, body: JSON.stringify(opts.body) } : opts);
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { const e = new Error("Du skal logge ind igen"); e.auth = true; throw e; }
  if (!r.ok) { const e = new Error(d.error || "Noget gik galt"); e.reason = d.reason; throw e; }
  return d;
}

// Hvem svarer (gælder mails og SoMe, huskes i browseren)
function useSigner() {
  const [v, setV] = useState("");
  useEffect(() => {
    setV(store("amq-signer-v", "") || (() => { try { return localStorage.getItem("amq-signer") || ""; } catch { return ""; } })());
    const f = (e) => setV(e.detail || "");
    window.addEventListener("amq-signer", f);
    return () => window.removeEventListener("amq-signer", f);
  }, []);
  const set = (x) => { try { localStorage.setItem("amq-signer", x); } catch {} keep("amq-signer-v", x); window.dispatchEvent(new CustomEvent("amq-signer", { detail: x })); };
  return [v, set];
}

function Badge({ ch, small }) {
  const c = CH[ch]; if (!c) return null;
  return <span className={"badge" + (small ? " sm" : "")} style={{ background: c.bg, color: c.fg }}>{c.code}</span>;
}
function Avatar({ who, size = 22 }) {
  const p = PEOPLE[who];
  return <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.48), background: p ? p.color : "#A3A39C" }} aria-hidden="true">{p ? p.initial : "–"}</span>;
}

/* ---------- Login ---------- */
export default function Home() {
  const { data: session, status } = useSession();
  if (status === "loading") return <div className="login"><div><span className="spin" />Indlæser…</div></div>;
  if (!session || session.error) {
    return (
      <div className="login"><div>
        <Head><title>Amaroq Inbox</title></Head>
        <div className="brand big"><span className="mark">A</span>Amaroq Inbox</div>
        <p>Alle indbakker og beskeder ét sted. Log ind med contact@amaroq-glamping.nl.</p>
        <button className="primary" onClick={() => signIn("google")}>Log ind med Google</button>
      </div></div>
    );
  }
  return <App session={session} />;
}

/* ---------- Hele appen ---------- */
function App({ session }) {
  const [threads, setThreads] = useState([]);
  const [mailState, setMailState] = useState({ loading: true });
  const [social, setSocial] = useState({ loading: true, conversations: [] });
  const [sst, setSst] = useState({ done: {}, unread: {}, assign: {} });
  const [seen, setSeen] = useState({});
  const [ch, setCh] = useState("all");
  const [who, setWho] = useState("all");
  const [status, setStatus] = useState("waiting");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const [view, setView] = useState("inbox");
  const [drawer, setDrawer] = useState(false);
  const [signer] = useSigner();
  const [drafts, setDrafts] = useState({});

  useEffect(() => {
    setDrafts({ ...store("amq-drafts", {}), ...Object.fromEntries(Object.entries(store("amq-social-drafts", {})).map(([k, v]) => ["s:" + k, v])) });
    setSeen(store("amq-social-seen", {}));
    const v = store("amq-filters", null);
    if (v) { if (v.ch) setCh(v.ch); if (v.who) setWho(v.who); if (v.status) setStatus(v.status); }
  }, []);
  useEffect(() => { keep("amq-filters", { ch, who, status }); }, [ch, who, status]);

  const updateDraft = useCallback((key, patch) => {
    setDrafts((prev) => {
      const next = { ...prev };
      if (patch === null) delete next[key]; else next[key] = { ...(prev[key] || {}), ...patch };
      keep("amq-drafts", Object.fromEntries(Object.entries(next).filter(([k]) => !k.startsWith("s:"))));
      keep("amq-social-drafts", Object.fromEntries(Object.entries(next).filter(([k]) => k.startsWith("s:")).map(([k, v]) => [k.slice(2), v])));
      return next;
    });
  }, []);

  const loadMail = useCallback(async () => {
    setMailState((s) => ({ ...s, loading: true }));
    try { const d = await api("/api/threads"); setThreads(d.threads); setMailState({ loading: false, at: d.at }); }
    catch (e) { if (e.auth) return signIn("google"); setMailState({ loading: false, error: e.message }); }
  }, []);
  const loadSocial = useCallback(async () => {
    api("/api/social/state").then(setSst).catch(() => {});
    try { const d = await api("/api/social/conversations"); setSocial({ loading: false, ...d }); }
    catch (e) { setSocial({ loading: false, conversations: [], error: e.message }); }
  }, []);
  const reload = useCallback(() => { loadMail(); loadSocial(); }, [loadMail, loadSocial]);
  useEffect(() => { reload(); const t = setInterval(reload, 120000); return () => clearInterval(t); }, [reload]);

  // Danske emner fra tidligere resuméer (koster ikke ekstra kald)
  const [daSubj, setDaSubj] = useState({});
  useEffect(() => {
    const o = store("amq-overview", {});
    setDaSubj(Object.fromEntries(Object.entries(o).filter(([, v]) => v && v.subject_da).map(([k, v]) => [k, v.subject_da])));
  }, [sel, threads]);
  // Én fælles liste: mails + SoMe
  const items = [
    ...threads.map((t) => ({
      key: "m:" + t.id, kind: "mail", id: t.id, ch: t.mailbox, from: t.customer.name || t.customer.email,
      date: t.date, summary: daSubj[t.id] || t.subject, snippet: t.snippet, assignee: t.assignee || "", waiting: !t.fromUs, unread: t.unread, count: t.count, raw: t,
    })),
    ...(social.conversations || []).map((c) => {
      const done = sst.done[c.id] && sst.done[c.id] === c.updated;
      const waiting = !c.fromUs && !done && Date.now() - new Date(c.updated).getTime() < RECENT;
      return {
        key: "s:" + c.id, kind: "social", id: c.id, ch: c.platform === "instagram" ? "ig" : "fb", from: c.customer.name || "(ukendt)",
        date: c.updated, summary: c.snippet, snippet: "", assignee: sst.assign?.[c.id] || "", waiting, done,
        unread: !!sst.unread[c.id] || (waiting && seen[c.id] !== c.updated), raw: { ...c, done, waiting },
      };
    }),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));

  const waitingOf = (f) => items.filter((i) => i.waiting && f(i)).length;
  const okCh = (i) => ch === "all" || i.ch === ch;
  const okWho = (i) => who === "all" || (who === "none" ? !i.assignee : i.assignee === who);
  const okStatus = (i) => status === "all" ? true : status === "mine" ? i.waiting && i.assignee === signer : i.waiting;
  const ql = q.toLowerCase();
  const visible = items.filter((i) => okCh(i) && okWho(i) && okStatus(i) && (!ql || `${i.from} ${i.summary} ${i.snippet} ${i.raw?.customer?.email || ""}`.toLowerCase().includes(ql)));
  const totalWaiting = waitingOf(() => true);
  const cur = items.find((i) => i.key === sel);

  const patchThread = (id, patch) => setThreads((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const removeThread = (id) => { setThreads((ts) => ts.filter((t) => t.id !== id)); setSel(null); };
  const socialAct = useCallback(async (c, action, extra = {}) => {
    const v = await api("/api/social/state", { body: { id: c.id, action, updated: c.updated, ...extra } });
    setSst(v); return v;
  }, []);
  const markSeen = (c) => setSeen((p) => { const n = { ...p, [c.id]: c.updated }; keep("amq-social-seen", n); return n; });
  const unsee = (c) => setSeen((p) => { const n = { ...p }; delete n[c.id]; keep("amq-social-seen", n); return n; });

  const open = (i) => {
    setSel(i.key); setView("inbox");
    if (i.kind === "social") { markSeen(i.raw); if (sst.unread[i.id]) socialAct(i.raw, "read").catch(() => {}); }
  };
  const listTitle = view !== "inbox" ? "" : ch === "all" ? "Alle kanaler" : CH[ch].name;
  const whoTitle = who === "all" ? "" : who === "none" ? " · ikke tildelt" : " · " + PEOPLE[who].name;

  return (
    <>
      <Head>
        <title>{totalWaiting ? `(${totalWaiting}) ` : ""}Amaroq Inbox</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <div className={"shell" + (sel || view !== "inbox" ? " has-sel" : "")}>
        <div className={"scrim" + (drawer ? " on" : "")} onClick={() => setDrawer(false)} aria-hidden="true" />
        <nav className={"nav" + (drawer ? " on" : "")} aria-label="Kanaler" onClick={(e) => { if (e.target.closest("button")) setDrawer(false); }}>
          <div className="brand"><span className="mark">A</span>Amaroq Inbox</div>
          <div className="navgroup">
            <div className="eyebrow">Indbakke</div>
            <button className={"navitem strong" + (ch === "all" && who === "all" && view === "inbox" ? " on" : "")} onClick={() => { setCh("all"); setWho("all"); setView("inbox"); }}>
              <span>Alle kanaler</span><span className="n acc">{totalWaiting}</span>
            </button>
            {Object.entries(CH).map(([k, c]) => (
              <button key={k} className={"navitem" + (ch === k && view === "inbox" ? " on" : "")} onClick={() => { setCh(k); setView("inbox"); }}>
                <span className="row"><Badge ch={k} />{c.name}</span><span className="n">{waitingOf((i) => i.ch === k)}</span>
              </button>
            ))}
          </div>
          <div className="navgroup">
            <div className="eyebrow">Ubesvarede pr. person</div>
            {Object.entries(PEOPLE).map(([k, p]) => (
              <button key={k} className={"navitem" + (who === k && view === "inbox" ? " on" : "")} onClick={() => { setWho(who === k ? "all" : k); setView("inbox"); }}>
                <span className="row"><Avatar who={k} />{p.name}</span><span className="n">{waitingOf((i) => i.assignee === k)}</span>
              </button>
            ))}
            <button className={"navitem mut" + (who === "none" && view === "inbox" ? " on" : "")} onClick={() => { setWho(who === "none" ? "all" : "none"); setView("inbox"); }}>
              <span>Ikke tildelt</span><span className="n">{waitingOf((i) => !i.assignee)}</span>
            </button>
          </div>
          <div className="navfoot">
            <button className={"navlink" + (view === "kb" ? " on" : "")} onClick={() => { setView("kb"); setSel(null); }}>Vidensbase</button>
            <button className={"navlink" + (view === "settings" ? " on" : "")} onClick={() => { setView("settings"); setSel(null); }}>Indstillinger</button>
            <button className="navlink" onClick={() => signOut()}>Log ud<span className="acct">{session.user?.email}</span></button>
          </div>
        </nav>

        <section className="list" aria-label="Beskeder">
          {HUB && session.user?.email && session.user.email.toLowerCase() !== HUB && (
            <div className="wrongacct">
              Du er logget ind som <b>{session.user.email}</b>. Appen skal bruges med <b>{HUB}</b>, ellers ser du ikke de rigtige mails, og tildelinger gemmes det forkerte sted.
              <button className="primary" onClick={() => signOut({ callbackUrl: "/" })}>Log ud og skift konto</button>
            </div>
          )}
          <div className="mbar">
            <button className="iconbtn" onClick={() => setDrawer(true)} aria-label="Åbn menu"><span className="burger" aria-hidden="true" /></button>
            <div className="brand"><span className="mark">A</span>Amaroq Inbox</div>
            {totalWaiting > 0 && <span className="mcount" aria-label={`${totalWaiting} ubesvarede`}>{totalWaiting}</span>}
          </div>
          <div className="listhead">
            <div className="mchips" role="group" aria-label="Kanal">
              {who !== "all" && <button className="mchip on who" onClick={() => setWho("all")} aria-label="Fjern personfilter">{who === "none" ? "Ikke tildelt" : PEOPLE[who].name} ✕</button>}
              <button className="mchip" aria-pressed={ch === "all"} onClick={() => setCh("all")}>Alle<b>{totalWaiting}</b></button>
              {Object.keys(CH).map((k) => (
                <button key={k} className="mchip" aria-pressed={ch === k} onClick={() => setCh(k)}><Badge ch={k} small />{k === "de" ? "Øvrige" : CH[k].name}<b>{waitingOf((i) => i.ch === k)}</b></button>
              ))}
            </div>
            <div className="titlerow"><h1>{listTitle || "Alle kanaler"}{whoTitle}</h1><span className="meta">{visible.filter((i) => i.waiting).length} ubesvarede</span></div>
            <label className="search"><span className="sr">Søg</span><input type="search" placeholder="Søg i navn, ordrenr. eller emne" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <div className="pills">
              {[["waiting", "Ubesvarede"], ["mine", "Mine"], ["all", "Alle"]].map(([k, l]) => (
                <button key={k} className="pill" aria-pressed={status === k} onClick={() => setStatus(k)} title={k === "mine" && !signer ? "Vælg først, hvem du svarer som, i svarfeltet" : undefined}>{l}</button>
              ))}
              <span className="grow" />
              <button className="pill ghost" onClick={reload} disabled={mailState.loading} aria-label="Opdater">{mailState.loading ? "Henter…" : "Opdater"}</button>
            </div>
          </div>
          <div className="items">
            {mailState.error && <div className="empty">Kunne ikke hente mails: {mailState.error}</div>}
            {social.error && <div className="empty small">SoMe kunne ikke hentes: {social.error}</div>}
            {!items.length && mailState.loading ? <div className="empty"><span className="spin" />Henter…</div>
              : !visible.length ? <div className="empty">{status === "mine" && !signer ? "Vælg, hvem du svarer som, i svarfeltet, så vises dine her." : status === "all" ? "Ingen samtaler her." : "Ingen ubesvarede her."}</div>
              : visible.map((i) => (
                <button key={i.key} className={"item" + (sel === i.key ? " sel" : "") + (i.unread ? " unread" : "")} onClick={() => open(i)}>
                  <div className="l1"><Badge ch={i.ch} small /><span className="from">{i.from}</span><span className="date">{fmtDate(i.date)}</span></div>
                  <div className="sum">{i.summary || i.snippet || "(ingen tekst)"}</div>
                  <div className="l3">
                    <Avatar who={i.assignee} size={16} />
                    <span>{i.assignee ? PEOPLE[i.assignee].name : "Ikke tildelt"}</span>
                    {!i.waiting && <span className="tagline">· {i.done ? "Intet svar nødvendigt" : "Besvaret"}</span>}
                    {drafts[i.key === "m:" + i.id ? i.id : i.key]?.draft && <span className="tagline">· Kladde</span>}
                    {i.count > 1 && <span className="tagline">· {i.count} mails</span>}
                  </div>
                </button>
              ))}
          </div>
        </section>

        <main className="main">
          {view === "kb" || view === "settings" ? <Settings focus={view} onBack={() => setView("inbox")} />
            : !cur ? <div className="blank">Vælg en samtale til venstre.</div>
            : cur.kind === "mail"
              ? <MailThread key={cur.key} item={cur} draft={drafts[cur.id]} updateDraft={(p) => updateDraft(cur.id, p)} onBack={() => setSel(null)}
                  onSent={() => patchThread(cur.id, { fromUs: true, unread: false })} onArchived={() => removeThread(cur.id)}
                  onPatch={(p) => patchThread(cur.id, p)} />
              : <SocialThread key={cur.key} item={cur} draft={drafts[cur.key]} updateDraft={(p) => updateDraft(cur.key, p)} onBack={() => setSel(null)}
                  act={(action, extra) => socialAct(cur.raw, action, extra)} onUnread={() => unsee(cur.raw)} />}
        </main>
      </div>
    </>
  );
}

/* ---------- Fælles dele af en samtale ---------- */
function ThreadHead({ ch, via, subject, subjectOrig, langLabel, who, children }) {
  return (
    <div className="thead">
      <div className="tinfo">
        <div className="via"><Badge ch={ch} />{via}</div>
        <h2>{subject}</h2>
        {subjectOrig && <div className="orig">Original emne ({langLabel}): {subjectOrig}</div>}
        <div className="who">{who}</div>
      </div>
      <div className="tacts">{children}</div>
    </div>
  );
}

function AssignSelect({ value, onChange, busy }) {
  return (
    <label className="assign">Tildelt
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={busy}>
        <option value="">Ikke tildelt</option>
        {Object.entries(PEOPLE).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}
      </select>
    </label>
  );
}

// Tidligere beskeder som sammenfoldede rækker
function Row({ name, short, date, children, ours }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={"mrow" + (ours ? " ours" : "")}>
      <button className="mrowh" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="rt"><b>{name}</b> · {short}</span><span className="rd">{date}</span>
      </button>
      {open && <div className="mrowb">{children}</div>}
    </div>
  );
}

// Besked på dansk med originalen bag "Vis original"
function Translated({ text, da, lang, langLabel, autoTranslate }) {
  const [tr, setTr] = useState(null);
  const isDa = lang === "da" || (!lang && !da && !autoTranslate);
  useEffect(() => {
    if (!autoTranslate || da || !text || lang === "da") return;
    let live = true;
    api("/api/translate", { body: { text } }).then((r) => live && setTr(r)).catch(() => live && setTr({ error: true }));
    return () => { live = false; };
  }, [autoTranslate, da, text, lang]);
  const daText = da || tr?.da || "";
  const l = langLabel || tr?.language_name_da || "";
  const same = tr && (tr.language === "da");
  if (isDa || same || !daText) {
    return <>
      {!isDa && !same && autoTranslate && !tr && <div className="small mut"><span className="spin" />Oversætter…</div>}
      <p className="body">{text}</p>
    </>;
  }
  return (
    <>
      <p className="body">{daText}</p>
      <details className="original"><summary>Vis original{l ? ` (${l})` : ""}</summary><p className="body">{text}</p></details>
    </>
  );
}

/* ---------- Mail ---------- */
function loadOverviews() { return store("amq-overview", {}); }
function saveOverview(id, v) {
  const all = loadOverviews(); all[id] = v;
  const keys = Object.keys(all); if (keys.length > 200) keys.slice(0, keys.length - 200).forEach((k) => delete all[k]);
  keep("amq-overview", all);
}

function MailThread({ item, draft, updateDraft, onBack, onSent, onArchived, onPatch }) {
  const id = item.id;
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const [orders, setOrders] = useState({ loading: true });
  const [ov, setOv] = useState(null);
  const [ovState, setOvState] = useState("idle");
  const [busy, setBusy] = useState(null);
  const [actErr, setActErr] = useState(null);
  const lastId = t?.messages?.[t.messages.length - 1]?.id || "";

  const makeOverview = useCallback(async () => {
    setOvState("loading");
    try { const v = await api("/api/summary", { body: { threadId: id } }); setOv(v); saveOverview(id, v); setOvState("idle"); }
    catch (e) { setOvState("error:" + e.message); }
  }, [id]);
  useEffect(() => {
    if (!lastId) return;
    const c = loadOverviews()[id];
    if (c && c.lastMessageId === lastId && c.messages && "latest_da" in c) setOv(c); else makeOverview();
  }, [id, lastId, makeOverview]);
  useEffect(() => {
    let live = true;
    api(`/api/thread?id=${id}`).then((d) => live && setT(d)).catch((e) => live && setErr(e.message));
    api(`/api/orders?id=${id}`).then((d) => live && setOrders(d)).catch((e) => live && setOrders({ error: e.message }));
    return () => { live = false; };
  }, [id]);

  const act = async (action) => {
    setBusy(action); setActErr(null);
    try {
      await api("/api/thread-action", { body: { threadId: id, action } });
      if (action === "archive") return onArchived();
      const unread = action === "unread"; setT((x) => ({ ...x, unread })); onPatch({ unread });
    } catch (e) { setActErr(e.message); }
    setBusy(null);
  };
  const assign = async (w) => {
    setBusy("assign"); setActErr(null);
    try { await api("/api/assign", { body: { threadId: id, who: w } }); onPatch({ assignee: w }); }
    catch (e) { setActErr(e.message); }
    setBusy(null);
  };

  if (err) return <div className="pad"><button className="back" onClick={onBack}><span aria-hidden="true">‹</span> Indbakke</button><p>Kunne ikke åbne samtalen: {err}</p></div>;
  if (!t) return <div className="pad"><span className="spin" />Henter samtalen…</div>;

  const msgs = t.messages;
  const latestCust = [...msgs].reverse().find((m) => !m.ours);
  const featured = latestCust && msgs.indexOf(latestCust) >= msgs.length - 2 ? latestCust : msgs[msgs.length - 1];
  const older = msgs.filter((m) => m !== featured);
  const lang = ov?.language || draft?.language || "";
  const langLabel = langName(lang, ov?.language_name_da || draft?.language_name_da);
  const showOrigSubj = ov?.subject_da && lang && lang !== "da" && clean1(ov.subject_da) !== clean1(t.subject);

  return (
    <div className="thread">
      <button className="back" onClick={onBack}><span aria-hidden="true">‹</span> Indbakke</button>
      <ThreadHead ch={t.mailbox} via={`contact@amaroq-glamping.nl · via ${CH[t.mailbox]?.via || ""}`}
        subject={(showOrigSubj ? ov.subject_da : t.subject) || "(intet emne)"} subjectOrig={showOrigSubj ? t.subject : ""} langLabel={langLabel}
        who={`${t.customer.name || t.customer.email} · ${t.customer.email}`}>
        <AssignSelect value={item.assignee} onChange={assign} busy={busy === "assign"} />
        <button className="btn" onClick={() => act(t.unread ? "read" : "unread")} disabled={!!busy}>{t.unread ? "Marker læst" : "Marker ulæst"}</button>
      </ThreadHead>
      {actErr && <div className="alert">Det lykkedes ikke: {actErr}</div>}

      <div className="tbody">
        <div className="tcol">
          {older.map((m) => (
            <Row key={m.id} ours={m.ours} name={m.ours ? "Amaroq" : (m.from.name || m.from.email)} short={ov?.messages?.[m.id] || clean1(m.clean || m.body).slice(0, 90)} date={fmtDate(m.date)}>
              <Translated text={m.clean || m.body} lang={m.ours ? "da" : lang} langLabel={langLabel} autoTranslate={!m.ours && lang && lang !== "da"} />
              {m.attachments.length > 0 && <div className="small mut">Vedhæftet: {m.attachments.join(", ")}</div>}
            </Row>
          ))}
          {featured && (
            <article className="card msg">
              <div className="msgh">
                <span className="row"><b>{featured.ours ? "Amaroq" : (featured.from.name || featured.from.email)}</b>
                  {!featured.ours && lang && lang !== "da" && (ov?.latest_da || "") && <span className="chip">Oversat fra {langLabel}</span>}</span>
                <span className="mut">{fmtDate(featured.date)}</span>
              </div>
              <Translated text={featured.clean || featured.body} lang={featured.ours ? "da" : lang} langLabel={langLabel}
                da={!featured.ours && ov?.latest_id === featured.id ? ov.latest_da : ""}
                autoTranslate={!featured.ours && !!ov && !(ov.latest_id === featured.id && ov.latest_da) && !!lang && lang !== "da"} />
              {featured.attachments.length > 0 && <div className="small mut">Vedhæftet: {featured.attachments.join(", ")}</div>}
            </article>
          )}
          <div className="resume">
            <div className="eyebrow acc">Resumé på dansk {ovState === "loading" && <span className="spin" />}</div>
            {ov ? <p>{ov.summary}</p> : ovState === "loading" ? <p className="mut">Claude læser tråden…</p> : ovState.startsWith("error") ? <p className="mut">Resuméet kunne ikke laves.</p> : null}
            {ov?.todo?.length > 0 && <ul>{ov.todo.map((x, k) => <li key={k}>{x}</li>)}</ul>}
            <button className="linkbtn small" onClick={makeOverview} disabled={ovState === "loading"}>Lav resumé igen</button>
          </div>
          <Composer kind="mail" t={t} item={item} draft={draft} updateDraft={updateDraft} onSent={onSent} onNoReply={() => act("archive")} lastId={lastId}
            fallbackLang={lang} fallbackLangName={langLabel} />
        </div>
        <aside className="tside" aria-label="Kundeinfo">
          <Orders orders={orders} />
          <AddFact />
        </aside>
      </div>
    </div>
  );
}

function Orders({ orders }) {
  if (orders.loading) return <div className="card side"><div className="eyebrow">Shopify-ordre</div><div className="small"><span className="spin" />Slår op i Shopify…</div></div>;
  if (orders.notConfigured) return <div className="card side"><div className="eyebrow">Shopify-ordre</div><div className="small mut">Shopify er ikke forbundet.</div></div>;
  if (orders.error) return <div className="card side"><div className="eyebrow">Shopify-ordre</div><div className="small mut">Shopify svarede ikke: {orders.error}</div></div>;
  if (!orders.orders?.length) return <div className="card side"><div className="eyebrow">Shopify-ordre</div><div className="small mut">Ingen ordrer på denne e-mail i {orders.searched?.join(", ") || "butikkerne"}.</div></div>;
  return orders.orders.map((o) => {
    const ful = FUL[o.displayFulfillmentStatus] || o.displayFulfillmentStatus;
    const tracks = o.fulfillments.flatMap((f) => f.trackingInfo.filter((x) => x.number || x.url).map((x) => ({ ...x, f })));
    return (
      <div key={o.id} className="side-pair">
        <div className="card side">
          <div className="eyebrow">Shopify-ordre · {o.store}</div>
          <div className="row between"><b>{o.name}</b><span className={"status " + (o.displayFulfillmentStatus === "FULFILLED" ? "ok" : "wait")}>{o.cancelledAt ? "Annulleret" : ful}</span></div>
          <div className="small">{o.lineItems.nodes.map((l, i) => <div key={i}>{l.quantity}× {l.title}{l.variantTitle ? " · " + l.variantTitle : ""}</div>)}</div>
          <div className="small mut">{o.currentTotalPriceSet.shopMoney.amount} {o.currentTotalPriceSet.shopMoney.currencyCode} · {FIN[o.displayFinancialStatus] || o.displayFinancialStatus}</div>
          <div className="small mut">Bestilt {new Date(o.createdAt).toLocaleDateString("da-DK")}</div>
          {safeUrl(o.adminUrl) && <a className="small strong" href={o.adminUrl} target="_blank" rel="noopener noreferrer">Åbn i Shopify</a>}
        </div>
        <div className="card side">
          <div className="eyebrow">Tracking</div>
          {!tracks.length ? <div className="small mut">{o.fulfillments.length ? "Afsendt, men uden trackingnummer" : "Intet trackingnummer endnu"}</div>
            : tracks.map((x, j) => (
              <div key={j} className="small">
                {x.company || "Track"}: {safeUrl(x.url) ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.number || "følg pakken"} ↗</a> : x.number}
                <div className="mut">Afsendt {new Date(x.f.createdAt).toLocaleDateString("da-DK")}{x.f.deliveredAt ? ` · leveret ${new Date(x.f.deliveredAt).toLocaleDateString("da-DK")}` : ""}</div>
              </div>
            ))}
        </div>
      </div>
    );
  });
}

/* ---------- Svarfelt: to bokse, der holder hinanden opdateret ---------- */
function Composer({ kind, t, item, draft, updateDraft, onSent, onNoReply, lastId, fallbackLang, fallbackLangName, social }) {
  const [signer, setSigner] = useSigner();
  const [busy, setBusy] = useState(null);
  const [status, setStatus] = useState(null);
  const [instr, setInstr] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [syncing, setSyncing] = useState(null);
  const [showSig, setShowSig] = useState(false);
  const [pane, setPane] = useState("da"); // mobil: én boks ad gangen
  const d = draft || {};
  const dRef = useRef(d); dRef.current = d;
  const lang = d.language || fallbackLang || "";
  const lname = langName(lang, d.language_name_da || fallbackLangName);
  const timer = useRef(null);
  const seq = useRef(0);

  const generate = async ({ instruction = "", guide = "", auto = false } = {}) => {
    setBusy("gen"); setStatus(null);
    try {
      const url = kind === "mail" ? "/api/draft" : "/api/social/draft";
      const body = kind === "mail"
        ? { threadId: t.id, instruction, currentDraft: instruction ? d.draft || "" : "", guide, signer }
        : { id: item.id, platform: item.raw.platform, instruction, currentDraft: instruction ? d.draft || "" : "", guide, signer };
      const v = await api(url, { body });
      updateDraft({ ...v, signer, autoFor: lastId, edited: false });
      setInstr("");
      setStatus({ text: auto ? "Claude har skrevet en kladde." : "Ny kladde klar." });
    } catch (e) { setStatus({ text: "Kladden kunne ikke laves: " + e.message }); }
    setBusy(null);
  };
  // Automatisk kladde én gang pr. ny kundebesked – aldrig oven i noget, der er rettet i.
  const autoRef = useRef("");
  useEffect(() => {
    if (!lastId || autoRef.current === lastId) return;
    if (kind === "mail") { const last = t.messages[t.messages.length - 1]; if (!last || last.ours) return; }
    else { if (item.raw.done || item.raw.fromUs || !social?.lastCustomerIsLast) return; }
    if (d.draft && (d.autoFor === lastId || d.edited || !d.autoFor)) return;
    autoRef.current = lastId;
    generate({ auto: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, social?.lastCustomerIsLast]);

  // Ret i én boks → den anden oversættes automatisk efter en kort pause
  const base = useRef(null); // begge tekster, som de så ud før en igangværende rettelse
  const edit = (side, value) => {
    if (!base.current) base.current = { draft: dRef.current.draft || "", draft_da: dRef.current.draft_da || "" };
    const patch = side === "orig" ? { draft: value } : { draft_da: value };
    updateDraft({ ...patch, edited: true });
    clearTimeout(timer.current);
    const my = ++seq.current;
    timer.current = setTimeout(async () => {
      const cur = dRef.current;
      const b = base.current || {}; base.current = null;
      const text = side === "orig" ? cur.draft : cur.draft_da;
      if (!text || !text.trim()) return;
      setSyncing(side === "orig" ? "da" : "orig");
      try {
        if (side === "orig") {
          const r = await api("/api/translate", { body: { text } });
          if (my === seq.current) updateDraft({ draft_da: r.da });
        } else {
          const to = lang || "da";
          if (to === "da") { if (my === seq.current) updateDraft({ draft: text }); }
          else { const r = await api("/api/translate", { body: { text, to, current: b.draft || cur.draft || "", prevDa: b.draft_da || "" } }); if (my === seq.current) updateDraft({ draft: r.text }); }
        }
      } catch { setStatus({ text: "Oversættelsen fejlede. Prøv at rette igen." }); }
      if (my === seq.current) setSyncing(null);
    }, 1200);
  };

  const send = async (mode) => {
    setConfirm(null); setBusy(mode); setStatus(null);
    try {
      const r = await api("/api/send", { body: { threadId: t.id, body: d.draft, mode, signer, lang } });
      if (mode === "send") {
        updateDraft(null); onSent();
        setStatus({ ok: true, text: `Sendt fra ${r.from} til ${r.to}.` + (r.fallback ? " (Adressen var ikke bekræftet i Gmail, så den gik fra hovedadressen.)" : "") });
      } else setStatus({ ok: true, text: `${r.updated ? "Kladden i Gmail er opdateret" : "Kladde gemt i Gmail"}, fra ${r.from}.` });
    } catch (e) { setStatus({ text: (mode === "send" ? "Svaret blev ikke sendt: " : "Kladden blev ikke gemt: ") + e.message }); }
    setBusy(null);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(d.draft || ""); setStatus({ ok: true, text: "Kopieret. Indsæt svaret i Meta Business Suite." }); } catch {} };

  const sendLabel = lang && lang !== "da" ? `Send på ${lname}` : "Send svar";
  return (
    <section className="composer" aria-label="Svar">
      <div className="comphead">
        <div className="seg" role="radiogroup" aria-label="Send som">
          {Object.entries(PEOPLE).map(([k, p]) => (
            <button key={k} role="radio" aria-checked={signer === k} className={signer === k ? "on" : ""} onClick={() => setSigner(k)}>{p.name}</button>
          ))}
        </div>
        <span className="mut small">{busy === "gen" ? <><span className="spin" />Claude skriver…</> : !signer ? "Vælg, hvem du svarer som" : d.draft ? "AI-kladde" : ""}</span>
      </div>
      {d.needs_attention?.length > 0 && <div className="attn"><b>Tjek før du sender:</b>{d.needs_attention.map((x, i) => <div key={i}>{x}</div>)}</div>}
      <div className="panetabs" role="tablist" aria-label="Vis tekst">
        <button role="tab" aria-selected={pane === "da"} onClick={() => setPane("da")}>Dansk</button>
        <button role="tab" aria-selected={pane === "orig"} onClick={() => setPane("orig")}>{lang && lang !== "da" && lname ? lname[0].toUpperCase() + lname.slice(1) + " (kunden)" : "Til kunden"}</button>
      </div>
      <div className="boxes" data-pane={pane}>
        <label className="box">
          <span className="boxh"><span className="eyebrow dark">Kunden modtager</span>{lang && <span className="lang">{(lname || lang).toUpperCase()}</span>}</span>
          <textarea value={d.draft || ""} placeholder={busy === "gen" ? "Claude skriver…" : "Tryk “Ny kladde”, eller skriv selv."} onChange={(e) => edit("orig", e.target.value)} />
          {syncing === "orig" && <span className="sync"><span className="spin" />Opdaterer…</span>}
        </label>
        <label className="box da">
          <span className="boxh"><span className="eyebrow acc">Dansk oversættelse</span><span className="lang da">DANSK</span></span>
          <textarea value={d.draft_da || ""} placeholder="Den danske version kommer her." onChange={(e) => edit("da", e.target.value)} />
          {syncing === "da" && <span className="sync"><span className="spin" />Opdaterer…</span>}
        </label>
      </div>
      <div className="hint">Ret i den ene boks, så opdateres den anden automatisk.{kind === "mail" && <> · <button className="linkbtn" onClick={() => setShowSig(!showSig)}>{showSig ? "Skjul signatur" : "Vis signatur"}</button></>}</div>
      {showSig && kind === "mail" && <SigPreview mailbox={t.mailbox} signer={signer} lang={lang} />}
      <div className="compfoot">
        <label className="instr"><span className="sr">Instruks til kladden</span>
          <input value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Instruks til ny kladde, fx ”nævn trackingnummer”"
            onKeyDown={(e) => { if (e.key === "Enter" && instr.trim() && !busy) generate({ guide: instr.trim() }); }} />
        </label>
        {d.draft && instr.trim() && <button className="btn" onClick={() => generate({ instruction: instr.trim() })} disabled={!!busy}>Ret kladden</button>}
        <button className="btn" onClick={() => generate({ guide: instr.trim() })} disabled={!!busy}>{busy === "gen" ? "Skriver…" : "Ny kladde"}</button>
        <button className="btn" onClick={onNoReply} disabled={!!busy}>Intet svar nødvendigt</button>
        {kind === "mail"
          ? <button className="primary" onClick={() => setConfirm("send")} disabled={!d.draft || !signer || !!busy}>{busy === "send" ? "Sender…" : sendLabel}</button>
          : <><a className="btn" href={META_INBOX} target="_blank" rel="noopener noreferrer">Åbn i Meta</a><button className="primary" onClick={copy} disabled={!d.draft}>Kopiér svar</button></>}
      </div>
      {kind === "mail" && d.draft && signer && !confirm && (
        <div className="compmeta">Sendes fra {FROM[t.mailbox]} som {PEOPLE[signer].name} · <button className="linkbtn" onClick={() => setConfirm("draft")} disabled={!!busy}>Gem som kladde i Gmail</button></div>
      )}
      {confirm && (
        <div className="confirm">
          <b>{confirm === "send" ? "Send svaret nu?" : "Gem som kladde i Gmail?"}</b>
          <div className="small">Til: {t.customer.email} · Fra: {PEOPLE[signer]?.name} | Amaroq Glamping &lt;{FROM[t.mailbox]}&gt; · I tråden “{t.subject}”</div>
          <div className="row gap">
            <button className="primary" onClick={() => send(confirm)}>{confirm === "send" ? "Ja, send" : "Ja, gem kladde"}</button>
            <button className="btn" onClick={() => setConfirm(null)}>Fortryd</button>
          </div>
        </div>
      )}
      {status && <div className={"statusline" + (status.ok ? " ok" : "")}>{status.text}</div>}
    </section>
  );
}

function SigPreview({ mailbox, signer, lang }) {
  const [sig, setSig] = useState(null);
  useEffect(() => {
    let live = true; setSig(null);
    api(`/api/signature?mailbox=${mailbox}&signer=${signer}&lang=${lang || ""}`).then((d) => live && setSig(d)).catch((e) => live && setSig({ error: e.message }));
    return () => { live = false; };
  }, [mailbox, signer, lang]);
  return (
    <div className="sigp">
      {sig?.error ? <div className="small">Kunne ikke hente signaturen: {sig.error}</div>
        : !sig ? <div className="small"><span className="spin" />Henter…</div>
        : <iframe title="Signatur" sandbox="" srcDoc={`<body style="margin:8px;background:#fff">${sig.html}</body>`} />}
    </div>
  );
}

const REASONS = {
  no_scope: "Appen skal have en ekstra tilladelse for at kunne gemme. Log ind igen, og godkend.",
  no_session: "Log ind igen.",
  error: "Gmail svarede ikke. Prøv igen om lidt.",
};

function AddFact() {
  const [open, setOpen] = useState(false);
  const [fact, setFact] = useState("");
  const [st, setSt] = useState(null);
  const add = async () => {
    if (!fact.trim()) return;
    setSt({ busy: true });
    try { await api("/api/settings", { body: { fact } }); setFact(""); setSt({ ok: true, text: "Tilføjet. Claude bruger det fra næste kladde." }); }
    catch (e) { setSt({ text: REASONS[e.reason] || "Kunne ikke gemme: " + e.message }); }
  };
  if (!open) return <button className="dashed" onClick={() => setOpen(true)}>+ Føj til vidensbase</button>;
  return (
    <div className="card side">
      <div className="eyebrow">Ny viden til Claude</div>
      <textarea rows={3} value={fact} onChange={(e) => setFact(e.target.value)} placeholder="Fx “Reservestænger til Medium koster 399 kr.”" />
      <div className="row gap">
        <button className="primary" onClick={add} disabled={!fact.trim() || st?.busy}>{st?.busy ? "Gemmer…" : "Tilføj"}</button>
        <button className="btn" onClick={() => { setOpen(false); setSt(null); }}>Luk</button>
      </div>
      {st?.text && <div className={"statusline" + (st.ok ? " ok" : "")}>{st.text}</div>}
    </div>
  );
}

/* ---------- Instagram & Facebook ---------- */
function windowLeft(iso) { if (!iso) return null; return new Date(iso).getTime() + 24 * 3600 * 1000 - Date.now(); }
function fmtLeft(ms) {
  if (ms == null) return "";
  if (ms <= 0) return "24-timers vinduet er lukket";
  return `${Math.floor(ms / 3600000)} t ${Math.floor((ms % 3600000) / 60000)} min tilbage til at svare`;
}

function SocialThread({ item, draft, updateDraft, onBack, act, onUnread }) {
  const c = item.raw;
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [actErr, setActErr] = useState(null);
  useEffect(() => {
    let live = true;
    api(`/api/social/conversation?id=${encodeURIComponent(c.id)}`).then((d) => live && setT(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [c.id]);
  const run = async (action, extra) => {
    setBusy(action); setActErr(null);
    try { await act(action, extra); if (action === "unread") onUnread(); if (action === "done") onBack(); }
    catch (e) { setActErr(e.message); }
    setBusy(null);
  };

  if (err) return <div className="pad"><button className="back" onClick={onBack}><span aria-hidden="true">‹</span> Indbakke</button><p>Kunne ikke åbne samtalen: {err}</p></div>;
  if (!t) return <div className="pad"><span className="spin" />Henter samtalen…</div>;
  const name = t.customer.name || c.customer.name || "kunden";
  const msgs = t.messages;
  const last = msgs[msgs.length - 1];
  const featured = [...msgs].reverse().find((m) => !m.ours && (m.text || m.label)) || last;
  const older = msgs.filter((m) => m !== featured);
  const left = windowLeft(t.lastCustomerAt);
  const lang = draft?.language || "";
  const text = (m) => m.text || (m.attachments.length ? "" : m.label || "(tom besked)");

  return (
    <div className="thread">
      <button className="back" onClick={onBack}><span aria-hidden="true">‹</span> Indbakke</button>
      <ThreadHead ch={item.ch} via={`${item.ch === "ig" ? "Instagram @amaroq_glamping" : "Facebook · Amaroq Glamping"}${left != null ? " · " + fmtLeft(left) : ""}`}
        subject={name} who={t.customer.username ? "@" + t.customer.username : ""}>
        <AssignSelect value={item.assignee} onChange={(w) => run("assign", { who: w })} busy={busy === "assign"} />
        <button className="btn" onClick={() => run(item.unread ? "read" : "unread")} disabled={!!busy}>{item.unread ? "Marker læst" : "Marker ulæst"}</button>
        {c.done && <button className="btn" onClick={() => run("undone")} disabled={!!busy}>Fortryd “intet svar”</button>}
      </ThreadHead>
      {actErr && <div className="alert">Det lykkedes ikke: {actErr}</div>}
      <div className="tbody">
        <div className="tcol">
          {older.map((m) => (
            <Row key={m.id} ours={m.ours} name={m.ours ? "Amaroq" : m.from || name} short={clean1(text(m)).slice(0, 90) || "(medie)"} date={fmtDate(m.date)}>
              <Translated text={text(m)} lang={m.ours ? "da" : ""} autoTranslate={!m.ours && !!m.text} />
              <Media m={m} />
            </Row>
          ))}
          {featured && (
            <article className="card msg">
              <div className="msgh"><b>{featured.ours ? "Amaroq" : featured.from || name}</b><span className="mut">{fmtDate(featured.date)}</span></div>
              <Translated text={text(featured)} lang={featured.ours ? "da" : ""} autoTranslate={!featured.ours && !!featured.text} />
              <Media m={featured} />
            </article>
          )}
          {draft?.summary_da && <div className="resume"><div className="eyebrow acc">Resumé på dansk</div><p>{draft.summary_da}</p></div>}
          <Composer kind="social" item={item} draft={draft} updateDraft={updateDraft} lastId={c.updated}
            social={{ lastCustomerIsLast: !!last && !last.ours }} fallbackLang={lang}
            onNoReply={() => run("done")} />
        </div>
        <aside className="tside">
          <div className="card side">
            <div className="eyebrow">Svarvindue</div>
            <div className="small">{left == null ? "Ingen besked fra kunden." : fmtLeft(left)}</div>
            <div className="small mut">Meta tillader svar inden for 24 timer efter kundens seneste besked. Send fra Meta Business Suite.</div>
            <a className="small strong" href={META_INBOX} target="_blank" rel="noopener noreferrer">Åbn Meta-indbakken</a>
          </div>
          <AddFact />
        </aside>
      </div>
    </div>
  );
}

function Media({ m }) {
  return <>
    {safeUrl(m.link) && <a className="small" href={m.link} target="_blank" rel="noopener noreferrer">Åbn story/opslag</a>}
    {m.attachments.map((a, i) => safeUrl(a.url)
      ? (a.image ? <a key={i} href={a.url} target="_blank" rel="noopener noreferrer"><img className="media" src={a.url} alt={a.name} /></a>
        : <a key={i} className="small" href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a>)
      : <div key={i} className="small mut">[{a.name}]</div>)}
  </>;
}

/* ---------- Vidensbase og indstillinger ---------- */
function Settings({ focus, onBack }) {
  const [s, setS] = useState(null);
  const [kb, setKb] = useState(null);
  const [tone, setTone] = useState(null);
  const [st, setSt] = useState({});
  const load = useCallback(() => api("/api/settings").then((v) => { setS(v); setKb((x) => (x === null ? v.kb : x)); setTone((x) => (x === null ? v.tone : x)); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const save = async (key, text) => {
    setSt((x) => ({ ...x, [key]: { busy: true } }));
    try { await api("/api/settings", { body: { key, text } }); setSt((x) => ({ ...x, [key]: { ok: true, text: "Gemt. Claude bruger det fra næste kladde." } })); load(); }
    catch (e) { setSt((x) => ({ ...x, [key]: { text: REASONS[e.reason] || "Kunne ikke gemme: " + e.message } })); }
  };
  const block = (key, title, help, val, setVal, orig) => (
    <section className="card setblock">
      <h3>{title}</h3>
      <p className="small mut">{help}</p>
      <textarea className="kbedit" value={val ?? ""} onChange={(e) => setVal(e.target.value)} readOnly={!s.editable} />
      <div className="row gap">
        <button className="primary" onClick={() => save(key, val)} disabled={!s.editable || st[key]?.busy || val === orig}>{st[key]?.busy ? "Gemmer…" : "Gem"}</button>
        {val !== orig && <button className="btn" onClick={() => setVal(orig)}>Fortryd ændringer</button>}
        {st[key]?.text && <span className={"statusline" + (st[key].ok ? " ok" : "")}>{st[key].text}</span>}
      </div>
    </section>
  );
  return (
    <div className="thread settings">
      <button className="back" onClick={onBack}><span aria-hidden="true">‹</span> Indbakke</button>
      <h2>{focus === "kb" ? "Vidensbase" : "Indstillinger"}</h2>
      {!s ? <p><span className="spin" />Henter…</p> : <>
        {!s.editable && <div className="alert">{REASONS[s.reason] || REASONS.error}</div>}
        {focus === "kb" ? <>
          <p className="mut">Claude læser vidensbasen, hver gang der skrives en kladde. Skriv på dansk.</p>
          {block("kb", "Vidensbase", "Fakta Claude må bruge: priser, levering, retur, produkter.", kb, setKb, s.kb)}
        </> : <>
          {block("tone", "Tone", "Hvordan svarene skal lyde: hilsner, du/Sie, afslutninger.", tone, setTone, s.tone)}
          <section className="card setblock">
            <h3>Afsenderadresser</h3>
            <p>Alle mails samles i contact@amaroq-glamping.nl. Svar sendes automatisk fra den adresse, kunden skrev til: .dk, .se eller .de.</p>
            <h3>Shopify</h3>
            <p>{s.stores.length ? `Forbundne butikker: ${s.stores.join(", ")}.` : "Ingen butikker forbundet."}</p>
            <p className="small mut">Model: {s.model} · Logget ind som {s.user}</p>
          </section>
        </>}
      </>}
    </div>
  );
}
