import { expect, it } from "vite-plus/test";
import { changedAppContext } from "./appContext.ts";

it("sends the current app context when it changes or the session forgets it", () => {
  const entry = { key: "mcp_app_item", text: "Use JSON." };
  expect(changedAppContext([entry], new Map([[entry.key, entry.text]]))).toEqual([]);
  expect(changedAppContext([entry], new Map([[entry.key, "Use CSV."]]))).toEqual([entry]);
  expect(changedAppContext([entry], undefined)).toEqual([entry]);
});
