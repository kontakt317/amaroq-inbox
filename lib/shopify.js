// Ordreopslag i de tre Shopify-butikker.
// For hver butik (DK, SE, DE) sættes i Vercel enten:
//   SHOPIFY_DK_SHOP=amaroq-glamping-dk.myshopify.com  og  SHOPIFY_DK_TOKEN=shpat_...
// eller (app fra Shopify Dev Dashboard):
//   SHOPIFY_DK_SHOP=...  SHOPIFY_DK_CLIENT_ID=...  SHOPIFY_DK_CLIENT_SECRET=...
// Bruges samme app til alle butikker, kan SHOPIFY_CLIENT_ID og SHOPIFY_CLIENT_SECRET sættes én gang.
// Mangler en butik, springes den bare over.

const STORES = ["DK", "SE", "DE"];
const API = "2025-10";
const tokenCache = {};

const env = (name) => (process.env[name] || "").trim().replace(/^["']|["']$/g, "");

function config(key) {
  const shop = env(`SHOPIFY_${key}_SHOP`);
  if (!shop) return null;
  return {
    key,
    shop: shop.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    token: env(`SHOPIFY_${key}_TOKEN`),
    clientId: env(`SHOPIFY_${key}_CLIENT_ID`) || env("SHOPIFY_CLIENT_ID"),
    clientSecret: env(`SHOPIFY_${key}_CLIENT_SECRET`) || env("SHOPIFY_CLIENT_SECRET"),
  };
}

export function configuredStores() {
  return STORES.filter((k) => config(k));
}

async function accessToken(c) {
  if (c.token) return c.token;
  if (!c.clientId || !c.clientSecret) return null;
  const cached = tokenCache[c.key];
  if (cached && cached.until > Date.now()) return cached.token;
  const r = await fetch(`https://${c.shop}/admin/oauth/access_token`, {
    redirect: "manual",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret }),
  });
  const raw = await r.text();
  let d = {};
  try { d = JSON.parse(raw); } catch {}
  if (!r.ok || !d.access_token) {
    const page = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
    const info = `shop=${c.shop} id=${c.clientId.length}t secret=${c.clientSecret.length}t`;
    throw new Error(`Shopify ${c.key} nøgle: HTTP ${r.status} ${d.error || ""} ${d.error_description || page} (${info})`);
  }
  tokenCache[c.key] = { token: d.access_token, until: Date.now() + ((d.expires_in || 3600) - 300) * 1000 };
  return d.access_token;
}

const QUERY = `query($q:String!){ shop{ name myshopifyDomain } orders(first:5, query:$q, sortKey:CREATED_AT, reverse:true){ nodes{
  id name createdAt displayFinancialStatus displayFulfillmentStatus cancelledAt
  currentTotalPriceSet{shopMoney{amount currencyCode}}
  lineItems(first:10){nodes{title quantity variantTitle}}
  fulfillments(first:5){status displayStatus createdAt inTransitAt estimatedDeliveryAt deliveredAt trackingInfo(first:3){number url company}}
} } }`;

async function searchStore(c, q) {
  const token = await accessToken(c);
  if (!token) return null;
  const r = await fetch(`https://${c.shop}/admin/api/${API}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query: QUERY, variables: { q } }),
  });
  const raw = await r.text();
  let d = null;
  try { d = JSON.parse(raw); } catch {}
  if (!r.ok || !d || d.errors) {
    throw new Error(`Shopify ${c.key} ordrer: HTTP ${r.status} ${d ? JSON.stringify(d.errors).slice(0, 200) : raw.replace(/\s+/g, " ").slice(0, 120)}`);
  }
  const shop = d.data.shop;
  const store = c.shop.replace(".myshopify.com", "");
  return (d.data.orders.nodes || []).map((o) => ({
    ...o,
    store: c.key,
    shopName: shop.name,
    adminUrl: `https://admin.shopify.com/store/${store}/orders/${o.id.split("/").pop()}`,
  }));
}

// Søger først i den butik der passer til indbakken, så i de andre.
export async function findOrders({ email, numbers = [], mailbox }) {
  const first = { dk: "DK", se: "SE", de: "DE" }[mailbox] || "DE";
  const order = [first, ...STORES.filter((k) => k !== first)];
  let q = `email:"${(email || "").replace(/"/g, "")}"`;
  if (numbers.length) q = `(${q}) OR ` + numbers.map((n) => `name:"${n}"`).join(" OR ");
  const result = { orders: [], searched: [], errors: [] };
  for (const key of order) {
    const c = config(key);
    if (!c) continue;
    try {
      const found = await searchStore(c, q);
      if (found === null) continue;
      result.searched.push(key);
      result.orders.push(...found);
      if (found.length && key === first) break;
    } catch (e) {
      result.errors.push(e.message);
    }
  }
  return result;
}
