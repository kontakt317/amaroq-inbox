import { readContent } from "./claude";
import { gmailFor } from "./google";

// Vidensbase og tone gemmes som arkiverede beskeder i Gmail (ikke i indbakken),
// så der ikke kræves ekstra opsætning hos Google. Hver gemning laver en ny version;
// appen læser altid den nyeste, og de gamle fungerer som historik.
// Første gang bruges teksten fra mappen "content" i GitHub.
export const FILES = {
  kb: { subject: "[amaroq-inbox] vidensbase", seed: "vidensbase.md" },
  tone: { subject: "[amaroq-inbox] tone", seed: "tone.md" },
  social: { subject: "[amaroq-inbox] beskedstatus", seed: null },
};

function decode(data) {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}
function plainPart(p) {
  if (!p) return "";
  if (p.mimeType === "text/plain" && p.body?.data) return decode(p.body.data);
  for (const c of p.parts || []) { const t = plainPart(c); if (t) return t; }
  return "";
}

async function latest(gmail, key) {
  const r = await gmail.users.messages.list({ userId: "me", q: `subject:"${FILES[key].subject}" in:anywhere -in:trash`, maxResults: 5 });
  const ids = (r.data.messages || []).map((m) => m.id);
  let best = null;
  for (const id of ids) {
    const m = await gmail.users.messages.get({ userId: "me", id, format: "full" });
    const subj = (m.data.payload?.headers || []).find((h) => h.name.toLowerCase() === "subject")?.value || "";
    if (subj !== FILES[key].subject) continue;
    if (!best || Number(m.data.internalDate) > Number(best.internalDate)) best = m.data;
  }
  return best ? { text: plainPart(best.payload), modified: new Date(Number(best.internalDate)).toISOString() } : null;
}

function reasonOf(e) {
  const code = e?.code || e?.response?.status;
  if (code === 403 || code === 401) return "no_scope";
  return "error";
}

export async function loadText(req, res, key) {
  const fallback = FILES[key].seed ? readContent(FILES[key].seed) : "";
  try {
    const gmail = await gmailFor(req, res);
    if (!gmail) return { text: fallback, editable: false, reason: "no_session" };
    const cur = await latest(gmail, key);
    return cur ? { ...cur, editable: true } : { text: fallback, editable: true, modified: null };
  } catch (e) {
    console.error("KB read", e?.message);
    return { text: fallback, editable: false, reason: reasonOf(e) };
  }
}

export async function saveText(req, res, key, text) {
  const gmail = await gmailFor(req, res);
  if (!gmail) throw Object.assign(new Error("Log ind igen"), { code: 401 });
  const profile = await gmail.users.getProfile({ userId: "me" });
  const me = profile.data.emailAddress;
  const raw = [
    `From: Amaroq Inbox <${me}>`,
    `To: ${me}`,
    `Subject: ${FILES[key].subject}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
  try {
    await gmail.users.messages.insert({
      userId: "me",
      internalDateSource: "dateHeader",
      requestBody: { raw: Buffer.from(raw).toString("base64url"), labelIds: [] },
    });
  } catch (e) {
    throw Object.assign(new Error(e.message), { reason: reasonOf(e) });
  }
  return { modifiedTime: new Date().toISOString() };
}

export async function appendFact(req, res, fact) {
  const cur = await loadText(req, res, "kb");
  if (!cur.editable) throw Object.assign(new Error(cur.reason), { reason: cur.reason });
  const heading = "## Tilføjet fra appen";
  const date = new Date().toISOString().slice(0, 10);
  const line = `- ${fact.replace(/\s+/g, " ").trim()} (${date})`;
  let text = cur.text.replace(/\s+$/, "");
  text = text.includes(heading) ? text + "\n" + line + "\n" : text + "\n\n" + heading + "\n" + line + "\n";
  return saveText(req, res, "kb", text);
}

// Gemmer en ny version og flytter ældre versioner til papirkurven (til status-data, der ændres ofte).
export async function replaceText(req, res, key, text) {
  const r = await saveText(req, res, key, text);
  try {
    const gmail = await gmailFor(req, res);
    const list = await gmail.users.messages.list({ userId: "me", q: `subject:"${FILES[key].subject}" in:anywhere -in:trash`, maxResults: 20 });
    const msgs = list.data.messages || [];
    if (msgs.length > 1) {
      const full = await Promise.all(msgs.map((m) => gmail.users.messages.get({ userId: "me", id: m.id, format: "minimal" })));
      full.sort((a, b) => Number(b.data.internalDate) - Number(a.data.internalDate));
      await Promise.all(full.slice(1).map((m) => gmail.users.messages.trash({ userId: "me", id: m.data.id })));
    }
  } catch (e) {
    console.error("cleanup", e?.message);
  }
  return r;
}
