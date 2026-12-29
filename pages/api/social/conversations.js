import { listConversations, metaConfigured, requireSession } from "../../../lib/meta";

export default async function handler(req, res) {
  if (!(await requireSession(req, res))) return;
  if (!metaConfigured()) return res.status(200).json({ configured: false, conversations: [], errors: [] });
  try {
    const d = await listConversations();
    res.status(200).json({ configured: true, ...d, at: new Date().toISOString() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
}
