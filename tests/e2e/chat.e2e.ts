import {
  ChatScreen,
  openApp,
  openSidebar,
  searchesMade,
  storedChats,
  storedMemories,
  storedMessages,
  watchPolicy,
} from "./support/app";
import type { Page } from "@playwright/test";
import { db, everythingStored } from "./support/db";
import { expect, fromAddress, test } from "./support/fixtures";

/*
 * The chat (PLAN.md sections 8.1 to 8.6), in a real browser against the real
 * server. OpenRouter and Tavily are local stand-ins (tests/mocks): a word in
 * double square brackets in a message tells the stand-in how to answer.
 */

test.describe("a chat (PLAN.md 8.1)", () => {
  test("a message is answered, and question and answer are saved", async ({ page }) => {
    const blocked = watchPolicy(page);
    await openApp(page);
    const chat = new ChatScreen(page);

    const answer = await chat.askAndRead("Which is the highest mountain of the Urals");

    expect(answer).toContain("Mock answer.");
    await expect(chat.questions).toHaveCount(1);
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);

    const stored = await storedMessages();
    expect(stored.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(stored[0].content).toBe("Which is the highest mountain of the Urals");
    expect(stored[1].model).toMatch(/:free$|^openrouter\/free$/);
    expect(blocked, "nothing was blocked by the Content Security Policy").toEqual([]);
  });

  test("a new chat is named after the first six words of its first message", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("one two three four five six seven eight");

    expect((await storedChats()).map((chat) => chat.title)).toEqual(["one two three four five six"]);
    const sidebar = await openSidebar(page);
    await expect(sidebar.getByRole("link", { name: "one two three four five six" })).toBeVisible();
  });

  test("the chat is still there after the page is loaded again", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("remember this conversation");

    await page.reload();

    await expect(chat.questions).toHaveCount(1);
    await expect(chat.questions.first()).toContainText("remember this conversation");
    await expect(chat.answers.first()).toContainText("Mock answer.");
  });

  test("a second message continues the same chat", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("first question");
    await chat.askAndRead("second question");

    expect(await storedChats()).toHaveLength(1);
    expect((await storedMessages()).map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
  });

  test("the daily counter goes up by one for an answered message", async ({ page }) => {
    await openApp(page);
    const counter = page.getByRole("banner").getByRole("status");
    await expect(counter).toHaveText(/^\d+\/50$/);

    // The stand-in starts every test at zero, and this is its one answer.
    await new ChatScreen(page).askAndRead("count this one");

    await expect(counter).toHaveText("1/50");
    await expect(counter).toHaveAccessibleName("1 of 50 free messages used today");
  });

  test("only free models are ever asked for", async ({ page }) => {
    await openApp(page);
    const answer = await new ChatScreen(page).askAndRead("[[echo-request]] which models");

    const models = [...answer.matchAll(/"([\w.-]+\/[\w.:-]+)"/g)].map((match) => match[1]);
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) expect(model).toMatch(/:free$|^openrouter\/free$/);
  });

  test("when the models cannot answer, the app says so in plain words and offers to try again", async ({
    page,
  }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.ask("[[down]] hello");

    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/busy right now|went wrong/)).toBeVisible();
    // The question is not lost.
    await expect(chat.questions.first()).toContainText("hello");
  });
});

test.describe("chats in the sidebar (PLAN.md 8.1)", () => {
  test("a chat can be renamed", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("a chat to rename");
    const sidebar = await openSidebar(page);

    await sidebar.getByRole("button", { name: "Actions for a chat to rename" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const title = page.getByRole("textbox", { name: "New title for a chat to rename" });
    await title.fill("The Urals");
    await title.press("Enter");

    await expect(sidebar.getByRole("link", { name: "The Urals" })).toBeVisible();
    expect((await storedChats()).map((chat) => chat.title)).toEqual(["The Urals"]);
  });

  test("a chat can be deleted, after a confirm step", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("a chat to delete");
    const sidebar = await openSidebar(page);

    await sidebar.getByRole("button", { name: "Actions for a chat to delete" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    // Nothing is deleted yet: the menu asks first.
    await expect(page.getByText("Delete this chat?")).toBeVisible();
    expect((await storedChats()).filter((chat) => !chat.deleted)).toHaveLength(1);
    await page.getByRole("menuitem", { name: "Delete" }).click();

    await expect(sidebar.getByRole("link", { name: "a chat to delete" })).toHaveCount(0);
    expect((await storedChats()).filter((chat) => !chat.deleted)).toHaveLength(0);
  });

  test("search finds a chat by a word in one of its messages", async ({ page, isMobile }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("tell me about the Narodnaya summit");
    await page.goto("/");

    if (isMobile) await page.getByRole("button", { name: "Search chats" }).click();
    await page.getByRole("combobox", { name: "Search chats" }).fill("narodnaya");
    await page.getByRole("option").first().click();

    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
    await expect(new ChatScreen(page).questions.first()).toContainText("Narodnaya");
  });

  test("one person never sees another person's chats", async ({ page, openBrowser }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("the owner's private question");
    const [{ id }] = await storedChats();
    await db().query(
      "insert into people (name, key_hash, intro_seen_at) values ('friend', $1, now())",
      [(await import("./support/db")).keyHash("friend-key")],
    );

    const other = await openBrowser();
    await openApp(other, "/", "friend-key");
    const sidebar = await openSidebar(other);
    await expect(sidebar.getByText("No chats yet.")).toBeVisible();

    const direct = await other.request.get(`/api/chats/${id}/messages`);
    expect(direct.status()).toBe(404);
  });
});

test.describe("web search (PLAN.md 8.3)", () => {
  test("the web chip searches, and the answer shows where it looked", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await page.getByRole("button", { name: "web", exact: true }).click();

    await chat.askAndRead("the history of the Ural mountains");

    expect(await searchesMade()).toHaveLength(1);
    const sources = chat.answers.last().getByRole("list", { name: "Sources" });
    await expect(sources.getByRole("link").first()).toBeVisible();
    // A source opens in a new tab and tells the other site nothing about this one.
    await expect(sources.getByRole("link").first()).toHaveAttribute("rel", /noopener/);
    expect((await storedMessages())[1].sources?.length).toBeGreaterThan(0);
  });

  test("a question about today is searched without asking", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("what is the latest news today");

    expect(await searchesMade()).toEqual(["what is the latest news today"]);
    await expect(chat.answers.last().getByRole("list", { name: "Sources" })).toBeVisible();
    await expect(page.getByText("Searching the web is needed for this.")).toHaveCount(0);
  });

  test("a follow-up is searched for what it means, not for its bare words", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("what is the latest news about the Ural mountains");
    await chat.askAndRead("cant you do that");

    // The second search carries what the conversation is about.
    const searches = await searchesMade();
    expect(searches).toHaveLength(2);
    expect(searches[1]).not.toBe("cant you do that");
    expect(searches[1]).toContain("Ural mountains");
    await expect(chat.answers.last().getByRole("list", { name: "Sources" })).toBeVisible();
    // The answer is still to what was typed.
    await expect(chat.answers.last()).toContainText("cant you do that");
  });

  test("when no rule sees the need, the model asks for the search itself", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("where is liverpool in the league [[search:Liverpool Premier League position]]");

    expect(await searchesMade()).toEqual(["Liverpool Premier League position"]);
    await expect(chat.answers.last().getByRole("list", { name: "Sources" })).toBeVisible();
    // The request for the search is never shown, only the answer given with the results.
    await expect(chat.answers.last()).toContainText("Mock answer");
    await expect(chat.answers.last()).not.toContainText("search>");
    expect((await storedMessages())[1].content).not.toContain("search>");
  });

  test("thanks after a searched answer are not searched", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("what is the latest news about the Ural mountains");
    await chat.askAndRead("thanks a lot");

    expect(await searchesMade()).toHaveLength(1);
  });

  test("an ordinary question is not searched", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("why is the sky blue");

    expect(await searchesMade()).toHaveLength(0);
  });

  test("an emergency is answered at once, without a search first", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("my friend is not breathing right now, what do I do");

    expect(await searchesMade()).toHaveLength(0);
  });
});

test.describe("what the model is told (PLAN.md 9 and 11)", () => {
  test("the emergency number of the visitor's country is in the instructions", async ({ page, ip }) => {
    await page.setExtraHTTPHeaders({ ...fromAddress(ip), "x-vercel-ip-country": "DK" });
    await openApp(page);

    const instructions = await new ChatScreen(page).askAndRead("[[echo-system]] hello");

    expect(instructions).toContain("112");
    expect(instructions).toContain("ural");
  });

  test("the country is used for that one answer and stored nowhere", async ({ page, ip }) => {
    await page.setExtraHTTPHeaders({ ...fromAddress(ip), "x-vercel-ip-country": "NZ" });
    await openApp(page);
    await new ChatScreen(page).askAndRead("hello there");

    const stored = await everythingStored();
    expect(stored).not.toContain(ip);
    expect(stored).not.toMatch(/"NZ"|New Zealand/);
  });
});

test.describe("memory (PLAN.md 8.6)", () => {
  test("what the model wants remembered is saved, and its tags never show", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);

    const answer = await chat.askAndRead("[[memory:prefers short answers]] hi");

    expect(answer).not.toContain("<memory");
    expect(answer).not.toContain("</memory");
    expect(await storedMemories()).toEqual(["prefers short answers"]);
    expect((await storedMessages())[1].content).not.toContain("<memory");
  });

  test("the memory page shows what is remembered and lets the person delete it", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("[[memory:lives near mountains]] hi");

    const sidebar = await openSidebar(page);
    await sidebar.getByRole("link", { name: "Memory", exact: true }).click();
    await expect(page.getByText("lives near mountains", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Forget: lives near mountains" }).click();

    await expect(page.getByText("lives near mountains", { exact: true })).toHaveCount(0);
    expect(await storedMemories()).toEqual([]);
  });

  test("what is remembered is given to the model in the next chat", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("[[memory:has a dog called Bjarke]] hi");
    await page.goto("/");

    const instructions = await chat.askAndRead("[[echo-system]] what do you know");

    expect(instructions).toContain("has a dog called Bjarke");
  });
});

test.describe("incognito chat", () => {
  /** Switches the new chat to incognito. */
  async function goIncognito(page: Page): Promise<ChatScreen> {
    await openApp(page);
    await page.getByRole("button", { name: "Incognito", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Incognito chat" })).toBeVisible();
    return new ChatScreen(page);
  }

  test("says clearly that nothing is saved and that there is no way back", async ({ page }) => {
    await goIncognito(page);

    await expect(page.getByRole("status").filter({ hasText: "Incognito" })).toContainText("nothing is saved");
    await expect(page.getByText(/Nothing in this chat is saved/)).toBeVisible();
    await expect(page.getByText(/gone\s+for good and you can never come back to it/)).toBeVisible();
  });

  test("stores nothing: no chat, no message, no memory, and no place in the list", async ({ page }) => {
    const chat = await goIncognito(page);

    await chat.askAndRead("[[memory:has a secret plan]] my secret is zebra-violin-4471");
    await chat.askAndRead("a second message");

    expect(await storedChats()).toEqual([]);
    expect(await storedMessages()).toEqual([]);
    expect(await storedMemories()).toEqual([]);
    expect(await everythingStored()).not.toContain("zebra-violin-4471");
    await expect(page).toHaveURL("/");
    const sidebar = await openSidebar(page);
    await expect(sidebar.getByText("No chats yet.")).toBeVisible();
  });

  test("the conversation still hangs together: earlier turns are sent along from the browser", async ({ page }) => {
    const chat = await goIncognito(page);
    await chat.askAndRead("first question");

    const request = await chat.askAndRead("[[echo-request]] second question");

    expect(request).toMatch(/"role":\s*"assistant"/);
    expect([...request.matchAll(/"role":\s*"user"/g)]).toHaveLength(2);
  });

  test("what ural remembers about the person is not used in it", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("[[memory:has a dog called Bjarke]] hi");
    await page.goto("/");
    await page.getByRole("button", { name: "Incognito", exact: true }).click();

    const instructions = await new ChatScreen(page).askAndRead("[[echo-system]] what do you know");

    expect(instructions).not.toContain("Bjarke");
    expect(instructions).toContain("incognito chat");
  });

  test("leaving asks first; staying keeps the chat, leaving ends it for good", async ({ page }) => {
    const chat = await goIncognito(page);
    await chat.askAndRead("something only for now");

    const sidebar = await openSidebar(page);
    await sidebar.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toContainText("gone for good");
    await page.getByRole("button", { name: "Stay" }).click();
    await expect(page).toHaveURL("/");
    await expect(chat.answers).toHaveCount(1);

    await (await openSidebar(page)).getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Leave" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    // Going back does not bring it back.
    await page.goBack();
    await expect(chat.box).toBeVisible();
    await expect(chat.answers).toHaveCount(0);
    await expect(page.getByText("nothing is saved")).toHaveCount(0);
  });

  test("it can only be switched on for a new, empty chat", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await expect(page.getByRole("button", { name: "Incognito", exact: true })).toBeVisible();

    await chat.askAndRead("an ordinary chat");

    await expect(page.getByRole("button", { name: "Incognito", exact: true })).toHaveCount(0);
  });
});

test.describe("uploads (PLAN.md 8.4)", () => {
  test("a text file travels with the message, and only its name and type are stored", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Notes\n\nThe password of the day is zebra-violin-4471.\n"),
    });
    await expect(page.getByRole("list", { name: "Attached files" }).getByText("notes.md")).toBeVisible();

    // The stand-in answers with the shape of the request it got, without its
    // text, so nothing of the file can come back in the answer.
    const typed = "[[echo-request]] what does this file say";
    const request = await chat.askAndRead(typed);
    // The message that reached the model is longer than what was typed: the file is in it.
    const lengths = [...request.matchAll(/"content":\s*(\d+)/g)].map((match) => Number(match[1]));
    expect(lengths.at(-1)).toBeGreaterThan(typed.length + 40);

    const [question] = await storedMessages();
    expect(question.content).toBe(typed);
    expect(question.attachments).toEqual([{ name: "notes.md", type: "text/markdown" }]);
    expect(await everythingStored()).not.toContain("zebra-violin-4471");
    // The chip stays on the question, also after loading the page again.
    await page.reload();
    await expect(chat.questions.first().getByText("notes.md")).toBeVisible();
  });

  test("an image is sent to a model that can see, and is not stored", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    // A real picture, made in the page: a 64 by 64 grey square.
    const png = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#888";
      context.fillRect(0, 0, 64, 64);
      const blob = await new Promise<Blob>((done) => canvas.toBlob((made) => done(made!), "image/png"));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    await page.locator('input[type="file"]').setInputFiles({
      name: "square.png",
      mimeType: "image/png",
      buffer: Buffer.from(png),
    });
    await expect(page.getByRole("list", { name: "Attached files" }).getByText("square.png")).toBeVisible();

    await chat.askAndRead("what is in this picture");

    const [question, answer] = await storedMessages();
    expect(question.attachments?.map((file) => file.name)).toEqual(["square.png"]);
    expect(await everythingStored()).not.toContain("base64");
    // The stand-in's catalog marks which free models take images; one of them answered.
    expect(answer.model).toMatch(/:free$|^openrouter\/free$/);
  });

  test("a file that cannot be read is left out, with a plain sentence saying why", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles({
      name: "archive.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from([0, 1, 2, 3, 0, 255, 254, 0, 0, 7]),
    });

    await expect(page.getByText(/archive\.bin cannot be read/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Attached files" })).toHaveCount(0);
  });

  test("no microphone is offered where speech cannot be recognised on the device", async ({ page }) => {
    await openApp(page);
    await expect(new ChatScreen(page).box).toBeVisible();

    await expect(page.getByRole("button", { name: /Speak|listening/i })).toHaveCount(0);
  });
});
