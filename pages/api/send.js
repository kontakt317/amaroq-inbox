import { gmailFor, sendError } from "../../lib/google";
import { loadThread } from "../../lib/thread";
import { MAILBOXES, buildReply, replySubject, OURS } from "../../lib/mail";

// Sender (eller gemmer som kladde) et svar fra den adresse kunden skrev til.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { threadId, body, mode = "send" } = req.body || {};
  if (!/^[0-9a-f]+$/i.test(String(threadId || ""))) return res.status(400).json({ error: "Ugyldigt id" });
  if (!body || !String(body).trim()) return res.status(400).json({ error: "Svaret er tomt" });
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    const t = await loadThread(gmail, threadId);
    if (!t.replyTarget || !t.customer.email) return res.status(400).json({ error: "Fandt ingen modtager i tråden" });

    // Vælg afsender: adressen kunden skrev til, hvis den er bekræftet under "Send mail som".
    const wanted = MAILBOXES[t.mailbox].address;
    const sendAs = (await gmail.users.settings.sendAs.list({ userId: "me" })).data.sendAs || [];
    const ok = sendAs.find((s) => s.sendAsEmail.toLowerCase() === wanted && (s.isPrimary || s.verificationStatus === "accepted"));
    const primary = sendAs.find((s) => s.isPrimary);
    const chosen = ok || primary;
    if (!chosen) return res.status(500).json({ error: "Kunne ikke finde en afsenderadresse" });

    const target = t.replyTarget;
    const cc = target.ours ? [] : target.cc.map((a) => a.email).filter((e) => !OURS.test(e) && e !== t.customer.email);
    const raw = buildReply({
      from: chosen.sendAsEmail,
      fromName: chosen.displayName || "Amaroq Glamping",
      to: [t.customer.email],
      cc,
      subject: replySubject(t.subject),
      inReplyTo: target.messageIdHeader,
      references: target.references,
      body: String(body),
    });

    if (mode === "draft") {
      const d = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, threadId } } });
      return res.status(200).json({ ok: true, draftId: d.data.id, from: chosen.sendAsEmail, to: t.customer.email });
    }
    const s = await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId } });
    res.status(200).json({ ok: true, id: s.data.id, from: chosen.sendAsEmail, to: t.customer.email, fallback: !ok });
  } catch (e) {
    sendError(res, e);
  }
}
