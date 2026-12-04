import { it, expect } from "vite-plus/test";
import { parseGrokBotExport } from "./grokBotImport.ts";
it("reads a single marked Grok Bot export from a file or a longer fenced reply", () => {
  const data = {
    format: "t3.grok-bot/v1",
    name: "Field notes",
    identity: "",
    instructions: "",
    user: "",
    memory: "",
    topics: [],
  };
  const raw = JSON.stringify(data);
  expect(parseGrokBotExport(raw)).toEqual({ kind: "ready", data });
  const fenced = "Here is your export.\n\n```json\r\n" + raw + "\r\n```\n";
  expect(parseGrokBotExport(fenced)).toEqual({ kind: "ready", data });
  expect(parseGrokBotExport(fenced + fenced).kind).toBe("invalid");
  expect(parseGrokBotExport('{"name":"An unrelated JSON file"}').kind).toBe("invalid");
  expect(parseGrokBotExport("字".repeat(90_000)).kind).toBe("tooLarge");
});
