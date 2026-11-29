import { GoogleGenAI } from "@google/genai";

// Tried in order; the next one is used when a model is overloaded or rate limited.
const MODELS = [
  process.env.GEMINI_MODEL || "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
].filter((m, i, all) => all.indexOf(m) === i);
let client: GoogleGenAI | null = null;

/** No API key configured (HTTP 503 to the browser). */
export class AiUnavailableError extends Error {}
/** Gemini itself failed or is overloaded (HTTP 502 to the browser). */
export class AiUpstreamError extends Error {}

function gemini() {
  if (!process.env.GEMINI_API_KEY) {
    throw new AiUnavailableError("GEMINI_API_KEY is not set on the server");
  }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

export const stripHtml = (html = "") =>
  html
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const RETRYABLE = [429, 500, 503, 504];
// Per-model time budget so an overloaded model fails over quickly.
const ATTEMPT_TIMEOUT_MS = 20_000;

/** generateContent with fallback across MODELS on transient errors. */
async function generate(params: { contents: string; config: Record<string, unknown> }) {
  const ai = gemini();
  let lastError: unknown;
  for (const model of MODELS) {
    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config: { ...params.config, abortSignal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) },
      });
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number }).status;
      // timeouts/network errors have no status: try the next model too
      if (status && !RETRYABLE.includes(status)) break;
      console.warn(`Gemini ${model} failed (${status ?? (e as Error).message}), trying next model`);
    }
  }
  console.error("Gemini request failed:", (lastError as Error)?.message);
  throw new AiUpstreamError("The AI service is busy right now. Please try again in a moment.");
}

/**
 * Draft an answer to a Pazza question. Returns simple HTML that the
 * rich text editor can load; the user reviews and edits it before posting.
 */
export async function draftAnswer({ courseName, post, answers, discussions, asInstructor }) {
  const thread = [
    `Question title: ${post.summary}`,
    `Question details:\n${stripHtml(post.details)}`,
    ...answers.map(
      (a) => `Existing ${a.kind.toLowerCase()} answer:\n${stripHtml(a.content)}`,
    ),
    ...discussions.map((d) => `Follow-up comment: ${d.text}`),
  ].join("\n\n");

  const response = await generate({
    contents: thread,
    config: {
      systemInstruction:
        `You help draft answers on Pazza, a class Q&A forum for the course "${courseName}". ` +
        `Write the answer as ${asInstructor ? "the course instructor" : "a helpful classmate"}. ` +
        "Be accurate, concise and friendly. If the question is about course logistics " +
        "(deadlines, grading, policies) that you cannot know, say so and suggest asking the instructor " +
        "instead of inventing details. For homework, explain concepts and point in the right direction " +
        "rather than giving a full solution. Output only the answer body as simple HTML using " +
        "<p>, <ul>, <ol>, <li>, <strong>, <em>, <code> and <pre> tags. No headings, no preamble.",
      temperature: 0.4,
    },
  });
  return (response.text || "")
    .replace(/^```(?:html)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
}

/**
 * Given a draft post and the existing posts the user can see, return the
 * existing posts that likely ask the same thing.
 */
export async function findSimilarPosts({ summary, details, candidates }) {
  if (candidates.length === 0) return [];
  const list = candidates
    .map(
      (p) =>
        `[${p._id}] ${p.summary} — ${stripHtml(p.details).slice(0, 300).replace(/\s+/g, " ")}`,
    )
    .join("\n");

  const response = await generate({
    contents:
      `New post the student is writing:\nTitle: ${summary}\nDetails: ${stripHtml(details).slice(0, 1500)}\n\n` +
      `Existing posts (id in brackets):\n${list}`,
    config: {
      systemInstruction:
        "You detect duplicate questions on a class Q&A forum. Return the existing posts that ask " +
        "essentially the same question or would directly answer the new post. Be strict: shared " +
        "topic alone is not enough. Return at most 3, most relevant first, and an empty list if none match. " +
        "The reason is one short sentence.",
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object",
        properties: {
          matches: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                reason: { type: "string" },
              },
              required: ["id", "reason"],
            },
          },
        },
        required: ["matches"],
      },
    },
  });
  const parsed = JSON.parse(response.text || '{"matches":[]}');
  const byId = new Map(candidates.map((p) => [p._id, p]));
  return (parsed.matches || [])
    .filter((m) => byId.has(m.id))
    .slice(0, 3)
    .map((m) => ({
      _id: m.id,
      summary: byId.get(m.id).summary,
      reason: m.reason,
    }));
}
