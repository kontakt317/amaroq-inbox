import { getServerSession } from "next-auth";
import { google } from "googleapis";
import { authOptions } from "../pages/api/auth/[...nextauth]";

// Giver en Gmail-klient for den indloggede bruger, eller svarer 401.
export async function gmailFor(req, res) {
  const session = await getServerSession(req, res, authOptions);
  if (!session || !session.accessToken || session.error) {
    res.status(401).json({ error: "Log ind igen" });
    return null;
  }
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ access_token: session.accessToken });
  return google.gmail({ version: "v1", auth });
}

export function sendError(res, err) {
  console.error(err);
  const code = err?.code || err?.response?.status;
  if (code === 401) return res.status(401).json({ error: "Log ind igen" });
  res.status(500).json({ error: err?.message || "Ukendt fejl" });
}
