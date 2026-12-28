import { simplifyMessage, mailboxOf, OURS } from "./mail";

// Henter en hel tråd og finder kunde, indbakke og den mail der skal besvares.
export async function loadThread(gmail, id) {
  const r = await gmail.users.threads.get({ userId: "me", id, format: "full" });
  const msgs = (r.data.messages || [])
    .filter((m) => !(m.labelIds || []).includes("DRAFT"))
    .map(simplifyMessage);
  const lastCust = [...msgs].reverse().find((m) => !m.ours) || null;
  const all = msgs.flatMap((m) => [m.from.email, ...m.to.map((x) => x.email), ...m.cc.map((x) => x.email)]);
  const mailbox = mailboxOf(all);
  const customer = lastCust
    ? (lastCust.replyTo || lastCust.from)
    : (msgs.flatMap((m) => m.to).find((a) => !OURS.test(a.email)) || { name: "", email: "" });
  return {
    id,
    messages: msgs,
    mailbox,
    customer,
    replyTarget: lastCust || msgs[msgs.length - 1] || null,
    subject: msgs[0]?.subject || "",
  };
}

export function orderNumbers(thread) {
  const text = thread.messages.map((m) => `${m.subject} ${m.clean}`).join(" ");
  return [...new Set((text.match(/#\s?\d{4,6}\b/g) || []).map((s) => s.replace(/\s/, "")))].slice(0, 3);
}
