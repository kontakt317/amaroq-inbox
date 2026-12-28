import { getServerSession } from "next-auth";
import { authOptions } from "./auth/[...nextauth]";
import { MODEL } from "../../lib/claude";
import { configuredStores } from "../../lib/shopify";
import { loadText, saveText, appendFact } from "../../lib/kb";

export default async function handler(req, res) {
  const session = await getServerSession(req, res, authOptions);
  if (!session) return res.status(401).json({ error: "Log ind igen" });

  try {
    if (req.method === "POST") {
      const { key, text, fact } = req.body || {};
      if (fact) {
        if (String(fact).length > 1000) return res.status(400).json({ error: "For lang tekst" });
        await appendFact(req, res, String(fact));
        return res.status(200).json({ ok: true });
      }
      if (!["kb", "tone"].includes(key)) return res.status(400).json({ error: "Ukendt felt" });
      if (typeof text !== "string" || text.length > 200000) return res.status(400).json({ error: "Ugyldig tekst" });
      const f = await saveText(req, res, key, text);
      return res.status(200).json({ ok: true, modified: f.modifiedTime });
    }

    const [kb, tone] = await Promise.all([loadText(req, res, "kb"), loadText(req, res, "tone")]);
    res.status(200).json({
      kb: kb.text,
      tone: tone.text,
      editable: kb.editable && tone.editable,
      reason: kb.reason || tone.reason || null,
      modified: kb.modified || null,
      stores: configuredStores(),
      model: MODEL,
      user: session.user?.email || "",
    });
  } catch (e) {
    console.error(e);
    const r = e.reason || (e.code === 403 ? "no_scope" : null);
    res.status(r ? 409 : 500).json({ error: e.message, reason: r });
  }
}
