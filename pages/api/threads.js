import { gmailFor, sendError } from "../../lib/google";
import { header, parseAddresses, mailboxOf, OURS } from "../../lib/mail";
import { assignLabels, assigneeOf } from "../../lib/assign";

const QUERY = "in:inbox -category:promotions -category:social -category:updates newer_than:45d";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    let amap = {};
    try { amap = await assignLabels(gmail); } catch (e) { console.error("labels", e?.message); }
    const list = await gmail.users.threads.list({ userId: "me", q: QUERY, maxResults: 50 });
    const ids = (list.data.threads || []).map((t) => t.id);
    const threads = [];
    for (let i = 0; i < ids.length; i += 10) {
      const chunk = await Promise.all(
        ids.slice(i, i + 10).map((id) =>
          gmail.users.threads.get({
            userId: "me",
            id,
            format: "metadata",
            metadataHeaders: ["From", "To", "Cc", "Subject", "Date", "Reply-To"],
          })
        )
      );
      for (const r of chunk) {
        const msgs = (r.data.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT"));
        if (!msgs.length) continue;
        const last = msgs[msgs.length - 1];
        const from = parseAddresses(header(last, "From"))[0] || { name: "", email: "" };
        const to = parseAddresses(header(last, "To"));
        const fromUs = OURS.test(from.email);
        const lastCust = [...msgs].reverse().find((m) => !OURS.test(parseAddresses(header(m, "From"))[0]?.email || ""));
        const custAddr = lastCust
          ? parseAddresses(header(lastCust, "Reply-To"))[0] || parseAddresses(header(lastCust, "From"))[0]
          : to.find((a) => !OURS.test(a.email));
        const all = msgs.flatMap((m) => [
          ...parseAddresses(header(m, "From")),
          ...parseAddresses(header(m, "To")),
          ...parseAddresses(header(m, "Cc")),
        ]).map((a) => a.email);
        threads.push({
          id: r.data.id,
          subject: header(msgs[0], "Subject") || "(intet emne)",
          snippet: (last.snippet || "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"),
          date: new Date(Number(last.internalDate)).toISOString(),
          fromUs,
          customer: custAddr || { name: "", email: "" },
          mailbox: mailboxOf(all),
          count: msgs.length,
          unread: msgs.some((m) => (m.labelIds || []).includes("UNREAD")),
          assignee: assigneeOf(msgs.flatMap((m) => m.labelIds || []), amap),
        });
      }
    }
    threads.sort((a, b) => (a.date < b.date ? 1 : -1));
    res.status(200).json({ threads, at: new Date().toISOString() });
  } catch (e) {
    sendError(res, e);
  }
}
