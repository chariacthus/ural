import { describe, expect, it } from "vitest";
import { personRef } from "@/lib/chat/person-ref";

describe("personRef", () => {
  const ada = "3f0e8f3a-52a1-4c7e-9d0b-2a6f0c1d9e11";
  const bob = "9b7c2d10-0f4e-4a67-8c3d-5e1f7a2b6c44";

  it("is 16 hex characters that do not contain the id", () => {
    expect(personRef(ada)).toMatch(/^[0-9a-f]{16}$/);
    expect(ada.replaceAll("-", "")).not.toContain(personRef(ada));
  });

  it("is the same every time for one person and different for another", () => {
    expect(personRef(ada)).toBe(personRef(ada));
    expect(personRef(ada)).not.toBe(personRef(bob));
  });
});
