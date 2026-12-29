import { gmailFor, sendError } from "../../lib/google";
import { loadThread } from "../../lib/thread";
import { MAILBOXES, buildReply, replySubject, OURS } from "../../lib/mail";
import { buildSignature, bodyToHtml, SENDERS } from "../../lib/signature";

// Sender (eller gemmer som kladde) et svar fra den adresse kunden skrev til.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { threadId, body, mode = "send", signer = "", lang = "" } = req.body || {};
  if (signer && !SENDERS[signer]) return res.status(400).json({ error: "Ukendt afsender" });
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
    const sig = buildSignature(sendAs, t.mailbox, signer, String(lang || "").slice(0, 5));
    // Navnet står i signaturen, så en løs navnelinje til sidst i teksten fjernes.
    let text = String(body).replace(/\s+$/, "");
    const names = Object.values(SENDERS).flatMap((x) => [x.first, x.name]).concat(["Amaroq Glamping"]);
    for (let i = 0; i < 2; i++) {
      const lines = text.split("\n");
      const last = (lines[lines.length - 1] || "").trim().replace(/^[-–\/]\s*/, "");
      if (lines.length > 1 && names.some((n) => last.toLowerCase() === n.toLowerCase())) text = lines.slice(0, -1).join("\n").replace(/\s+$/, "");
    }
    const raw = buildReply({
      from: chosen.sendAsEmail,
      fromName: signer ? `${SENDERS[signer].first} | Amaroq Glamping` : chosen.displayName || "Amaroq Glamping",
      to: [t.customer.email],
      cc,
      subject: replySubject(t.subject),
      inReplyTo: target.messageIdHeader,
      references: target.references,
      body: text + "\n\n-- \n" + sig.text,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f2626">${bodyToHtml(text)}</div><br>${sig.html}`,
    });

    // Findes der allerede en kladde i tråden, genbruges den, så der aldrig ligger dubletter.
    const existing = await findThreadDraft(gmail, threadId);
    let draftId = existing;
    if (draftId) {
      await gmail.users.drafts.update({ userId: "me", id: draftId, requestBody: { id: draftId, message: { raw, threadId } } });
    } else if (mode === "draft") {
      draftId = (await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, threadId } } })).data.id;
    }

    if (mode === "draft") {
      return res.status(200).json({ ok: true, draftId, updated: !!existing, from: chosen.sendAsEmail, to: t.customer.email });
    }
    const s = draftId
      ? await gmail.users.drafts.send({ userId: "me", requestBody: { id: draftId } })
      : await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId } });
    res.status(200).json({ ok: true, id: s.data.id, from: chosen.sendAsEmail, to: t.customer.email, fallback: !ok, usedDraft: !!existing });
  } catch (e) {
    sendError(res, e);
  }
}

// Nyeste kladde i tråden (Gmail lister nyeste først).
async function findThreadDraft(gmail, threadId) {
  let pageToken;
  for (let i = 0; i < 4; i++) {
    const r = await gmail.users.drafts.list({ userId: "me", maxResults: 100, pageToken });
    const hit = (r.data.drafts || []).find((d) => d.message?.threadId === threadId);
    if (hit) return hit.id;
    pageToken = r.data.nextPageToken;
    if (!pageToken) return null;
  }
  return null;
}
