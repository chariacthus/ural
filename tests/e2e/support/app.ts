import type { Locator, Page } from "@playwright/test";
import { db } from "./db";
import { OWNER_KEY, TAVILY_PORT } from "./env";
import { expect, signIn } from "./fixtures";

/*
 * Helpers for tests that work inside the app: signing in without the entry
 * screen, the chat screen, and the stand-ins for OpenRouter and Tavily.
 */

/** Signs this page's browser in (as the owner unless told otherwise) and opens a page of the app. */
export async function openApp(page: Page, path = "/", key = OWNER_KEY): Promise<void> {
  await signIn(page.request, key);
  await page.goto(path);
  await expect(page.getByRole("banner")).toBeVisible();
}

/** What the stand-in for Tavily was asked to search for. */
export async function searchesMade(): Promise<string[]> {
  const response = await fetch(`http://127.0.0.1:${TAVILY_PORT}/__mock/requests`);
  const { queries } = (await response.json()) as { queries: unknown[] };
  return queries.map((query) => (typeof query === "string" ? query : JSON.stringify(query)));
}

/** The main navigation. On a phone it is behind the menu button. */
export async function openSidebar(page: Page): Promise<Locator> {
  const nav = page.getByRole("navigation", { name: "Main" });
  // Only a phone hides the navigation behind the menu button. On a wide
  // screen that button folds the sidebar away instead, so it must not be
  // pressed just because the page has not finished appearing.
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  if (phone && !(await nav.isVisible())) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
  }
  await expect(nav).toBeVisible();
  return nav;
}

/** Goes to the admin page the way a person does: through the navigation. */
export async function goToAdmin(page: Page): Promise<void> {
  const sidebar = await openSidebar(page);
  await sidebar.getByRole("link", { name: "Admin", exact: true }).click();
}

export class ChatScreen {
  readonly box: Locator;
  readonly questions: Locator;
  readonly answers: Locator;

  constructor(readonly page: Page) {
    this.box = page.getByRole("textbox", { name: "Message ural" });
    this.questions = page.locator("li").filter({ has: page.getByText("You said:", { exact: true }) });
    this.answers = page.locator("li").filter({ has: page.getByText("ural said:", { exact: true }) });
  }

  /** Types a message and sends it with Enter. */
  async ask(text: string): Promise<void> {
    await expect(this.box).toBeEnabled();
    await this.box.fill(text);
    await this.box.press("Enter");
  }

  /** Waits until that many answers are complete: each finished answer gets a copy button. */
  async answered(count = 1): Promise<void> {
    await expect(this.page.getByRole("button", { name: "Copy answer" })).toHaveCount(count, {
      timeout: 15_000,
    });
  }

  /** Asks and waits for the whole answer. Returns the answer's text. */
  async askAndRead(text: string): Promise<string> {
    const before = await this.page.getByRole("button", { name: "Copy answer" }).count();
    await this.ask(text);
    await this.answered(before + 1);
    return this.answers.last().innerText();
  }
}

export type StoredMessage = {
  role: string;
  content: string;
  model: string | null;
  attachments: { name: string; type: string }[] | null;
  sources: { title: string; url: string }[] | null;
};

export async function storedMessages(): Promise<StoredMessage[]> {
  const { rows } = await db().query<StoredMessage>(
    "select role, content, model, attachments, sources from messages order by created_at, role desc",
  );
  return rows;
}

export async function storedChats(): Promise<{ id: string; title: string; deleted: boolean }[]> {
  const { rows } = await db().query<{ id: string; title: string; deleted: boolean }>(
    "select id, title, deleted_at is not null as deleted from chats order by created_at",
  );
  return rows;
}

export async function storedMemories(): Promise<string[]> {
  const { rows } = await db().query<{ text: string }>("select text from memories order by created_at");
  return rows.map((row) => row.text);
}

/** Messages a browser prints when the Content Security Policy blocked something. */
export function watchPolicy(page: Page): string[] {
  const blocked: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) blocked.push(message.text());
  });
  return blocked;
}
