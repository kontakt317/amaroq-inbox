import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";

export const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6";

// Vidensbase og tone ligger som tekstfiler i mappen "content" i GitHub.
export function readContent(name) {
  try {
    return fs.readFileSync(path.join(process.cwd(), "content", name), "utf8");
  } catch {
    return "";
  }
}

export async function ask(prompt, maxTokens = 2000) {
  const msg = await anthropic.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  });
  return msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

export function parseJson(text) {
  const t = text.replace(/```json|```/g, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return JSON.parse(t.slice(a, b + 1));
}
