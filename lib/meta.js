// Facebook Messenger og Instagram Direct via Meta Graph API.
// Kræver env: META_ACCESS_TOKEN (systembruger-nøgle fra Amaroq Glampings Business Manager).
// META_PAGE_ID og META_IG_ID kan overskrive standardværdierne.
import { getServerSession } from "next-auth";
import { authOptions } from "../pages/api/auth/[...nextauth]";

const V = process.env.META_GRAPH_VERSION || "v23.0";
const G = `https://graph.facebook.com/${V}`;
const clean = (v) => (v || "").trim().replace(/^["']|["']$/g, "");
export const PAGE_ID = clean(process.env.META_PAGE_ID) || "110124321232413";
export const IG_ID = clean(process.env.META_IG_ID) || "17841447425611004";
const SYS = () => clean(process.env.META_ACCESS_TOKEN);

export const metaConfigured = () => !!SYS();

export async function requireSession(req, res) {
  const s = await getServerSession(req, res, authOptions);
  if (!s || s.error) { res.status(401).json({ error: "Log ind igen" }); return null; }
  return s;
}

async function graph(path, token, params = {}) {
  const u = new URL(G + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const r = await fetch(u, { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) {
    const e = new Error(`Meta: ${d.error?.message || "HTTP " + r.status}`);
    e.meta = d.error; e.status = r.status;
    throw e;
  }
  return d;
}

let pageTok = { v: null, at: 0 };
async function pageToken() {
  if (pageTok.v && Date.now() - pageTok.at < 30 * 60 * 1000) return pageTok.v;
  const d = await graph(`/${PAGE_ID}`, SYS(), { fields: "access_token,name" });
  if (!d.access_token) throw new Error("Meta: fik ingen side-nøgle. Har systembrugeren adgang til siden?");
  pageTok = { v: d.access_token, at: Date.now() };
  return d.access_token;
}

function mediaLabel(m) {
  if (m.story?.reply_to) return "[svar på jeres story]";
  if (m.story?.mention) return "[nævnte jer i sin story]";
  if (m.shares) return "[delte et opslag]";
  if (m.sticker) return "[sticker / reaktion]";
  if (m.attachments) return "[billede eller fil]";
  return "[medie, som Meta ikke viser]";
}

const ourIds = new Set([PAGE_ID, IG_ID]);
const isOurs = (from) => !!from && (ourIds.has(String(from.id)) || /^amaroq/i.test(from.username || from.name || ""));

function customerOf(participants) {
  const list = participants?.data || [];
  return list.find((p) => !ourIds.has(String(p.id))) || list[0] || {};
}

export async function listConversations() {
  const tok = await pageToken();
  const fields = "id,updated_time,unread_count,participants,messages.limit(1){message,from,created_time,attachments,story,shares,sticker}";
  const out = [];
  const errors = [];
  for (const platform of ["instagram", "messenger"]) {
    try {
      const d = await graph(`/${PAGE_ID}/conversations`, tok, { platform, fields, limit: "40" });
      for (const c of d.data || []) {
        const last = c.messages?.data?.[0];
        const cust = customerOf(c.participants);
        out.push({
          id: c.id,
          platform,
          updated: c.updated_time,
          unread: c.unread_count || 0,
          customer: { id: cust.id, name: cust.name || cust.username || "", username: cust.username || "" },
          snippet: last ? (last.message || mediaLabel(last)) : "",
          fromUs: last ? isOurs(last.from) : false,
        });
      }
    } catch (e) {
      errors.push({ platform, error: e.message });
    }
  }
  out.sort((a, b) => (a.updated < b.updated ? 1 : -1));
  return { conversations: out, errors };
}

export async function getConversation(id) {
  const tok = await pageToken();
  const d = await graph(`/${id}`, tok, {
    fields: "id,updated_time,participants,messages.limit(40){id,message,from,created_time,story,shares{link},sticker,attachments{mime_type,name,image_data,file_url,video_data}}",
  });
  const cust = customerOf(d.participants);
  const messages = (d.messages?.data || [])
    .map((m) => ({
      id: m.id,
      text: m.message || "",
      label: m.message ? "" : mediaLabel(m),
      link: m.story?.reply_to?.link || m.story?.mention?.link || m.shares?.data?.[0]?.link || null,
      date: m.created_time,
      ours: isOurs(m.from),
      from: m.from?.name || m.from?.username || "",
      attachments: (m.attachments?.data || []).map((a) => ({
        name: a.name || a.mime_type || "vedhæftet",
        url: a.image_data?.url || a.file_url || null,
        image: !!a.image_data,
      })),
    }))
    .reverse();
  const lastCustomer = [...messages].reverse().find((m) => !m.ours);
  return {
    id: d.id,
    customer: { id: cust.id, name: cust.name || cust.username || "", username: cust.username || "" },
    messages,
    lastCustomerAt: lastCustomer?.date || null,
  };
}
