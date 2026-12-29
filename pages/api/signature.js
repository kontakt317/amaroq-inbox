import { gmailFor, sendError } from "../../lib/google";
import { MAILBOXES, signatureFor } from "../../lib/mail";

// Viser Gmail-signaturerne for .de, .dk og .se, som appen sætter under svarene.
export default async function handler(req, res) {
  const gmail = await gmailFor(req, res);
  if (!gmail) return;
  try {
    const sendAs = (await gmail.users.settings.sendAs.list({ userId: "me" })).data.sendAs || [];
    const out = {};
    for (const [k, m] of Object.entries(MAILBOXES)) out[k] = { email: m.address, ...signatureFor(sendAs, m.address) };
    res.status(200).json(out);
  } catch (e) {
    sendError(res, e);
  }
}
