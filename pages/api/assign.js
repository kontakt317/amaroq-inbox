import { gmailFor } from "../../lib/google";
import { PEOPLE, assignLabels } from "../../lib/assign";

// POST {threadId, who}: who = claus | henrik | jane, eller tom for at fjerne tildelingen.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { threadId, who = "" } = req.body || {};
  if (!/^[0-9a-f]+$/i.test(String(threadId || ""))) return res.status(400).json({ error: "Ugyldigt id" });
  if (who && !PEOPLE[who]) return res.status(400).json({ error: "Ukendt person" });
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    const map = await assignLabels(gmail);
    const remove = Object.entries(map).filter(([k]) => k !== who).map(([, id]) => id);
    await gmail.users.threads.modify({ userId: "me", id: threadId, requestBody: { addLabelIds: who ? [map[who]] : [], removeLabelIds: remove } });
    res.status(200).json({ ok: true, assignee: who });
  } catch (e) {
    const code = e?.code || e?.response?.status;
    if (code === 403) return res.status(403).json({ error: "Appen mangler tilladelse til at ændre mails", reason: "no_scope" });
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
