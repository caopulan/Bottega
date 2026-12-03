import { expect, it, vi } from "vite-plus/test";
import { fakeTimers } from "../../test/render";
import { installTaskOverviewHold } from "./taskOverviewHold";

it("holds the overview open from 500 ms until Command is released, including while editing", () => {
  using _clock = fakeTimers();
  const field = document.createElement("textarea");
  document.body.append(field);
  let opens = 0;
  let closes = 0;
  const stop = installTaskOverviewHold(
    "Meta",
    () => true,
    () => {
      opens++;
      return () => {
        closes++;
      };
    },
  );
  const key = (type: "keydown" | "keyup", key: string, extra?: KeyboardEventInit) =>
    field.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...extra }),
    );
  try {
    key("keydown", "Meta");
    vi.advanceTimersByTime(499);
    expect(opens).toBe(0);
    expect(key("keydown", "Meta", { repeat: true })).toBe(true);
    vi.advanceTimersByTime(1);
    expect(opens).toBe(1);
    field.dispatchEvent(new FocusEvent("blur"));
    field.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(closes).toBe(0);
    key("keyup", "Meta");
    expect(closes).toBe(1);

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
      vi.advanceTimersByTime(499);
      interrupt();
      vi.advanceTimersByTime(1000);
      key("keyup", "Meta");
      expect(opens).toBe(1);
    }
    key("keydown", "Meta");
    vi.advanceTimersByTime(500);
    window.dispatchEvent(new Event("blur"));
    key("keyup", "Meta");
    expect(closes).toBe(2);
    key("keydown", "Shift");
    key("keydown", "Meta", { shiftKey: true });
    vi.advanceTimersByTime(1000);
    expect(opens).toBe(2);
  } finally {
    stop();
    field.remove();
  }
});
