import { getConversation, metaConfigured, requireSession } from "../../../lib/meta";

export default async function handler(req, res) {
  if (!(await requireSession(req, res))) return;
  if (!metaConfigured()) return res.status(400).json({ error: "Meta er ikke sat op" });
  const id = String(req.query.id || "");
  if (!/^[A-Za-z0-9_\-:=]+$/.test(id)) return res.status(400).json({ error: "Ugyldigt id" });
  try {
    res.status(200).json(await getConversation(id));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
