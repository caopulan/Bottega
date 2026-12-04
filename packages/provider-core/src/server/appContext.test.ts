import { expect, it } from "vite-plus/test";
import { changedAppContext } from "./appContext.ts";

it("delivers a line update against each session's last full text and restores the snapshot on reset", () => {
  const first = {
    key: "bot_memory",
    text: "Facts (32/2200)\nUse signed releases.\nKeep logs.\nOwner: QA",
  };
  const next = {
    ...first,
    text: first.text.replace("32/", "33/").replace("Keep logs.", "Keep notes."),
  };
  const seen = new Map([[first.key, first.text]]);
  expect(changedAppContext([first], seen)).toEqual([]);
  const [delta] = changedAppContext([next], seen);
  expect(delta?.delivery).toContain("-Keep logs.");
  expect(delta?.delivery).toContain("+Keep notes.");
  expect(delta?.delivery).not.toContain("Use signed releases.");
  expect(changedAppContext([next], new Map([[next.key, delta!.text]]))).toEqual([]);
  expect(changedAppContext([next], undefined)[0]?.delivery).toBe(next.text);
});
