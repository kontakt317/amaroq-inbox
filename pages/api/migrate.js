import { gmailFor, sendError } from "../../lib/google";
import { header, parseAddresses, OURS } from "../../lib/mail";

// Engangs-flytning af ubesvarede tråde fra en gammel samle-indbakke til den nye.
// GET  ?step=list          (logget ind som den gamle konto): ubesvarede tråde med besked-id'er
// GET  ?step=raw&id=MSGID  (gammel konto): én besked som rå MIME
// POST {raw, ours, unread} (ny konto): lægger beskeden ind i indbakken med originaldato
const QUERY = "in:inbox -category:promotions -category:social -category:updates newer_than:45d";

export default async function handler(req, res) {
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    if (req.method === "POST") {
      const { raw, ours, unread, threadId, find, trash } = req.body || {};
      if (find) {
        const r = await gmail.users.messages.list({ userId: "me", q: `rfc822msgid:${String(find).replace(/[<>\s]/g, "")} in:anywhere`, maxResults: 10 });
        return res.status(200).json({ ids: (r.data.messages || []).map((m) => m.id) });
      }
      if (trash) {
        if (!/^[0-9a-f]+$/i.test(String(trash))) return res.status(400).json({ error: "Ugyldigt id" });
        await gmail.users.messages.trash({ userId: "me", id: String(trash) });
        return res.status(200).json({ ok: true });
      }
      if (typeof raw !== "string" || !raw) return res.status(400).json({ error: "Mangler besked" });
      const labelIds = ours ? ["SENT"] : ["INBOX", ...(unread ? ["UNREAD"] : [])];
      const body = { raw, labelIds };
      if (threadId && /^[0-9a-f]+$/i.test(String(threadId))) body.threadId = String(threadId);
      const r = await gmail.users.messages.insert({ userId: "me", internalDateSource: "dateHeader", requestBody: body });
      return res.status(200).json({ ok: true, id: r.data.id, threadId: r.data.threadId });
    }
    if (req.query.step === "raw") {
      const id = String(req.query.id || "");
      if (!/^[0-9a-f]+$/i.test(id)) return res.status(400).json({ error: "Ugyldigt id" });
      const m = await gmail.users.messages.get({ userId: "me", id, format: "raw" });
      return res.status(200).json({ id, raw: m.data.raw });
    }
    const list = await gmail.users.threads.list({ userId: "me", q: QUERY, maxResults: 100 });
    const out = [];
    for (const t of list.data.threads || []) {
      const r = await gmail.users.threads.get({ userId: "me", id: t.id, format: "metadata", metadataHeaders: ["From", "Subject"] });
      const msgs = (r.data.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT"));
      if (!msgs.length) continue;
      const last = msgs[msgs.length - 1];
      const lastFrom = parseAddresses(header(last, "From"))[0]?.email || "";
      if (OURS.test(lastFrom)) continue; // allerede besvaret
      out.push({
        threadId: t.id,
        subject: header(msgs[0], "Subject"),
        from: header(last, "From"),
        messages: msgs.map((m) => ({ id: m.id, ours: OURS.test(parseAddresses(header(m, "From"))[0]?.email || ""), unread: (m.labelIds || []).includes("UNREAD") })),
      });
    }
    const me = (await gmail.users.getProfile({ userId: "me" })).data.emailAddress;
    res.status(200).json({ account: me, threads: out });
  } catch (e) {
    sendError(res, e);
  }
}

export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };
