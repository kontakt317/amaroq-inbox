import { gmailFor } from "../../lib/google";

// Ændrer en tråds status i Gmail: læst, ulæst eller arkiveret ("intet svar nødvendigt").
const ACTIONS = {
  read: { removeLabelIds: ["UNREAD"] },
  unread: { addLabelIds: ["UNREAD"] },
  archive: { removeLabelIds: ["INBOX", "UNREAD"] },
  unarchive: { addLabelIds: ["INBOX"] },
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { threadId, action } = req.body || {};
  if (!/^[0-9a-f]+$/i.test(String(threadId || ""))) return res.status(400).json({ error: "Ugyldigt id" });
  if (!ACTIONS[action]) return res.status(400).json({ error: "Ukendt handling" });
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    await gmail.users.threads.modify({ userId: "me", id: threadId, requestBody: ACTIONS[action] });
    res.status(200).json({ ok: true });
  } catch (e) {
    const code = e?.code || e?.response?.status;
    if (code === 403) return res.status(403).json({ error: "Appen mangler tilladelse til at ændre mails", reason: "no_scope" });
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
