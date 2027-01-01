import { MAILBOXES, signatureFor, sigToText, escapeHtml } from "./mail";
import { readContent } from "./claude";

// Hvem kan svare. Ret navne/titler her.
export const SENDERS = {
  claus: { first: "Claus", name: "Claus Pedersen", title: "Glamper" },
  henrik: { first: "Henrik", name: "Henrik Jensen", title: "Glamper" },
  jane: { first: "Jane", name: "Jane Jensen", title: "Glamper" },
};
const PHONE_DK = "61 60 21 11";
const ADDRESS = "Kløftehøj 10D, 8680 Ry";
const COUNTRY = { da: "Danmark", sv: "Danmark", no: "Danmark", de: "Dänemark", fr: "Danemark", en: "Denmark", nl: "Denemarken", it: "Danimarca", es: "Dinamarca", pl: "Dania", fi: "Tanska", pt: "Dinamarca" };

function siteFor(mailbox, lang) {
  if (mailbox === "dk") return "https://amaroq-glamping.dk";
  if (mailbox === "se") return "https://amaroq-glamping.se";
  if (lang === "fr") return "https://amaroq-glamping.fr";
  if (lang && lang !== "de") return "https://amaroq-glamping.com";
  return "https://amaroq-glamping.de";
}

// Bygger signaturen ud fra Gmail-signaturen (samme design og logo), men med valgt person,
// den adresse kunden skrev til, ny adresse og landenavn på kundens sprog.
export function buildSignature(sendAs, mailbox, signerKey, lang = "") {
  const s = SENDERS[signerKey] || null;
  const box = MAILBOXES[mailbox] || MAILBOXES.de;
  const l = (lang || { dk: "da", se: "sv", de: "de" }[mailbox] || "en").slice(0, 2);
  const country = COUNTRY[l] || "Denmark";
  const phone = l === "da" ? PHONE_DK : "+45 " + PHONE_DK;
  const site = siteFor(mailbox, l);
  // Fast skabelon i content/signature.html (Amaroqs Gmail-signatur). Gmail-signaturen bruges kun, hvis filen mangler.
  let base = "";
  try { base = readContent("signature.html") || ""; } catch {}
  if (!base) base = signatureFor(sendAs, MAILBOXES.de.address).html;

  let html;
  if (base && /Henrik Jensen/.test(base)) {
    html = base
      .replace(/Henrik Jensen/g, escapeHtml(s ? s.name : "Amaroq Glamping"))
      .replace(/>\s*Glamper\s*</, ">" + escapeHtml(s ? s.title : "Kundeservice") + "<")
      .replace(/Kløftehøj [^<,]*(, port \d+)?, 8680 Ry, [^<]*/g, `${ADDRESS}, ${country}`)
      .replace(/(\+45 )?61 60 21 11/g, phone)
      .replace(/mailto:kontakt@amaroq-glamping\.[a-z]+/g, "mailto:" + box.address)
      .replace(/>kontakt@amaroq-glamping\.[a-z]+</g, ">" + box.address + "<")
      .replace(/https:\/\/amaroq-glamping\.[a-z]+/g, site);
  } else {
    html = [s ? `<b>${escapeHtml(s.name)}</b>` : "<b>Amaroq Glamping</b>", s ? escapeHtml(s.title) + " · Amaroq Glamping" : "", `${ADDRESS}, ${country}`, phone, `<a href="mailto:${box.address}">${box.address}</a>`, `<a href="${site}">${site.replace("https://", "")}</a>`]
      .filter(Boolean).join("<br>");
    html = `<div style="font-family:Arial,sans-serif;font-size:13px;line-height:1.4">${html}</div>`;
  }
  return { html, text: sigToText(html) };
}

export function bodyToHtml(body) {
  return String(body)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${escapeHtml(p).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`)
    .join("");
}
