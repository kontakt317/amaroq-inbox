import { requireSession } from "../../../lib/meta";
import { loadText, replaceText } from "../../../lib/kb";

// Fælles status for Instagram/Messenger-samtaler (gemmes i Gmail, så alle ser det samme):
// done[id] = tidspunkt for seneste besked, da den blev markeret "kræver ikke svar"
// unread[id] = true, hvis nogen har markeret den som ulæst
function parse(t) {
  try { const v = JSON.parse(t || "{}"); return { done: v.done || {}, unread: v.unread || {}, assign: v.assign || {} }; } catch { return { done: {}, unread: {}, assign: {} }; }
}
function prune(st) {
  for (const k of ["done", "unread", "assign"]) {
    const keys = Object.keys(st[k]);
    if (keys.length > 600) keys.slice(0, keys.length - 600).forEach((x) => delete st[k][x]);
  }
  return st;
}

export default async function handler(req, res) {
  if (!(await requireSession(req, res))) return;
  try {
    const cur = await loadText(req, res, "social");
    const st = parse(cur.text);
    if (req.method !== "POST") return res.status(200).json(st);
    const { id, action, updated, who } = req.body || {};
    if (!/^[A-Za-z0-9_\-:=]+$/.test(String(id || ""))) return res.status(400).json({ error: "Ugyldigt id" });
    if (action === "done") { st.done[id] = String(updated || ""); delete st.unread[id]; }
    else if (action === "undone") delete st.done[id];
    else if (action === "unread") st.unread[id] = true;
    else if (action === "read") delete st.unread[id];
    else if (action === "assign") { if (["claus", "henrik", "jane"].includes(who)) st.assign[id] = who; else delete st.assign[id]; }
    else return res.status(400).json({ error: "Ukendt handling" });
    await replaceText(req, res, "social", JSON.stringify(prune(st)));
    res.status(200).json(st);
  } catch (e) {
    console.error(e);
    res.status(e.reason ? 409 : 500).json({ error: e.message, reason: e.reason });
  }
}
