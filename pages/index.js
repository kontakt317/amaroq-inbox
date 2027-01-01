import { useState, useEffect, useCallback, useRef } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import Head from "next/head";
import { createPortal } from "react-dom";

const MB = { dk: ".dk", se: ".se", de: "Internationale" };
const FROM = { de: "kontakt@amaroq-glamping.de", dk: "kontakt@amaroq-glamping.dk", se: "kontakt@amaroq-glamping.se" };
const LANGS = { da: "dansk", sv: "svensk", de: "tysk", fr: "fransk", en: "engelsk", nl: "hollandsk", it: "italiensk", es: "spansk", no: "norsk", pl: "polsk", fi: "finsk", pt: "portugisisk" };
const FIN = { PAID: "Betalt", PENDING: "Afventer betaling", REFUNDED: "Refunderet", PARTIALLY_REFUNDED: "Delvist refunderet", AUTHORIZED: "Autoriseret", VOIDED: "Annulleret", PARTIALLY_PAID: "Delvist betalt" };
const FUL = { FULFILLED: "Afsendt", UNFULFILLED: "Ikke afsendt", PARTIALLY_FULFILLED: "Delvist afsendt", IN_PROGRESS: "Under behandling", ON_HOLD: "På hold", SCHEDULED: "Planlagt" };
const SW = {
  da: ["og", "jeg", "det", "ikke", "har", "vi", "til", "med", "er", "hej", "tak", "venlig", "hilsen", "telt", "bestilling"],
  sv: ["och", "jag", "inte", "har", "vi", "till", "med", "är", "hej", "tack", "vänliga", "hälsningar", "tält", "beställning"],
  de: ["und", "ich", "nicht", "wir", "mit", "ist", "das", "die", "der", "hallo", "danke", "grüße", "zelt", "bestellung", "freundlichen"],
  fr: ["et", "je", "ne", "pas", "nous", "avec", "est", "le", "la", "bonjour", "merci", "cordialement", "tente", "commande", "vous"],
  en: ["and", "the", "not", "we", "with", "is", "hi", "hello", "thanks", "regards", "tent", "order", "you", "my"],
  nl: ["en", "ik", "niet", "wij", "met", "het", "een", "hallo", "bedankt", "groeten", "bestelling"],
  it: ["non", "con", "il", "buongiorno", "grazie", "saluti", "tenda", "ordine"],
  es: ["y", "con", "el", "hola", "gracias", "saludos", "tienda", "pedido"],
};
function guessLang(text, addr) {
  const w = (text || "").toLowerCase().match(/[a-zäöåæøüéèàçß]+/g) || [];
  let best = "", bs = 0;
  for (const [l, list] of Object.entries(SW)) { let s = 0; for (const x of w) if (list.includes(x)) s++; if (s > bs) { bs = s; best = l; } }
  if (bs >= 2) return best;
  const tld = /\.(\w+)$/.exec(addr || "")?.[1];
  return { dk: "da", se: "sv", de: "de", at: "de", ch: "de", fr: "fr", nl: "nl", it: "it", es: "es" }[tld] || best;
}
function fmtDate(d) {
  const x = new Date(d); if (isNaN(x)) return "";
  return x.toDateString() === new Date().toDateString()
    ? x.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })
    : x.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
function loadDrafts() { try { return JSON.parse(localStorage.getItem("amq-drafts") || "{}"); } catch { return {}; } }
function saveDrafts(d) { try { localStorage.setItem("amq-drafts", JSON.stringify(d)); } catch {} }
const SIGNERS = { claus: "Claus", henrik: "Henrik", jane: "Jane" };
function useSigner() {
  const [v, setV] = useState("");
  useEffect(() => {
    try { setV(localStorage.getItem("amq-signer") || ""); } catch {}
    const f = (e) => setV(e.detail || "");
    window.addEventListener("amq-signer", f);
    return () => window.removeEventListener("amq-signer", f);
  }, []);
  const set = (x) => { try { localStorage.setItem("amq-signer", x); } catch {} window.dispatchEvent(new CustomEvent("amq-signer", { detail: x })); };
  return [v, set];
}
function SignerPick({ value, onChange, light }) {
  return (
    <label className={"signer" + (light ? " light" : "") + (!value ? " need" : "")}>{light ? "" : "Afsender"}
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Hvem svarer">
        <option value="">Vælg…</option>
        {Object.entries(SIGNERS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
      </select>
    </label>
  );
}
function HeaderSigner() {
  const [signer, setSigner] = useSigner();
  return (
    <div className={"hsigner" + (!signer ? " need" : "")} role="group" aria-label="Hvem svarer">
      <span className="hl">Du svarer som</span>
      {Object.entries(SIGNERS).map(([k, n]) => (
        <button key={k} aria-pressed={signer === k} onClick={() => setSigner(k)}>{n}</button>
      ))}
    </div>
  );
}
// Antal SoMe-samtaler, der venter på svar (samme regel som i SoMe-fanen).
function useSocialWaiting() {
  const [n, setN] = useState(null);
  useEffect(() => {
    let live = true;
    const run = async () => {
      try {
        const [d, st] = await Promise.all([api("/api/social/conversations"), api("/api/social/state").catch(() => ({ done: {} }))]);
        if (!d.configured) return live && setN(null);
        const RECENT = 14 * 24 * 3600 * 1000;
        const c = (d.conversations || []).filter((x) => !x.fromUs && st.done?.[x.id] !== x.updated && Date.now() - new Date(x.updated).getTime() < RECENT).length;
        if (live) setN(c);
      } catch {}
    };
    run(); const t = setInterval(run, 120000);
    const f = () => run(); window.addEventListener("amq-social-changed", f);
    return () => { live = false; clearInterval(t); window.removeEventListener("amq-social-changed", f); };
  }, []);
  return n;
}
function SigPreview({ mailbox, signer, lang }) {
  const [open, setOpen] = useState(false);
  const [sig, setSig] = useState(null);
  useEffect(() => {
    if (!open) return;
    let live = true; setSig(null);
    api(`/api/signature?mailbox=${mailbox}&signer=${signer}&lang=${lang || ""}`).then((d) => live && setSig(d)).catch((e) => live && setSig({ error: e.message }));
    return () => { live = false; };
  }, [open, mailbox, signer, lang]);
  return (
    <div className="sigp">
      <button className="linkbtn" onClick={() => setOpen(!open)}>{open ? "Skjul signatur" : "Vis signaturen, der sættes under"}</button>
      {open && !signer && <div className="small" style={{ color: "var(--acc)" }}>Vælg øverst, hvem du svarer som, for at få navnet med i signaturen.</div>}
      {open && (sig?.error ? <div className="small">Kunne ikke hente signaturen: {sig.error}</div>
        : !sig ? <div className="small"><span className="spin" />Henter…</div>
        : <iframe title="Signatur" sandbox="" srcDoc={`<body style="margin:8px;background:#fff">${sig.html}</body>`} />)}
    </div>
  );
}

async function api(url, opts) {
  const r = await fetch(url, opts && opts.body ? { method: "POST", headers: { "Content-Type": "application/json" }, ...opts, body: JSON.stringify(opts.body) } : opts);
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { const e = new Error("Du skal logge ind igen"); e.auth = true; throw e; }
  if (!r.ok) { const e = new Error(d.error || "Noget gik galt"); e.reason = d.reason; throw e; }
  return d;
}

export default function Home() {
  const { data: session, status } = useSession();
  if (status === "loading") return <div className="login"><div><span className="spin" />Indlæser…</div></div>;
  if (!session || session.error) {
    return (
      <div className="login"><div>
        <Head><title>Amaroq kundeservice</title></Head>
        <img src="/logo.png?v=3" alt="Amaroq" style={{ height: 64, marginBottom: 18 }} />
        <h1>Kundeservice</h1>
        <p>Alle indbakker ét sted. Log ind med kontakt@amaroq-glamping.de.</p>
        <button onClick={() => signIn("google")}>Log ind med Google</button>
      </div></div>
    );
  }
  return <Inbox session={session} />;
}

function Inbox({ session }) {
  const [threads, setThreads] = useState([]);
  const [listState, setListState] = useState({ loading: true, error: null, at: null });
  const [mb, setMb] = useState("all");
  const [who, setWho] = useState("all");
  useEffect(() => { try { const v = localStorage.getItem("amq-who-filter"); if (v) setWho(v); } catch {} }, []);
  const pickWho = (w) => { setWho(w); try { localStorage.setItem("amq-who-filter", w); } catch {} };
  const [onlyWaiting, setOnlyWaiting] = useState(true);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const [view, setView] = useState("inbox");
  const [drafts, setDrafts] = useState({});
  const [settings, setSettings] = useState(null);

  useEffect(() => { setDrafts(loadDrafts()); }, []);
  const updateDraft = useCallback((id, patch) => {
    setDrafts((prev) => {
      const next = { ...prev };
      if (patch === null) delete next[id]; else next[id] = { ...(prev[id] || {}), ...patch };
      saveDrafts(next); return next;
    });
  }, []);

  const loadList = useCallback(async () => {
    setListState((s) => ({ ...s, loading: true, error: null }));
    try {
      const d = await api("/api/threads");
      setThreads(d.threads.map((t) => ({ ...t, lang: t.fromUs ? "" : guessLang(t.subject + " " + t.snippet, t.customer.email) })));
      setListState({ loading: false, error: null, at: d.at });
    } catch (e) {
      if (e.auth) return signIn("google");
      setListState({ loading: false, error: e.message, at: null });
    }
  }, []);
  useEffect(() => { loadList(); const t = setInterval(loadList, 120000); return () => clearInterval(t); }, [loadList]);
  const loadSettings = useCallback(() => api("/api/settings").then(setSettings).catch(() => {}), []);
  useEffect(() => { loadSettings(); }, [loadSettings]);

  const socialWaiting = useSocialWaiting();
  const mailWaiting = threads.filter((t) => !t.fromUs).length;
  const okWho = (t, w) => w === "all" || (w === "none" ? !t.assignee : t.assignee === w);
  const count = (k) => threads.filter((t) => (k === "all" || t.mailbox === k) && (!onlyWaiting || !t.fromUs) && okWho(t, who)).length;
  const whoCount = (w) => threads.filter((t) => (mb === "all" || t.mailbox === mb) && (!onlyWaiting || !t.fromUs) && okWho(t, w)).length;
  const ql = q.toLowerCase();
  const visible = threads.filter((t) => (mb === "all" || t.mailbox === mb) && (!onlyWaiting || !t.fromUs) && okWho(t, who) &&
    (!ql || `${t.customer.name} ${t.customer.email} ${t.subject} ${t.snippet}`.toLowerCase().includes(ql)));

  const setAssignee = (id, assignee) => setThreads((ts) => ts.map((t) => (t.id === id ? { ...t, assignee } : t)));
  const markReplied = (id) => setThreads((ts) => ts.map((t) => (t.id === id ? { ...t, fromUs: true, unread: false } : t)));
  const setUnread = (id, unread) => setThreads((ts) => ts.map((t) => (t.id === id ? { ...t, unread } : t)));
  const removeThread = (id) => { setThreads((ts) => ts.filter((t) => t.id !== id)); setSel(null); };

  return (
    <>
      <Head><title>{mailWaiting + (socialWaiting || 0) > 0 ? `(${mailWaiting + (socialWaiting || 0)}) ` : ""}Amaroq kundeservice</title><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
      <header className="top">
        <HeaderSigner />
        <img className="logo" src="/logo.png?v=3" alt="Amaroq" />
        <span className="sp" />
        <button aria-pressed={view === "inbox"} onClick={() => setView("inbox")}>Email{mailWaiting > 0 && <span className="cnt" aria-label={`${mailWaiting} venter på svar`}>{mailWaiting}</span>}</button>
        <button aria-pressed={view === "social"} onClick={() => setView("social")}>SoMe{socialWaiting > 0 && <span className="cnt" aria-label={`${socialWaiting} venter på svar`}>{socialWaiting}</span>}</button>
        <button aria-pressed={view === "set"} onClick={() => setView("set")}>Indstillinger</button>
        <button onClick={() => signOut()} title={session.user?.email}>Log ud</button>
      </header>
      {view === "social" ? <Social /> :
      <div className={"app" + (sel || view === "set" ? " open" : "")}>
        <section className="col list" aria-label="Samtaler">
          <div className="filters">
            <div className="fgroup">
              <div className="flabel">Indbakke</div>
              <div className="mbgrid">
                <button className="chip wide" aria-pressed={mb === "all"} onClick={() => setMb("all")}>Alle indbakker<b>{count("all")}</b></button>
                {Object.entries(MB).map(([k, l]) => (
                  <button key={k} className="chip" aria-pressed={mb === k} onClick={() => setMb(k)} title={k === "de" ? "kontakt@amaroq-glamping.de – Tyskland, Frankrig og .com" : undefined}>{l}<b>{count(k)}</b></button>
                ))}
              </div>
              <div className="chips" style={{ marginTop: 6 }}>
                <button className="chip" aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(true)}>Mangler svar</button>
                <button className="chip" aria-pressed={!onlyWaiting} onClick={() => setOnlyWaiting(false)}>Alle</button>
                <span style={{ flex: 1 }} />
                <button className="chip" onClick={loadList} disabled={listState.loading}>{listState.loading ? "Henter…" : "Opdater"}</button>
              </div>
            </div>
            <div className="fgroup who">
              <div className="flabel">Tildelt til</div>
              <div className="whogrid" role="group" aria-label="Tildelt til">
                <button className="chip pchip wide" aria-pressed={who === "none"} onClick={() => pickWho(who === "none" ? "all" : "none")}>Ikke tildelt<b>{whoCount("none")}</b></button>
                {Object.entries(SIGNERS).map(([k, l]) => (
                  <button key={k} className="chip pchip" aria-pressed={who === k} onClick={() => pickWho(who === k ? "all" : k)}>{l}<b>{whoCount(k)}</b></button>
                ))}
              </div>
              {who !== "all" && <button className="linkbtn small" style={{ marginTop: 4 }} onClick={() => pickWho("all")}>Vis alle</button>}
            </div>
            <div className="row2"><input type="text" placeholder="Søg i navn, emne, tekst" aria-label="Søg" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {listState.at && <div className="small mut" style={{ marginTop: 6 }}>Hentet {new Date(listState.at).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}</div>}
          </div>
          {listState.error ? <div className="empty">Kunne ikke hente mails: {listState.error}</div>
            : !threads.length && listState.loading ? <div className="empty"><span className="spin" />Henter mails…</div>
            : !visible.length ? <div className="empty">{onlyWaiting ? "Alle kunder her har fået svar." : "Ingen samtaler her."}</div>
            : visible.map((t) => (
              <button key={t.id} className={"thr" + (t.unread ? " unread" : "")} aria-current={sel === t.id} onClick={() => { setSel(t.id); setView("inbox"); }}>
                <div className="l1"><span className="nm">{t.customer.name || t.customer.email}</span><span className="dt">{fmtDate(t.date)}</span></div>
                <div className="sub">{t.subject}</div>
                <div className="sn">{t.snippet}</div>
                <div className="tags">
                  {t.fromUs ? <span className="tag done">Besvaret</span> : <span className="tag wait">Venter</span>}
                  {t.assignee && <span className="tag who">{SIGNERS[t.assignee]}</span>}
                  <span className="tag">{MB[t.mailbox]}</span>
                  {t.lang && <span className="tag">{LANGS[t.lang] || t.lang}</span>}
                  {drafts[t.id]?.draft && <span className="tag dr">Udkast</span>}
                  {t.count > 1 && <span className="tag">{t.count} mails</span>}
                </div>
              </button>
            ))}
        </section>

        <section className="col main" aria-label="Samtale">
          {view === "set" ? <Settings settings={settings} reload={loadSettings} onBack={() => setView("inbox")} />
            : sel ? <Thread key={sel} id={sel} draft={drafts[sel]} updateDraft={updateDraft} onBack={() => setSel(null)} onSent={markReplied} onUnread={setUnread} onArchived={removeThread}
              assignee={threads.find((x) => x.id === sel)?.assignee || ""} onAssign={setAssignee} />
            : <div className="wrap"><div className="empty">Vælg en samtale til venstre. Kunder, der venter på svar, står øverst.</div></div>}
        </section>
        <aside className="col side" id="side-slot" aria-label="Kunde og ordrer" />
      </div>}
    </>
  );
}

function Thread({ id, draft, updateDraft, onBack, onSent, onUnread, onArchived, assignee, onAssign }) {
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const [orders, setOrders] = useState({ loading: true });
  const [tr, setTr] = useState({});
  const [open, setOpen] = useState({});
  const [ov, setOv] = useState(null);
  const [ovState, setOvState] = useState("idle");
  const lastId = t?.messages?.[t.messages.length - 1]?.id || "";
  const makeOverview = useCallback(async () => {
    setOvState("loading");
    try { const v = await api("/api/summary", { body: { threadId: id } }); setOv(v); saveOverview(id, v); setOvState("idle"); }
    catch (e) { setOvState("error:" + e.message); }
  }, [id]);
  useEffect(() => {
    if (!lastId) return;
    const cached = loadOverviews()[id];
    if (cached && cached.lastMessageId === lastId && cached.messages) setOv(cached); else makeOverview();
  }, [id, lastId, makeOverview]);

  useEffect(() => {
    let live = true;
    api(`/api/thread?id=${id}`).then((d) => live && setT(d)).catch((e) => live && setErr(e.message));
    api(`/api/orders?id=${id}`).then((d) => live && setOrders(d)).catch((e) => live && setOrders({ error: e.message }));
    return () => { live = false; };
  }, [id]);

  if (err) return <div className="wrap"><button className="back" onClick={onBack}>← Email</button><div className="msg">Kunne ikke åbne samtalen: {err}</div></div>;
  if (!t) return <div className="wrap"><div className="msg"><span className="spin" />Henter samtalen…</div></div>;

  const lang = guessLang(t.messages.filter((m) => !m.ours).map((m) => m.clean).join(" ").slice(0, 3000), t.customer.email);

  const translate = async (m) => {
    setTr((s) => ({ ...s, [m.id]: { loading: true } }));
    try { const d = await api("/api/translate", { body: { text: m.clean || m.body } }); setTr((s) => ({ ...s, [m.id]: { text: d.da } })); }
    catch (e) { setTr((s) => ({ ...s, [m.id]: { error: e.message } })); }
  };

  const side = <SidePanel t={t} orders={orders} />;

  const renderMail = (m) => {
    const full = (m.body || "").trim();
    const st = tr[m.id];
    return (
      <div className="barb">
        <div className="mh"><b>{m.ours ? "Amaroq Glamping" : m.from.name || m.from.email}</b>{!m.ours && <span>{m.from.email}</span>}<span>{new Date(m.date).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div>
        <div className="body">{m.clean || full}</div>
        {m.attachments.length > 0 && <div className="att">Vedhæftet: {m.attachments.join(", ")}</div>}
        {full.length > (m.clean || "").length + 40 && <details><summary>Vis citeret tekst</summary><div className="body">{full}</div></details>}
        {!m.ours && lang !== "da" && !st?.text && (
          <div className="acts"><button onClick={() => translate(m)} disabled={st?.loading}>{st?.loading ? "Oversætter…" : st?.error ? "Prøv igen" : "Oversæt til dansk"}</button></div>
        )}
        {st?.text && <div className="tr"><span>Dansk oversættelse</span>{st.text}</div>}
      </div>
    );
  };

  return (
    <div className="wrap">
      <button className="back" onClick={onBack}>← Email</button>
      <ThreadActions t={t} setT={setT} onUnread={onUnread} onArchived={onArchived} assignee={assignee} onAssign={onAssign} />
      <div className="hd">
        <h2>{t.subject || "(intet emne)"}</h2>
        <div className="meta">
          <span>{t.customer.name || t.customer.email} · {t.customer.email}</span>
          <span className="tag">{MB[t.mailbox]}</span>
          {lang && <span className="tag">{LANGS[lang] || lang}</span>}
        </div>
      </div>
      <div className="side-inline">{side}</div>
      <Overview ov={ov} state={ovState} make={makeOverview} messages={t.messages} open={open} setOpen={setOpen} renderMail={renderMail} />
      <Composer t={t} draft={draft} updateDraft={updateDraft} onSent={onSent} ordersLoading={orders.loading} />
      <PortalSide>{side}</PortalSide>
    </div>
  );
}

function loadOverviews() { try { return JSON.parse(localStorage.getItem("amq-overview") || "{}"); } catch { return {}; } }
function saveOverview(id, v) {
  try {
    const all = loadOverviews(); all[id] = v;
    const keys = Object.keys(all); if (keys.length > 200) keys.slice(0, keys.length - 200).forEach((k) => delete all[k]);
    localStorage.setItem("amq-overview", JSON.stringify(all));
  } catch {}
}

function Overview({ ov, state, make, messages, open, setOpen, renderMail }) {
  return (
    <section className="ov" aria-label="Overblik på dansk">
      <div className="ovh">
        <b>Overblik på dansk</b>
        <span className="sp" />
        <span className="small mut">{state === "loading" ? "Claude læser tråden…" : "Lavet automatisk"}</span>
        <button className="ovbtn" onClick={make} disabled={state === "loading"} aria-label="Lav overblikket igen" title="Lav overblikket igen">↻</button>
      </div>
      {state.startsWith("error") && <div className="small">Overblikket kunne ikke laves: {state.slice(6)}</div>}
      <div style={{ opacity: state === "loading" && ov ? 0.6 : 1 }}>
        {ov ? <p className="ovsum">{ov.summary}</p> : state === "loading" && <p className="ovsum mut"><span className="spin" />Claude skriver et overblik…</p>}
        <div className="ovt">Forløb <span className="mut small" style={{ fontWeight: 400 }}>· klik for at læse mailen</span></div>
        <div className="flow">
          {messages.map((m, i) => {
            const isLast = i === messages.length - 1;
            const expanded = open[m.id] ?? false;
            const short = ov?.messages?.[m.id];
            return (
              <div key={m.id} className={"fl" + (expanded ? " open" : "") + (m.ours ? " ours" : "")}>
                <button className="flh" aria-expanded={expanded} onClick={() => setOpen((o) => ({ ...o, [m.id]: !expanded }))}>
                  <span className="chev" aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                  <span className="fdate">{new Date(m.date).toLocaleDateString("da-DK", { day: "numeric", month: "short" })}</span>
                  <span className={"who2" + (m.ours ? " us" : "")}>{m.ours ? "Amaroq" : (m.from.name || m.from.email).split(" ")[0]}</span>
                  <span className="bsum">{short || (m.clean || m.body || "").replace(/\s+/g, " ").slice(0, 110)}</span>
                  {m.attachments.length > 0 && <span className="mut small" title={m.attachments.join(", ")}>📎</span>}
                  {isLast && <span className="newest">nyeste</span>}
                </button>
                {expanded && renderMail(m)}
              </div>
            );
          })}
        </div>
        {messages.length > 2 && (
          <div className="small" style={{ marginTop: 4 }}>
            <button className="linkbtn" onClick={() => setOpen(Object.fromEntries(messages.map((m) => [m.id, true])))}>Fold alle ud</button>{" · "}
            <button className="linkbtn" onClick={() => setOpen({})}>Fold alle sammen</button>
          </div>
        )}
        {ov?.todo?.length > 0 && <>
          <div className="ovt">Det venter på os</div>
          <ul className="ovtodo">{ov.todo.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </>}
        {ov?.tags?.length > 0 && <div className="tags">{ov.tags.map((x, i) => <span key={i} className={"ovtag " + x.kind}>{x.label}</span>)}</div>}
      </div>
    </section>
  );
}

function ThreadActions({ t, setT, onUnread, onArchived, assignee, onAssign }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const assign = async (w) => {
    setBusy("as-" + w); setErr(null);
    try { await api("/api/assign", { body: { threadId: t.id, who: w } }); onAssign(t.id, w); }
    catch (e) { setErr(e.reason === "no_scope" ? "scope" : e.message); }
    setBusy(null);
  };
  const act = async (action) => {
    setBusy(action); setErr(null);
    try {
      await api("/api/thread-action", { body: { threadId: t.id, action } });
      if (action === "archive") return onArchived(t.id);
      const unread = action === "unread";
      setT({ ...t, unread }); onUnread(t.id, unread);
    } catch (e) { setErr(e.reason === "no_scope" ? "scope" : e.message); }
    setBusy(null);
  };
  return (
    <div className="tacts">
      <button onClick={() => act(t.unread ? "read" : "unread")} disabled={!!busy}>{busy === "read" || busy === "unread" ? "…" : t.unread ? "Markér som læst" : "Markér som ulæst"}</button>
      <button onClick={() => act("archive")} disabled={!!busy} title="Arkiverer tråden i Gmail. Den kommer tilbage, hvis kunden skriver igen.">{busy === "archive" ? "Arkiverer…" : "Intet svar nødvendigt"}</button>
      <span className="assign" role="group" aria-label="Tildel til">
        <span className="small mut">Tildel:</span>
        {Object.entries(SIGNERS).map(([k, n]) => (
          <button key={k} aria-pressed={assignee === k} onClick={() => assign(assignee === k ? "" : k)} disabled={!!busy} title={assignee === k ? "Fjern tildeling" : `Tildel til ${n}`}>{busy === "as-" + k || (busy === "as-" && assignee === k) ? "…" : n}</button>
        ))}
      </span>
      {err === "scope" ? <span className="small">Appen skal have en ny tilladelse. <button className="linkbtn" onClick={() => signIn("google")}>Log ind igen</button></span>
        : err && <span className="small">Det lykkedes ikke: {err}</span>}
    </div>
  );
}

// Viser sidepanelet i højre kolonne på brede skærme.
function PortalSide({ children }) {
  const [el, setEl] = useState(null);
  useEffect(() => { setEl(document.getElementById("side-slot")); }, []);
  if (!el) return null;
  return createPortal(children, el);
}

function SidePanel({ t, orders }) {
  return (
    <>
      <div className="card"><h3>Kunde</h3><div>{t.customer.name || t.customer.email}</div><div className="small mut">{t.customer.email}</div></div>
      <div className="card">
        <h3>Ordrer</h3>
        {orders.loading ? <div className="small"><span className="spin" />Slår op i Shopify…</div>
          : orders.notConfigured ? <div className="small mut">Shopify er ikke forbundet endnu. Se Indstillinger.</div>
          : orders.error ? <div className="small mut">Shopify svarede ikke: {orders.error}</div>
          : !orders.orders.length ? <div className="small mut">Ingen ordrer på denne e-mail i {orders.searched.join(", ") || "butikkerne"}.</div>
          : orders.orders.map((o) => {
            return (
              <div className="ord" key={o.id}>
                <div className="on">{safeUrl(o.adminUrl) ? <a href={o.adminUrl} target="_blank" rel="noopener noreferrer">{o.name}</a> : o.name} <span className="mut small">{o.store} · {new Date(o.createdAt).toLocaleDateString("da-DK")}</span></div>
                <div><span className="pill">{FIN[o.displayFinancialStatus] || o.displayFinancialStatus}</span><span className="pill">{FUL[o.displayFulfillmentStatus] || o.displayFulfillmentStatus}</span>{o.cancelledAt && <span className="pill">Annulleret</span>}</div>
                <div className="small">{o.lineItems.nodes.map((l, i) => <div key={i}>{l.quantity}× {l.title}{l.variantTitle ? " · " + l.variantTitle : ""}</div>)}</div>
                <div className="small mut">{o.currentTotalPriceSet.shopMoney.amount} {o.currentTotalPriceSet.shopMoney.currencyCode}</div>
                {o.fulfillments.map((f, i) => (
                  <div className="small ship" key={i}>
                    Afsendt {new Date(f.createdAt).toLocaleDateString("da-DK")}
                    {f.deliveredAt ? ` · leveret ${new Date(f.deliveredAt).toLocaleDateString("da-DK")}` : f.estimatedDeliveryAt ? ` · forventet ${new Date(f.estimatedDeliveryAt).toLocaleDateString("da-DK")}` : ""}
                    {f.trackingInfo.filter((x) => x.number || x.url).map((x, j) => (
                      <div key={j}>{x.company || "Track"}: {safeUrl(x.url) ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.number || "følg pakken"} ↗</a> : x.number}</div>
                    ))}
                  </div>
                ))}
              </div>
            );
          })}
      </div>
    </>
  );
}

function Composer({ t, draft, updateDraft, onSent, ordersLoading }) {
  const [signer, setSigner] = useSigner();
  const [busy, setBusy] = useState(null);
  const [status, setStatus] = useState(null);
  const [instr, setInstr] = useState("");
  const [confirm, setConfirm] = useState(null);
  const d = draft || {};
  const from = FROM[t.mailbox];
  const last = t.messages[t.messages.length - 1];
  const lastId = last?.id || "";

  const generate = async (instruction, auto) => {
    setBusy("gen"); setStatus(null);
    try {
      const v = await api("/api/draft", { body: { threadId: t.id, instruction, currentDraft: d.draft || "", guide: auto ? "" : d.guide || "", signer } });
      updateDraft(t.id, { ...v, stale: false, signer, autoFor: lastId, edited: false });
      setInstr("");
      setStatus({ text: auto ? "Claude har skrevet et udkast. Læs det igennem, ret til eller skriv om ud fra dine egne instrukser." : "Udkast klar. Læs det igennem, ret til og send." });
    } catch (e) { setStatus({ text: "Udkastet kunne ikke laves: " + e.message }); }
    setBusy(null);
  };
  // Automatisk udkast: én gang pr. ny kundebesked, og aldrig oven i noget, man selv har rettet.
  const autoRef = useRef("");
  useEffect(() => {
    if (!last || last.ours || autoRef.current === lastId) return;
    if (d.draft && (d.autoFor === lastId || d.edited || !d.autoFor)) return;
    autoRef.current = lastId;
    generate("", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId]);
  const retranslate = async () => {
    setBusy("tr");
    try { const r = await api("/api/translate", { body: { text: d.draft } }); updateDraft(t.id, { draft_da: r.da, stale: false }); }
    catch (e) { setStatus({ text: "Oversættelsen fejlede." }); }
    setBusy(null);
  };
  const send = async (mode) => {
    setConfirm(null); setBusy(mode); setStatus(null);
    try {
      const r = await api("/api/send", { body: { threadId: t.id, body: d.draft, mode, signer, lang: d.language || "" } });
      if (mode === "send") {
        updateDraft(t.id, null); onSent(t.id);
        setStatus({ ok: true, text: `Sendt fra ${r.from} til ${r.to}.` + (r.fallback ? " (Adressen var ikke bekræftet i Gmail, så den gik fra hovedadressen.)" : "") });
      } else setStatus({ ok: true, text: `${r.updated ? "Kladden i Gmail er opdateret" : "Kladde gemt i Gmail"}, fra ${r.from}. Den sendes, når du trykker Send svar.` });
    } catch (e) { setStatus({ text: (mode === "send" ? "Svaret blev ikke sendt: " : "Kladden blev ikke gemt: ") + e.message }); }
    setBusy(null);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(d.draft || ""); setStatus({ text: "Svaret er kopieret." }); } catch {} };

  return (
    <section className="comp" aria-label="Svar">
      <div className="bar">
        <b>Svar til {t.customer.name || t.customer.email}</b>
        {d.language_name_da && <span className="small">på {d.language_name_da}</span>}
        <span className="sp" />
        <button className="acc" onClick={() => generate("")} disabled={!!busy}>{busy === "gen" ? "Claude skriver…" : d.draft ? "Skriv nyt udkast" : "Skriv udkast"}</button>
      </div>
      <div className="in">
        <Guide value={d.guide || ""} onChange={(v) => updateDraft(t.id, { guide: v })} onGo={() => generate("")} busy={!!busy} hasDraft={!!d.draft} />
        {d.needs_attention?.length > 0 && <div className="warn"><b>Tjek før du sender:</b>{d.needs_attention.map((x, i) => <div key={i}>{x}</div>)}</div>}
        <div className="two">
          <div>
            <label htmlFor="draft">Svar til kunden{d.language_name_da ? ` (${d.language_name_da})` : ""}</label>
            <textarea id="draft" value={d.draft || ""} placeholder="Tryk “Skriv udkast”, eller skriv selv." onChange={(e) => updateDraft(t.id, { draft: e.target.value, stale: !!d.draft_da, edited: true })} />
          </div>
          <div>
            <label htmlFor="da-draft">Dansk version, så du kan læse med</label>
            <textarea id="da-draft" className="ro" readOnly value={d.draft_da || ""} placeholder="Den danske version kommer her." />
            <div className="ctl">
              <button onClick={retranslate} disabled={!d.draft || !!busy}>{busy === "tr" ? "Oversætter…" : "Opdater dansk version"}</button>
              {d.stale && <span className="small mut">Svaret er ændret siden oversættelsen.</span>}
            </div>
          </div>
        </div>
        <div className="ctl">
          <input type="text" value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Fortæl Claude hvad der skal ændres, fx “kortere” eller “tilbyd gratis ombytning”" />
          <button onClick={() => generate(instr || "Gør det bedre")} disabled={!d.draft || !!busy}>Ret udkastet</button>
        </div>
        <SigPreview mailbox={t.mailbox} signer={signer} lang={d.language} />
        <div className="sendrow">
          <span className="small mut">Sendes fra <b>{from}</b> {signer ? <>af <b>{SIGNERS[signer]}</b></> : <b style={{ color: "var(--acc)" }}>– vælg øverst, hvem du svarer som</b>}</span>
          <span style={{ flex: 1 }} />
          <button onClick={copy} disabled={!d.draft}>Kopiér</button>
          <button onClick={() => setConfirm("draft")} disabled={!d.draft || !signer || !!busy}>Gem som kladde i Gmail</button>
          <button className="pri" onClick={() => setConfirm("send")} disabled={!d.draft || !signer || !!busy}>{busy === "send" ? "Sender…" : "Send svar"}</button>
        </div>
        <AddFact />
        {confirm && (
          <div className="confirm">
            <b>{confirm === "send" ? "Send svaret nu?" : "Gem som kladde i Gmail?"}</b>
            <div className="small">Til: {t.customer.email} · Fra: {SIGNERS[signer]} | Amaroq Glamping &lt;{from}&gt; · I tråden “{t.subject}”</div>
            <div className="ctl">
              <button className="pri" onClick={() => send(confirm)}>{confirm === "send" ? "Ja, send" : "Ja, gem kladde"}</button>
              <button onClick={() => setConfirm(null)}>Fortryd</button>
            </div>
          </div>
        )}
        {status && <div className={"status" + (status.ok ? " okt" : "")}>{status.text}</div>}
      </div>
    </section>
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
    try { await api("/api/settings", { body: { fact } }); setFact(""); setSt({ ok: true, text: "Tilføjet til vidensbasen. Claude bruger det fra næste udkast." }); }
    catch (e) { setSt({ text: REASONS[e.reason] || "Kunne ikke gemme: " + e.message }); }
  };
  if (!open) return <div className="ctl"><button className="linkbtn" onClick={() => setOpen(true)}>+ Tilføj noget til vidensbasen</button></div>;
  return (
    <div className="addfact">
      <label htmlFor="fact">Ny viden til Claude (skriv på dansk, fx “Reservestænger til Medium koster 399 kr.”)</label>
      <div className="ctl" style={{ marginTop: 4 }}>
        <input id="fact" type="text" value={fact} onChange={(e) => setFact(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="pri" onClick={add} disabled={!fact.trim() || st?.busy}>{st?.busy ? "Gemmer…" : "Tilføj"}</button>
        <button onClick={() => { setOpen(false); setSt(null); }}>Luk</button>
      </div>
      {st?.text && <div className={"status" + (st.ok ? " okt" : "")}>{st.text}</div>}
    </div>
  );
}

function Settings({ settings, reload, onBack }) {
  const [kb, setKb] = useState(null);
  const [tone, setTone] = useState(null);
  const [st, setSt] = useState({});
  useEffect(() => { if (settings) { setKb((v) => (v === null ? settings.kb : v)); setTone((v) => (v === null ? settings.tone : v)); } }, [settings]);
  const save = async (key, text) => {
    setSt((s) => ({ ...s, [key]: { busy: true } }));
    try { await api("/api/settings", { body: { key, text } }); setSt((s) => ({ ...s, [key]: { ok: true, text: "Gemt. Claude bruger det fra næste udkast." } })); reload(); }
    catch (e) { setSt((s) => ({ ...s, [key]: { text: REASONS[e.reason] || "Kunne ikke gemme: " + e.message } })); }
  };
  const block = (key, title, help, val, setVal, orig) => (
    <>
      <h3>{title}</h3>
      <p className="small mut">{help}</p>
      <textarea className="kbedit" value={val ?? ""} onChange={(e) => setVal(e.target.value)} readOnly={!settings.editable} />
      <div className="ctl">
        <button className="pri" onClick={() => save(key, val)} disabled={!settings.editable || st[key]?.busy || val === orig}>{st[key]?.busy ? "Gemmer…" : "Gem"}</button>
        {val !== orig && <button onClick={() => setVal(orig)}>Fortryd ændringer</button>}
        {st[key]?.text && <span className={"small" + (st[key].ok ? " okt" : "")}>{st[key].text}</span>}
      </div>
    </>
  );
  return (
    <div className="wrap set">
      <button className="back" onClick={onBack}>← Email</button>
      <h2>Indstillinger</h2>
      <p className="mut">Claude læser vidensbasen og tonen, hver gang den skriver et udkast. Ret direkte her og tryk Gem.</p>
      {!settings ? <p><span className="spin" />Henter…</p> : <>
        {!settings.editable && (
          <div className="warn">
            {REASONS[settings.reason] || REASONS.error} Indtil da kan teksterne ikke redigeres her, men Claude bruger stadig standardteksten.
            {settings.reason === "no_scope" && <div className="ctl"><button className="pri" onClick={() => signIn("google")}>Log ind igen</button></div>}
          </div>
        )}
        {block("kb", "Vidensbase", "Fakta Claude må bruge: priser, levering, retur, produkter. Skriv på dansk.", kb, setKb, settings.kb)}
        {block("tone", "Tone", "Hvordan svarene skal lyde: hilsner, du/Sie, afslutninger.", tone, setTone, settings.tone)}
        <h3>Afsenderadresser</h3>
        <p>Svar sendes automatisk fra den adresse, kunden skrev til: .dk-mails fra kontakt@amaroq-glamping.dk, .se-mails fra kontakt@amaroq-glamping.se og resten fra kontakt@amaroq-glamping.de.</p>
        <h3>Shopify</h3>
        <p>{settings.stores.length ? `Forbundne butikker: ${settings.stores.join(", ")}.` : "Ingen butikker forbundet endnu. Ordreopslag kræver adgangsnøgler i Vercel."}</p>
        <p className="small mut">Teksterne gemmes som arkiverede beskeder i Gmail (emne “[amaroq-inbox] vidensbase” og “[amaroq-inbox] tone”). Hver gemning er en ny version, så tidligere udgaver kan findes igen. Model: {settings.model} · Logget ind som {settings.user}</p>
      </>}
    </div>
  );
}

/* ---------- Instagram & Messenger ---------- */
const PLAT = { instagram: "Instagram", messenger: "Messenger" };
function windowLeft(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() + 24 * 3600 * 1000 - Date.now();
  return ms;
}
function fmtLeft(ms) {
  if (ms == null) return "";
  if (ms <= 0) return "24-timers vinduet er lukket";
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return `${h} t ${m} min tilbage til at svare`;
}

function Social() {
  const [list, setList] = useState({ loading: true });
  const [sel, setSel] = useState(null);
  const [plat, setPlat] = useState("all");
  const [onlyWaiting, setOnlyWaiting] = useState(true);
  const [drafts, setDrafts] = useState({});
  useEffect(() => { try { setDrafts(JSON.parse(localStorage.getItem("amq-social-drafts") || "{}")); } catch {} }, []);
  const updateDraft = useCallback((id, patch) => {
    setDrafts((prev) => {
      const next = { ...prev };
      if (patch === null) delete next[id]; else next[id] = { ...(prev[id] || {}), ...patch };
      try { localStorage.setItem("amq-social-drafts", JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);
  const [st, setSt] = useState({ done: {}, unread: {} });
  const [seen, setSeen] = useState({});
  useEffect(() => { try { setSeen(JSON.parse(localStorage.getItem("amq-social-seen") || "{}")); } catch {} }, []);
  const markSeen = useCallback((c) => {
    setSeen((prev) => { const n = { ...prev, [c.id]: c.updated }; try { localStorage.setItem("amq-social-seen", JSON.stringify(n)); } catch {} return n; });
  }, []);
  const stateAct = useCallback(async (c, action) => {
    const v = await api("/api/social/state", { body: { id: c.id, action, updated: c.updated } });
    setSt(v); window.dispatchEvent(new Event("amq-social-changed")); return v;
  }, []);
  const load = useCallback(async () => {
    setList((s) => ({ ...s, loading: true }));
    api("/api/social/state").then(setSt).catch(() => {});
    try { const d = await api("/api/social/conversations"); setList({ loading: false, ...d }); }
    catch (e) { if (e.auth) return signIn("google"); setList({ loading: false, error: e.message }); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 120000); return () => clearInterval(t); }, [load]);

  const RECENT = 14 * 24 * 3600 * 1000;
  const all = (list.conversations || []).map((c) => {
    const done = st.done[c.id] && st.done[c.id] === c.updated;
    const waiting = !c.fromUs && !done && Date.now() - new Date(c.updated).getTime() < RECENT;
    return { ...c, done, waiting, isUnread: !!st.unread[c.id] || (waiting && seen[c.id] !== c.updated) };
  });
  const cnt = (k) => all.filter((c) => (k === "all" || c.platform === k) && (!onlyWaiting || c.waiting)).length;
  const vis = all.filter((c) => (plat === "all" || c.platform === plat) && (!onlyWaiting || c.waiting));
  const cur = all.find((c) => c.id === sel);

  return (
    <div className={"app" + (sel ? " open" : "")}>
      <section className="col list" aria-label="Beskeder">
        <div className="filters">
          <div className="chips">
            {[["all", "Alle"], ["instagram", "Instagram"], ["messenger", "Messenger DK"]].map(([k, l]) => (
              <button key={k} className="chip" aria-pressed={plat === k} onClick={() => setPlat(k)}>{l}<b>{cnt(k)}</b></button>
            ))}
          </div>
          <div className="row2">
            <div className="chips">
              <button className="chip" aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(true)}>Mangler svar</button>
              <button className="chip" aria-pressed={!onlyWaiting} onClick={() => setOnlyWaiting(false)}>Alle</button>
            </div>
            <span style={{ flex: 1 }} />
            <button className="chip" onClick={load} disabled={list.loading}>{list.loading ? "Henter…" : "Opdater"}</button>
          </div>
          {list.errors?.length > 0 && <div className="small warnline">{list.errors.map((e) => `${PLAT[e.platform]}: ${e.error}`).join(" · ")}</div>}
        </div>
        {list.configured === false ? <div className="empty">Forbindelsen til Meta mangler. Sæt <b>META_ACCESS_TOKEN</b> i Vercel, og redeploy.</div>
          : list.error ? <div className="empty">Kunne ikke hente beskeder: {list.error}</div>
          : !all.length && list.loading ? <div className="empty"><span className="spin" />Henter beskeder…</div>
          : !vis.length ? <div className="empty">{onlyWaiting ? "Ingen ubesvarede beskeder fra de seneste 14 dage." : "Ingen samtaler her."}</div>
          : vis.map((c) => {
            const left = c.waiting ? windowLeft(c.updated) : null;
            return (
              <button key={c.id} className={"thr" + (c.isUnread ? " unread" : "")} aria-current={sel === c.id} onClick={() => { setSel(c.id); markSeen(c); if (st.unread[c.id]) stateAct(c, "read").catch(() => {}); }}>
                <div className="l1"><span className="nm">{c.customer.name || "(ukendt)"}</span><span className="dt">{fmtDate(c.updated)}</span></div>
                <div className="sn">{c.snippet}</div>
                <div className="tags">
                  {c.done ? <span className="tag done">Intet svar nødvendigt</span> : c.fromUs ? <span className="tag done">Besvaret</span> : c.waiting ? <span className="tag wait">Venter</span> : <span className="tag">Ældre</span>}
                  <span className="tag">{PLAT[c.platform]}</span>
                  {left != null && left > 0 && left < 6 * 3600000 && <span className="tag dr">Under {Math.ceil(left / 3600000)} t tilbage</span>}
                  {left != null && left <= 0 && <span className="tag">Over 24 t</span>}
                  {drafts[c.id]?.draft && <span className="tag dr">Udkast</span>}
                </div>
              </button>
            );
          })}
      </section>
      <section className="col main" aria-label="Samtale">
        {cur ? <SocialThread key={cur.id} c={cur} draft={drafts[cur.id]} updateDraft={updateDraft} onBack={() => setSel(null)}
          actions={<SocialActions c={cur} act={stateAct} onLeave={() => setSel(null)} onRead={() => markSeen(cur)}
            onUnread={() => setSeen((p) => { const n = { ...p }; delete n[cur.id]; try { localStorage.setItem("amq-social-seen", JSON.stringify(n)); } catch {} return n; })} />} />
          : <div className="wrap"><div className="empty">Vælg en samtale til venstre. Beskeder fra Instagram (alle markeder) og Amaroqs danske Facebook-side.</div></div>}
      </section>
      <aside className="col side" aria-label="Om beskeder">
        <div className="card"><h3>Sådan virker det</h3>
          <div className="small">Meta tillader svar inden for 24 timer efter kundens seneste besked. Svar sendes indtil videre fra Meta Business Suite: Lav udkast her, kopiér, og indsæt.</div>
          <div className="small" style={{ marginTop: 8 }}><a href="https://business.facebook.com/latest/inbox/all?business_id=924170945073263" target="_blank" rel="noopener noreferrer">Åbn Meta Business Suite-indbakken</a></div>
        </div>
      </aside>
    </div>
  );
}

function SocialActions({ c, act, onLeave, onRead, onUnread }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const run = async (action) => {
    setBusy(action); setErr(null);
    try {
      await act(c, action);
      if (action === "unread") { onUnread(); onLeave(); }
      if (action === "read") onRead();
      if (action === "done") onLeave();
    } catch (e) { setErr(e.reason === "no_scope" ? "Log ind igen for at give appen tilladelse." : e.message); }
    setBusy(null);
  };
  return (
    <div className="tacts">
      {c.isUnread ? <button onClick={() => run("read")} disabled={!!busy}>{busy === "read" ? "…" : "Markér som læst"}</button>
        : <button onClick={() => run("unread")} disabled={!!busy}>{busy === "unread" ? "…" : "Markér som ulæst"}</button>}
      {c.done ? <button onClick={() => run("undone")} disabled={!!busy}>{busy === "undone" ? "…" : "Fortryd “intet svar nødvendigt”"}</button>
        : <button onClick={() => run("done")} disabled={!!busy} title="Fjerner samtalen fra “Mangler svar”. Den kommer tilbage, hvis kunden skriver igen.">{busy === "done" ? "Gemmer…" : "Intet svar nødvendigt"}</button>}
      {err && <span className="small">Det lykkedes ikke: {err}</span>}
    </div>
  );
}

function SocialThread({ c, draft, updateDraft, onBack, actions }) {
  const [signer, setSigner] = useSigner();
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [instr, setInstr] = useState("");
  const [status, setStatus] = useState(null);
  const [tr, setTr] = useState({});
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(i); }, []);
  useEffect(() => {
    let live = true;
    api(`/api/social/conversation?id=${encodeURIComponent(c.id)}`).then((d) => live && setT(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [c.id]);
  const d = draft || {};

  const generate = async (instruction, auto) => {
    setBusy("gen"); setStatus(null);
    try {
      const v = await api("/api/social/draft", { body: { id: c.id, platform: c.platform, instruction, currentDraft: d.draft || "", guide: auto ? "" : d.guide || "", signer } });
      updateDraft(c.id, { ...v, stale: false, signer, autoFor: c.updated, edited: false }); setInstr("");
      setStatus({ text: auto ? "Claude har skrevet et udkast. Ret til, eller skriv om ud fra dine egne instrukser." : "Udkast klar. Kopiér det, og send det fra Meta Business Suite." });
    } catch (e) { setStatus({ text: "Udkastet kunne ikke laves: " + e.message }); }
    setBusy(null);
  };
  const autoRef = useRef("");
  useEffect(() => {
    if (!t || c.done || c.fromUs || autoRef.current === c.updated) return;
    const lastMsg = t.messages[t.messages.length - 1];
    if (!lastMsg || lastMsg.ours) return;
    if (d.draft && (d.autoFor === c.updated || d.edited || !d.autoFor)) return;
    autoRef.current = c.updated;
    generate("", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, c.updated]);
  const retranslate = async () => {
    setBusy("tr");
    try { const r = await api("/api/translate", { body: { text: d.draft } }); updateDraft(c.id, { draft_da: r.da, stale: false }); } catch {}
    setBusy(null);
  };
  const translate = async (m) => {
    setTr((s) => ({ ...s, [m.id]: { loading: true } }));
    try { const r = await api("/api/translate", { body: { text: m.text } }); setTr((s) => ({ ...s, [m.id]: { text: r.da } })); }
    catch (e) { setTr((s) => ({ ...s, [m.id]: { error: e.message } })); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(d.draft || ""); setStatus({ ok: true, text: "Kopieret. Indsæt svaret i Meta Business Suite." }); } catch {} };

  if (err) return <div className="wrap"><button className="back" onClick={onBack}>← SoMe</button><div className="msg">Kunne ikke åbne samtalen: {err}</div></div>;
  if (!t) return <div className="wrap"><div className="msg"><span className="spin" />Henter samtalen…</div></div>;
  const left = windowLeft(t.lastCustomerAt);
  const name = t.customer.name || c.customer.name || "kunden";

  return (
    <div className="wrap">
      <button className="back" onClick={onBack}>← SoMe</button>
      {actions}
      <div className="hd">
        <h2>{name}</h2>
        <div className="meta">
          <span className="tag">{PLAT[c.platform]}</span>
          {t.customer.username && <span>@{t.customer.username}</span>}
          {left != null && <span className={left > 0 ? "tag wait" : "tag"}>{fmtLeft(left)}</span>}
        </div>
      </div>
      <div className="chat">
        {t.messages.map((m) => (
          <div key={m.id} className={"bub" + (m.ours ? " ours" : "")}>
            <div className="bt">{m.text || (m.attachments.length ? "" : m.label || "(tom besked)")}</div>
            {safeUrl(m.link) && <a className="small" href={m.link} target="_blank" rel="noopener noreferrer">Åbn story/opslag</a>}
            {m.attachments.map((a, i) => safeUrl(a.url)
              ? (a.image ? <a key={i} href={a.url} target="_blank" rel="noopener noreferrer"><img src={a.url} alt={a.name} /></a>
                : <a key={i} className="small" href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a>)
              : <div key={i} className="small mut">[{a.name}]</div>)}
            <div className="bm">{m.ours ? "Amaroq" : m.from || name} · {new Date(m.date).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
            {!m.ours && m.text && !tr[m.id]?.text && <button className="tbtn" onClick={() => translate(m)} disabled={tr[m.id]?.loading}>{tr[m.id]?.loading ? "Oversætter…" : "Oversæt"}</button>}
            {tr[m.id]?.text && <div className="btr">{tr[m.id].text}</div>}
          </div>
        ))}
      </div>
      <section className="comp" aria-label="Svar">
        <div className="bar">
          <b>Svar til {name}</b>
          {d.language_name_da && <span className="small">på {d.language_name_da}</span>}
          <span className="sp" />
          <button className="acc" onClick={() => generate("")} disabled={!!busy}>{busy === "gen" ? "Claude skriver…" : d.draft ? "Skriv nyt udkast" : "Skriv udkast"}</button>
        </div>
        <div className="in">
          <Guide value={d.guide || ""} onChange={(v) => updateDraft(c.id, { guide: v })} onGo={() => generate("")} busy={!!busy} hasDraft={!!d.draft} />
          {d.summary_da && <div className="small" style={{ marginBottom: 8 }}><b>Kunden vil:</b> {d.summary_da}</div>}
          {d.needs_attention?.length > 0 && <div className="warn"><b>Tjek før du sender:</b>{d.needs_attention.map((x, i) => <div key={i}>{x}</div>)}</div>}
          <div className="two">
            <div>
              <label htmlFor="sdraft">Svar til kunden{d.language_name_da ? ` (${d.language_name_da})` : ""}</label>
              <textarea id="sdraft" value={d.draft || ""} placeholder="Tryk “Skriv udkast”, eller skriv selv." onChange={(e) => updateDraft(c.id, { draft: e.target.value, stale: !!d.draft_da, edited: true })} />
            </div>
            <div>
              <label htmlFor="sda">Dansk version</label>
              <textarea id="sda" className="ro" readOnly value={d.draft_da || ""} placeholder="Den danske version kommer her." />
              <div className="ctl">
                <button onClick={retranslate} disabled={!d.draft || !!busy}>{busy === "tr" ? "Oversætter…" : "Opdater dansk version"}</button>
                {d.stale && <span className="small mut">Ændret siden oversættelsen.</span>}
              </div>
            </div>
          </div>
          <div className="ctl">
            <input type="text" value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Fortæl Claude hvad der skal ændres, fx “kortere”" />
            <button onClick={() => generate(instr || "Gør det bedre")} disabled={!d.draft || !!busy}>Ret udkastet</button>
          </div>
          <div className="sendrow">
            <span className="small mut">Sending direkte fra appen kommer, når Meta har godkendt appen.</span>
            <span style={{ flex: 1 }} />
            <a className="btnlink" href="https://business.facebook.com/latest/inbox/all?business_id=924170945073263" target="_blank" rel="noopener noreferrer">Åbn i Meta</a>
            <button className="pri" onClick={copy} disabled={!d.draft}>Kopiér svar</button>
          </div>
          {status && <div className={"status" + (status.ok ? " okt" : "")}>{status.text}</div>}
        </div>
      </section>
    </div>
  );
}

function Guide({ value, onChange, onGo, busy, hasDraft }) {
  const [open, setOpen] = useState(!!value);
  if (!open) return <button className="linkbtn guide-open" onClick={() => setOpen(true)}>{hasDraft ? "+ Skriv om ud fra dine egne instrukser" : "+ Beskriv, hvad svaret skal indeholde"}</button>;
  return (
    <div className="guide">
      <label htmlFor="guide">Hvad skal svaret indeholde? <span className="mut">(skriv på dansk – Claude skriver svaret på kundens sprog)</span></label>
      <textarea id="guide" rows={3} value={value} onChange={(e) => onChange(e.target.value)}
        placeholder="Fx: Beklag ventetiden. Ordren blev sendt i dag med PostNord. Tilbyd 10 % rabat på næste køb med koden SORRY10." />
      <div className="ctl">
        <button className="acc" onClick={onGo} disabled={busy || !value.trim()}>{busy ? "Claude skriver…" : hasDraft ? "Skriv om ud fra dette" : "Skriv udkast ud fra dette"}</button>
        <button onClick={() => { onChange(""); setOpen(false); }} disabled={busy}>Fjern</button>
      </div>
    </div>
  );
}
