import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from "@playwright/test";
import { hydrated } from "./entry";
import { OWNER_KEY } from "./env";
import { SAME_ORIGIN, signIn } from "./fixtures";

/*
 * The admin page (PLAN.md section 8.9) as the owner uses it, and the admin
 * API as the page calls it.
 */

/** A generated key: 7 groups of 4 lowercase base32 characters (140 random bits). */
export const KEY_SHAPE = /^[a-z2-7]{4}(-[a-z2-7]{4}){6}$/;

export class AdminPage {
  readonly heading: Locator;
  readonly newName: Locator;
  readonly createButton: Locator;
  /** The box that shows a new key, once. */
  readonly newKey: Locator;
  readonly rows: Locator;

  constructor(readonly page: Page) {
    this.heading = page.getByRole("heading", { name: "Admin", exact: true });
    this.newName = page.getByRole("textbox", { name: /new person/i });
    this.createButton = page.getByRole("button", { name: /create/i });
    // In the page itself: the top bar has a status of its own (the daily counter).
    this.newKey = page.getByRole("main").getByRole("status");
    this.rows = page.getByRole("main").getByRole("listitem");
  }

  /** Signs the owner in and opens the admin page. */
  async openAsOwner(): Promise<void> {
    await signIn(this.page.request, OWNER_KEY);
    await this.open();
  }

  async open(): Promise<void> {
    await this.page.goto("/admin");
    await expect(this.rows.first()).toBeVisible();
    await hydrated(this.newName);
  }

  /** The row of the person with exactly this name. */
  row(name: string): Locator {
    return this.rows.filter({ has: this.page.getByText(name, { exact: true }) });
  }

  /** The on/off switch of a person. */
  switchOf(name: string): Locator {
    return this.row(name).getByRole("switch");
  }

  /** Creates a person through the page and returns the key it shows. */
  async create(name: string): Promise<string> {
    await this.newName.fill(name);
    await this.createButton.click();
    await expect(this.newKey).toBeVisible();
    return this.shownKey();
  }

  /** The key in the "shown once" box. */
  async shownKey(): Promise<string> {
    return (await this.newKey.getByRole("code").innerText()).trim();
  }
}

/** A person as the admin API describes them. */
export type ApiPerson = {
  id: string;
  name: string;
  isAdmin: boolean;
  active: boolean;
  createdAt: string;
  lastSeenAt: string | null;
};

/** The admin API, called the way the admin page calls it. */
export class AdminApi {
  constructor(readonly api: APIRequestContext) {}

  list(): Promise<APIResponse> {
    return this.api.get("/api/admin/people");
  }

  create(body: unknown): Promise<APIResponse> {
    return this.api.post("/api/admin/people", { data: body, headers: SAME_ORIGIN });
  }

  change(id: string, body: unknown): Promise<APIResponse> {
    return this.api.patch(`/api/admin/people/${id}`, { data: body, headers: SAME_ORIGIN });
  }

  /** Creates a person and returns them with their key; fails the test otherwise. */
  async person(name: string): Promise<{ person: ApiPerson; key: string }> {
    const response = await this.create({ name });
    expect(response.status(), "creating a person").toBe(201);
    return response.json();
  }
}

/** Signs an API client in as the owner and gives it the admin API. */
export async function ownerApi(api: APIRequestContext): Promise<AdminApi> {
  await signIn(api, OWNER_KEY);
  return new AdminApi(api);
}
