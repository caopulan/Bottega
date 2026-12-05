import { expect, it } from "vite-plus/test";

import { formatBytes } from "./formatBytes";

it("uses the next unit when rounded bytes cross the unit boundary", () => {
  expect(formatBytes(1023 * 1024)).toBe("1023 KB");
  expect(formatBytes(1024 ** 2 - 1)).toBe("1.0 MB");
  expect(formatBytes(1024 ** 3 - 1)).toBe("1.0 GB");
});
