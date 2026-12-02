import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveOnce, type Reply } from "@/lib/chat/save-once";
import { saveTurn } from "@/lib/chat/store";

vi.mock("@/lib/chat/store", () => ({ saveTurn: vi.fn() }));

const turn = {
  personId: "person-1",
  chat: { id: "chat-1", isNew: true, title: "Hello there", privateMode: false },
  user: { content: "Hello there", attachments: null },
};

describe("saveOnce", () => {
  beforeEach(() => {
    vi.mocked(saveTurn).mockReset();
    vi.mocked(saveTurn).mockResolvedValue();
  });

  it("stores the turn with the reply as it stands when first called", async () => {
    const reply: Reply = { text: "", model: null, sources: null };
    const save = saveOnce(turn, reply);

    reply.text = "General Kenobi.";
    reply.model = "a/model:free";

    expect(await save()).toBe(true);
    expect(saveTurn).toHaveBeenCalledExactlyOnceWith({
      ...turn,
      assistant: { content: "General Kenobi.", model: "a/model:free", sources: null },
    });
  });

  it("stores a turn only once, however often and however closely it is asked", async () => {
    const save = saveOnce(turn, { text: "An answer.", model: null, sources: null });

    expect(await Promise.all([save(), save()])).toEqual([true, true]);
    expect(await save()).toBe(true);
    expect(saveTurn).toHaveBeenCalledTimes(1);
  });

  it("stores nothing when there is no answer text", async () => {
    const save = saveOnce(turn, { text: "", model: "a/model:free", sources: null });

    expect(await save()).toBe(false);
    expect(saveTurn).not.toHaveBeenCalled();
  });

  it("reports a failed save as false, logs it without the messages, and does not try again", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(saveTurn).mockRejectedValue(new Error("insert failed, params: Hello there, A secret answer."));
    const save = saveOnce(turn, { text: "A secret answer.", model: null, sources: null });

    expect(await save()).toBe(false);
    expect(await save()).toBe(false);

    expect(saveTurn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledExactlyOnceWith("[ural] POST /api/chat failed while saving the turn: Error");
    error.mockRestore();
  });
});
