import { expect, it, vi } from "vite-plus/test";
import { fakeTimers } from "../../test/render";
import { installTaskOverviewHold } from "./taskOverviewHold";

it("opens once after one uninterrupted second of Command, including while editing", () => {
  using _clock = fakeTimers();
  const field = document.createElement("textarea");
  document.body.append(field);
  let opens = 0;
  const stop = installTaskOverviewHold(
    "Meta",
    () => true,
    () => opens++,
  );
  const key = (type: "keydown" | "keyup", key: string, extra?: KeyboardEventInit) =>
    field.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...extra }),
    );
  try {
    key("keydown", "Meta");
    vi.advanceTimersByTime(999);
    expect(opens).toBe(0);
    expect(key("keydown", "Meta", { repeat: true })).toBe(true);
    vi.advanceTimersByTime(1);
    key("keyup", "Meta");
    expect(opens).toBe(1);

    for (const interrupt of [
      () => key("keyup", "Meta"),
      () => {
        key("keydown", "k", { metaKey: true });
        key("keyup", "k");
      },
      () => field.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })),
      () => window.dispatchEvent(new Event("blur")),
      () => document.dispatchEvent(new Event("visibilitychange")),
    ]) {
      key("keydown", "Meta");
      vi.advanceTimersByTime(500);
      interrupt();
      vi.advanceTimersByTime(1000);
      key("keyup", "Meta");
      expect(opens).toBe(1);
    }
    key("keydown", "Shift");
    key("keydown", "Meta", { shiftKey: true });
    vi.advanceTimersByTime(1000);
    expect(opens).toBe(1);
  } finally {
    stop();
    field.remove();
  }
});
