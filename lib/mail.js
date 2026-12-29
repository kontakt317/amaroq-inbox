// Hjælpefunktioner til Gmail-beskeder.

export const OURS = /amaroq-glamping\./i;

export const MAILBOXES = {
  de: { label: ".de (DE/FR/COM)", address: "kontakt@amaroq-glamping.de" },
  dk: { label: ".dk", address: "kontakt@amaroq-glamping.dk" },
  se: { label: ".se", address: "kontakt@amaroq-glamping.se" },
};

export function header(msg, name) {
  const h = (msg?.payload?.headers || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h ? h.value : "";
}

// "Navn <a@b.dk>, c@d.dk" -> [{name, email}]
export function parseAddresses(value) {
  if (!value) return [];
  const out = [];
  const re = /(?:"?([^"<,]*?)"?\s*<([^>]+)>|([^\s<>,;]+@[^\s<>,;]+))/g;
  let m;
  while ((m = re.exec(value))) {
    const email = (m[2] || m[3] || "").trim().toLowerCase();
    if (email) out.push({ name: (m[1] || "").trim(), email });
  }
  return out;
}

export function mailboxOf(addresses) {
  for (const a of addresses) {
    const m = /amaroq-glamping\.(\w+)$/i.exec(a || "");
    if (m) {
      const t = m[1].toLowerCase();
      if (t === "dk") return "dk";
      if (t === "se") return "se";
    }
  }
  return "de";
}

function decode(data) {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function htmlToText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function bodyText(payload) {
  let plain = "";
  let html = "";
  const attachments = [];
  (function walk(p) {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) attachments.push(p.filename);
    if (p.mimeType === "text/plain" && p.body?.data && !plain) plain = decode(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = decode(p.body.data);
    (p.parts || []).forEach(walk);
  })(payload);
  return { text: plain || (html ? htmlToText(html) : ""), attachments };
}

// Fjerner citeret tekst fra tidligere mails.
export function stripQuoted(body) {
  const lines = (body || "").replace(/\r/g, "").split("\n");
  const out = [];
  const QUOTE = /\b(wrote|schrieb|skrev|a écrit|schreef|escribió|ha scritto)\b/i;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.trim();
    if (/^>/.test(t)) break;
    // "Den 28. dec. 2026 kl. 13.07 skrev X <x@y>:" – kan være delt over to linjer
    const two = (t + " " + (lines[i + 1] || "").trim()).trim();
    if (/\d/.test(t) && /(@|<|\b20\d\d\b)/.test(two) && QUOTE.test(two) && /:\s*$/.test(QUOTE.test(t) && /:\s*$/.test(t) ? t : two) && two.length < 260) break;
    if (/^-{2,}\s*(Original|Ursprüngliche|Oprindelig|Ursprungligt|Forwarded|Videresendt)/i.test(t)) break;
    if (/^(From|Von|Fra|Från|De)\s*:\s.+@/i.test(t) && out.length > 2) break;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function simplifyMessage(m) {
  const from = parseAddresses(header(m, "From"))[0] || { name: "", email: "" };
  const to = parseAddresses(header(m, "To"));
  const cc = parseAddresses(header(m, "Cc"));
  const replyTo = parseAddresses(header(m, "Reply-To"))[0];
  const { text, attachments } = bodyText(m.payload);
  return {
    id: m.id,
    from,
    to,
    cc,
    replyTo,
    date: new Date(Number(m.internalDate)).toISOString(),
    subject: header(m, "Subject"),
    messageIdHeader: header(m, "Message-ID") || header(m, "Message-Id"),
    references: header(m, "References"),
    body: text,
    clean: stripQuoted(text),
    attachments,
    ours: OURS.test(from.email),
    labelIds: m.labelIds || [],
  };
}

function encodeHeader(value) {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export function buildReply({ from, fromName, to, cc, subject, inReplyTo, references, body, html }) {
  const lines = [
    `From: ${encodeHeader(fromName || "Amaroq Glamping")} <${from}>`,
    `To: ${to.join(", ")}`,
  ];
  if (cc && cc.length) lines.push(`Cc: ${cc.join(", ")}`);
  lines.push(`Subject: ${encodeHeader(subject)}`);
  if (inReplyTo) lines.push(`In-Reply-To: ${inReplyTo}`);
  if (inReplyTo || references) lines.push(`References: ${[references, inReplyTo].filter(Boolean).join(" ")}`);
  const enc = (t) => Buffer.from(t, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  if (!html) {
    lines.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "");
    return Buffer.from(lines.join("\r\n") + "\r\n" + enc(body)).toString("base64url");
  }
  const b = "amq_" + Math.random().toString(36).slice(2);
  lines.push("MIME-Version: 1.0", `Content-Type: multipart/alternative; boundary="${b}"`, "");
  const parts = [
    `--${b}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", enc(body),
    `--${b}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", enc(html),
    `--${b}--`, "",
  ];
  return Buffer.from(lines.join("\r\n") + "\r\n" + parts.join("\r\n")).toString("base64url");
}

export function replySubject(subject) {
  const s = (subject || "").trim();
  return /^(re|aw|sv|ant|réf|rif)\s*:/i.test(s) ? s : `Re: ${s}`;
}

// ---- Signatur fra Gmail ("Send mail som"-indstillingerne) ----
export function sigToText(html) {
  return String(html || "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h\d|li)>/gi, "\n")
    .replace(/<a [^>]*href="(mailto:|tel:)?([^"]+)"[^>]*>(.*?)<\/a>/gi, (m, p, href, txt) => {
      const t = txt.replace(/<[^>]+>/g, "").trim();
      return !t || href.includes(t) || p ? t || href : `${t} (${href})`;
    })
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
// Finder signaturen for afsenderadressen; bruger hovedadressens signatur, hvis aliasset ikke har sin egen.
export function signatureFor(sendAs, email) {
  const own = sendAs.find((s) => s.sendAsEmail.toLowerCase() === String(email).toLowerCase());
  const primary = sendAs.find((s) => s.isPrimary);
  const html = (own?.signature || "").trim() || (primary?.signature || "").trim();
  return { html, text: sigToText(html), source: (own?.signature || "").trim() ? "own" : html ? "primary" : "none" };
}
