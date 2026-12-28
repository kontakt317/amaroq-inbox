import { google } from "googleapis";
import { getServerSession } from "next-auth";
import { Readable } from "stream";
import { authOptions } from "../pages/api/auth/[...nextauth]";
import { readContent } from "./claude";

// Vidensbase og tone gemmes som tekstfiler i Google Drive (kun filer appen selv har lavet).
// Første gang kopieres teksten fra mappen "content" i GitHub.
export const FILES = {
  kb: { name: "amaroq-inbox-vidensbase.md", seed: "vidensbase.md" },
  tone: { name: "amaroq-inbox-tone.md", seed: "tone.md" },
};

async function driveFor(req, res) {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.accessToken) return null;
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ access_token: session.accessToken });
  return google.drive({ version: "v3", auth });
}

async function findFile(drive, name) {
  const r = await drive.files.list({
    q: `name = '${name}' and trashed = false`,
    fields: "files(id, modifiedTime)",
    spaces: "drive",
    pageSize: 1,
    orderBy: "modifiedTime desc",
  });
  return r.data.files?.[0] || null;
}

async function readFile(drive, id) {
  const r = await drive.files.get({ fileId: id, alt: "media" }, { responseType: "text" });
  return typeof r.data === "string" ? r.data : String(r.data || "");
}

async function writeFile(drive, key, text, existingId) {
  const media = { mimeType: "text/markdown", body: Readable.from([text]) };
  if (existingId) {
    const r = await drive.files.update({ fileId: existingId, media, fields: "id, modifiedTime" });
    return r.data;
  }
  const r = await drive.files.create({
    requestBody: { name: FILES[key].name, mimeType: "text/markdown" },
    media,
    fields: "id, modifiedTime",
  });
  return r.data;
}

function why(e) {
  const code = e?.code || e?.response?.status;
  const msg = String(e?.message || "");
  if (code === 403 && /has not been used|is disabled|accessNotConfigured/i.test(msg)) return "drive_api_off";
  if (code === 403 || code === 401) return "no_scope";
  return "error";
}

// Læser en tekst. Fejler Drive, bruges teksten fra GitHub, så udkast altid virker.
export async function loadText(req, res, key) {
  const fallback = readContent(FILES[key].seed);
  try {
    const drive = await driveFor(req, res);
    if (!drive) return { text: fallback, editable: false, reason: "no_session" };
    const f = await findFile(drive, FILES[key].name);
    if (!f) {
      const created = await writeFile(drive, key, fallback);
      return { text: fallback, editable: true, id: created.id, modified: created.modifiedTime };
    }
    return { text: await readFile(drive, f.id), editable: true, id: f.id, modified: f.modifiedTime };
  } catch (e) {
    console.error("Drive read", e?.message);
    return { text: fallback, editable: false, reason: why(e) };
  }
}

export async function saveText(req, res, key, text) {
  const drive = await driveFor(req, res);
  if (!drive) throw Object.assign(new Error("Log ind igen"), { code: 401 });
  const f = await findFile(drive, FILES[key].name);
  return writeFile(drive, key, text, f?.id);
}

// Tilføjer en linje under overskriften "Tilføjet fra appen".
export async function appendFact(req, res, fact) {
  const cur = await loadText(req, res, "kb");
  if (!cur.editable) throw Object.assign(new Error(cur.reason), { reason: cur.reason });
  const heading = "## Tilføjet fra appen";
  const date = new Date().toISOString().slice(0, 10);
  const line = `- ${fact.replace(/\s+/g, " ").trim()} (${date})`;
  let text = cur.text.replace(/\s+$/, "");
  text = text.includes(heading) ? text + "\n" + line + "\n" : text + "\n\n" + heading + "\n" + line + "\n";
  return saveText(req, res, "kb", text);
}
