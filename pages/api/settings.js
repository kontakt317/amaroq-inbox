import { getServerSession } from "next-auth";
import { authOptions } from "./auth/[...nextauth]";
import { readContent, MODEL } from "../../lib/claude";
import { configuredStores } from "../../lib/shopify";

export default async function handler(req, res) {
  const session = await getServerSession(req, res, authOptions);
  if (!session) return res.status(401).json({ error: "Log ind igen" });
  res.status(200).json({
    kb: readContent("vidensbase.md"),
    tone: readContent("tone.md"),
    stores: configuredStores(),
    model: MODEL,
    user: session.user?.email || "",
  });
}
