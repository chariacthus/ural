import { z } from "zod";

/*
 * The contract between the browser and the chat API. Both sides import this
 * file, so it must stay free of server-only code.
 *
 * Routes (PLAN.md section 10):
 *   POST   /api/chat                 ChatRequest -> a stream of StreamEvent lines
 *   GET    /api/chats                { chats: ChatSummary[] }
 *   PATCH  /api/chats/[id]           ChatChange -> { chat: ChatSummary }
 *   DELETE /api/chats/[id]           204
 *   GET    /api/chats/[id]/messages  { chat: ChatSummary, messages: ChatMessage[] }
 *   POST   /api/search { q }         { hits: SearchHit[] }   (a POST so that what
 *                                    was searched for is never in a logged address)
 *   GET    /api/usage                { usage: UsageInfo | null }
 *   GET    /api/models               { models: ModelInfo[] }
 */

/* ---------- limits ---------- */

/** Longest message a person can type. */
export const MAX_TEXT_CHARS = 20_000;

/** Total text taken from attached files in one message (PLAN.md section 8.4). */
export const MAX_FILE_TEXT_CHARS = 100_000;

/** Images per message, and the size of each as a data URL. Vercel refuses request bodies over 4.5 MB. */
export const MAX_IMAGES = 4;
export const MAX_IMAGE_DATA_URL_CHARS = 1_000_000;

/** Text files per message. */
export const MAX_TEXT_FILES = 6;

export const MAX_TITLE_CHARS = 120;
export const MAX_SEARCH_CHARS = 100;

/* ---------- POST /api/chat ---------- */

const fileName = z.string().min(1).max(200);
const fileType = z.string().max(100);

/** An image, already resized in the browser, as a data URL. Never stored. */
export const ImageAttachment = z.object({
  kind: z.literal("image"),
  name: fileName,
  type: fileType,
  dataUrl: z
    .string()
    .max(MAX_IMAGE_DATA_URL_CHARS)
    .regex(/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/),
});

/** The text of a PDF, text or code file, extracted in the browser. Never stored. */
export const TextAttachment = z.object({
  kind: z.literal("text"),
  name: fileName,
  type: fileType,
  text: z.string().max(MAX_FILE_TEXT_CHARS),
});

export const Attachment = z.discriminatedUnion("kind", [ImageAttachment, TextAttachment]);
export type Attachment = z.infer<typeof Attachment>;

/** How much earlier conversation an incognito chat may send along (it is stored nowhere, so the browser brings it). */
export const MAX_HISTORY_TURNS = 200;
export const MAX_HISTORY_TURN_CHARS = 60_000;

export const HistoryTurn = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_HISTORY_TURN_CHARS),
});
export type HistoryTurn = z.infer<typeof HistoryTurn>;

export const ChatRequest = z
  .object({
    /** Absent for the first message of a new chat. */
    chatId: z.uuid().optional(),
    text: z.string().max(MAX_TEXT_CHARS),
    attachments: z.array(Attachment).max(MAX_IMAGES + MAX_TEXT_FILES).optional(),
    /** The person pressed the "web" chip. */
    web: z.boolean().optional(),
    /** "auto" (or absent) lets ural pick; otherwise the id of a free model. */
    model: z.string().min(1).max(200).optional(),
    /** Only read when this request starts a new chat. */
    privateMode: z.boolean().optional(),
    /**
     * An incognito chat: nothing of it is stored, not the chat, not the
     * messages, not a memory. `history` is the conversation so far, kept by
     * the browser; it is only read for an incognito chat.
     */
    incognito: z.boolean().optional(),
    history: z.array(HistoryTurn).max(MAX_HISTORY_TURNS).optional(),
  })
  .refine((r) => !(r.incognito && r.chatId))
  .refine((r) => r.text.trim().length > 0 || (r.attachments?.length ?? 0) > 0)
  .refine((r) => (r.attachments ?? []).filter((a) => a.kind === "image").length <= MAX_IMAGES)
  .refine(
    (r) =>
      (r.attachments ?? []).reduce((n, a) => n + (a.kind === "text" ? a.text.length : 0), 0) <=
      MAX_FILE_TEXT_CHARS,
  );
export type ChatRequest = z.infer<typeof ChatRequest>;

/** Why an answer could not be given. The browser turns the code into words. */
export type ChatErrorCode =
  | "limit" // today's free requests are used up
  | "busy" // every model we tried is busy or down
  | "no-private" // private mode is on and no free model offers zero data retention
  | "too-long" // the conversation does not fit the model
  | "blocked" // the provider refused the content
  | "setup" // the OpenRouter key is missing, invalid or blocked
  | "unknown";

/**
 * POST /api/chat answers with `application/x-ndjson`: one JSON object per
 * line, in this order: one `start`, optionally `searching` and one `sources`,
 * any number of `delta`, then exactly one `done` or `error`.
 */
export type StreamEvent =
  /** `chat` is null for an incognito chat: there is no stored chat. */
  | { type: "start"; chat: ChatSummary | null; isNew: boolean }
  /** ural is searching the web before it answers. */
  | { type: "searching" }
  | { type: "sources"; sources: Source[] }
  | { type: "delta"; text: string }
  | {
      type: "done";
      /** The model that answered. */
      model: string | null;
      /** False if the answer was cut off before the model finished. */
      complete: boolean;
      /** How many new memories were saved from this answer. */
      memories: number;
    }
  | { type: "error"; code: ChatErrorCode; resetsAt?: string };

/** In-app wording for each error. `{time}` is the local time the limit resets. */
export const CHAT_ERROR_TEXT: Record<ChatErrorCode, string> = {
  limit: "Today's free messages are used up. They come back at {time}.",
  busy: "The models are busy right now. Try again in a moment.",
  "no-private":
    "No free model can answer in private mode right now. Choose another model, or turn private mode off for this chat.",
  "too-long": "This is too long for the model. Try a shorter message or start a new chat.",
  blocked: "The model's provider declined to answer that.",
  setup: "ural isn't set up yet: the owner needs to check the OpenRouter key and its privacy settings.",
  unknown: "Something went wrong. Try again.",
};

/* ---------- data shapes ---------- */

export type ChatSummary = {
  id: string;
  title: string;
  privateMode: boolean;
  /** ISO timestamp. */
  updatedAt: string;
};

/** What is kept of an attachment: its name and type, never its data. */
export type AttachmentInfo = { name: string; type: string };

/** A web result that was given to the model. */
export type Source = { title: string; url: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  attachments: AttachmentInfo[] | null;
  sources: Source[] | null;
  createdAt: string;
};

export const ChatChange = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_CHARS).optional(),
    privateMode: z.boolean().optional(),
  })
  .refine((c) => c.title !== undefined || c.privateMode !== undefined);
export type ChatChange = z.infer<typeof ChatChange>;

export const SearchRequest = z.object({ q: z.string().max(MAX_SEARCH_CHARS) });

export type SearchHit = {
  chatId: string;
  title: string;
  /** A short piece of the matching message, or null if the title matched. */
  snippet: string | null;
  updatedAt: string;
};

/** Free-model requests used today (PLAN.md section 8.7). */
export type UsageInfo = {
  used: number;
  limit: number;
  /** ISO timestamp of the next reset (midnight UTC). */
  resetsAt: string;
};

/** A free model a person can choose instead of "auto". */
export type ModelInfo = {
  id: string;
  name: string;
  /** Accepts images. */
  vision: boolean;
  /** Has a zero-data-retention provider, so it works in private mode. */
  private: boolean;
};

/** The value of the model chip when ural picks. */
export const AUTO_MODEL = "auto";

/** A new chat's title: the first 6 words of the first message (PLAN.md section 8.1). */
export function titleFromText(text: string, fallback = "New chat"): string {
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const title = words.join(" ").slice(0, MAX_TITLE_CHARS);
  return title || fallback;
}
