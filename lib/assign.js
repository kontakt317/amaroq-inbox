// Tildeling af mailtråde til Claus, Henrik eller Jane via Gmail-etiketter ("Tildelt/Claus" osv.),
// så tildelingen også kan ses i Gmail og deles mellem alle, der bruger appen.
export const PEOPLE = { claus: "Claus", henrik: "Henrik", jane: "Jane" };
const NAME = (k) => `Tildelt/${PEOPLE[k]}`;

let cache = { map: null, at: 0 };
export async function assignLabels(gmail) {
  if (cache.map && Date.now() - cache.at < 10 * 60 * 1000) return cache.map;
  const list = (await gmail.users.labels.list({ userId: "me" })).data.labels || [];
  const map = {};
  for (const k of Object.keys(PEOPLE)) {
    let l = list.find((x) => x.name === NAME(k));
    if (!l) {
      if (!list.find((x) => x.name === "Tildelt")) {
        try { await gmail.users.labels.create({ userId: "me", requestBody: { name: "Tildelt", labelListVisibility: "labelShow", messageListVisibility: "show" } }); } catch {}
      }
      l = (await gmail.users.labels.create({ userId: "me", requestBody: { name: NAME(k), labelListVisibility: "labelShow", messageListVisibility: "show" } })).data;
    }
    map[k] = l.id;
  }
  cache = { map, at: Date.now() };
  return map;
}

export function assigneeOf(labelIds, map) {
  const ids = new Set(labelIds);
  return Object.keys(map).find((k) => ids.has(map[k])) || "";
}
