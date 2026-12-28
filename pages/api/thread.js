import { gmailFor, sendError } from "../../lib/google";
import { loadThread } from "../../lib/thread";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const id = String(req.query.id || "");
  if (!/^[0-9a-f]+$/i.test(id)) return res.status(400).json({ error: "Ugyldigt id" });
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    const t = await loadThread(gmail, id);
    res.status(200).json({
      id: t.id,
      subject: t.subject,
      mailbox: t.mailbox,
      customer: t.customer,
      unread: t.messages.some((m) => m.labelIds.includes("UNREAD")),
      messages: t.messages.map((m) => ({
        id: m.id,
        from: m.from,
        date: m.date,
        body: m.body,
        clean: m.clean,
        attachments: m.attachments,
        ours: m.ours,
      })),
    });
  } catch (e) {
    sendError(res, e);
  }
}
