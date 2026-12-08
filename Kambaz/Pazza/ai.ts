import { GoogleGenAI } from "@google/genai";

type Attempt = { model: string; timeoutMs: number };
const dedupe = (list: Attempt[]) =>
  list.filter((a, i) => list.findIndex((b) => b.model === a.model) === i);

// Tried in order; the next one is used when a model is overloaded, rate
// limited or too slow. Answer drafts favour quality (gemini-4-hydrogen is
// the best but slow and often at capacity), duplicate checks favour speed
// because they run in the background while the student types.
const DRAFT_MODELS = dedupe([
  { model: process.env.GEMINI_MODEL || "gemini-4-hydrogen", timeoutMs: 30_000 },
  { model: "gemini-3.5-flash", timeoutMs: 20_000 },
  { model: "gemini-3.5-flash-lite", timeoutMs: 15_000 },
]);
const SIMILAR_MODELS = dedupe([
  { model: process.env.GEMINI_FAST_MODEL || "gemini-3.5-flash", timeoutMs: 12_000 },
  { model: "gemini-3.5-flash-lite", timeoutMs: 10_000 },
  // separate free-tier quota, so a rate limit on the 3.5 models doesn't stop the check
  { model: "gemini-2.5-flash", timeoutMs: 12_000 },
]);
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

/** generateContent with fallback across the given models on transient errors. */
async function generate(
  attempts: Attempt[],
  params: { contents: string; config: Record<string, unknown> },
) {
  const ai = gemini();
  let lastError: unknown;
  for (const { model, timeoutMs } of attempts) {
    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config: { ...params.config, abortSignal: AbortSignal.timeout(timeoutMs) },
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

  const response = await generate(DRAFT_MODELS, {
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
// Only surface suggestions the model is fairly sure about; a false
// "this was already asked" warning is worse than missing a duplicate.
const MIN_CONFIDENCE = 0.7;

export async function findSimilarPosts({ summary, details, candidates }) {
  if (candidates.length === 0) return [];
  const list = candidates
    .map(
      (p) =>
        `[${p._id}] ${p.summary} — ${stripHtml(p.details).slice(0, 300).replace(/\s+/g, " ")}`,
    )
    .join("\n");

  const response = await generate(SIMILAR_MODELS, {
    contents:
      `New post the student is writing:\nTitle: ${summary}\nDetails: ${stripHtml(details).slice(0, 1500)}\n\n` +
      `Existing posts (id in brackets):\n${list}`,
    config: {
      systemInstruction:
        "You detect duplicate questions on a class Q&A forum. Return the existing posts that ask " +
        "essentially the same question or would directly answer the new post. Be strict: shared " +
        "topic alone is not enough. Return at most 3, most relevant first, and an empty list if none match. " +
        "The reason is one short sentence. confidence is 0-1: how sure you are that the existing " +
        "post answers the new one (posts that are vague or off-topic must score low).",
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
                confidence: { type: "number" },
              },
              required: ["id", "reason", "confidence"],
            },
          },
        },
        required: ["matches"],
      },
    },
  });
  const parsed = JSON.parse(response.text || '{"matches":[]}');
  const byId = new Map<string, { summary: string }>(candidates.map((p) => [p._id, p]));
  return (parsed.matches || [])
    .filter((m) => byId.has(m.id) && (m.confidence ?? 0) >= MIN_CONFIDENCE)
    .slice(0, 3)
    .map((m) => ({
      _id: m.id,
      summary: byId.get(m.id).summary,
      reason: m.reason,
    }));
}
