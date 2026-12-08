import { describe, expect, it } from "vite-plus/test";
import { providerAuthReturnUrl } from "./providerAuthReturnUrl.ts";

describe("provider auth return destinations", () => {
  it.each([
    ["bottega", "bottega"],
    ["bottega-dev", "bottega-dev"],
    ["t3code", "bottega"],
  ])(
    "routes %s Welcome and the selected settings instance through %s",
    (scheme, callbackScheme) => {
      expect(providerAuthReturnUrl(`${scheme}://app/welcome?code=secret#agents:machine-id`)).toBe(
        `${callbackScheme}://app/welcome#agents:machine-id`,
      );
      expect(
        providerAuthReturnUrl(`${scheme}://app/settings/providers?instanceId=work&code=secret`),
      ).toBe(`${callbackScheme}://app/settings/providers?instanceId=work`);
    },
  );
  it.each([
    "bottega://attacker/welcome",
    "bottega://app/welcome/../evil",
    "https://attacker.example/welcome",
  ])("rejects %s", (url) => expect(providerAuthReturnUrl(url)).toBeUndefined());
});
