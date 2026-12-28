import { gmailFor, sendError } from "../../lib/google";
import { loadThread, orderNumbers } from "../../lib/thread";
import { findOrders, configuredStores } from "../../lib/shopify";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const id = String(req.query.id || "");
  if (!/^[0-9a-f]+$/i.test(id)) return res.status(400).json({ error: "Ugyldigt id" });
  if (!configuredStores().length) return res.status(200).json({ orders: [], searched: [], notConfigured: true });
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    const t = await loadThread(gmail, id);
    const r = await findOrders({ email: t.customer.email, numbers: orderNumbers(t), mailbox: t.mailbox });
    res.status(200).json(r);
  } catch (e) {
    sendError(res, e);
  }
}
