import { describe, expect, it } from "vite-plus/test";

import { canShareWithGuest } from "./guestShareAvailability";

const available = (permitted: boolean, config: Parameters<typeof canShareWithGuest>[1]) =>
  canShareWithGuest(permitted, config, true);

describe("mobile guest sharing availability", () => {
  it("requires cloud configuration, permission and the beta, and respects the Connect policy", () => {
    const enabled = { settings: { guestSharingEnabled: true } };
    expect(canShareWithGuest(true, enabled, false)).toBe(false);
    expect(available(true, enabled)).toBe(true);
    expect(available(false, enabled)).toBe(false);
    expect(available(true, undefined)).toBe(false);
    expect(available(true, { settings: { guestSharingEnabled: false } })).toBe(false);
    expect(
      available(true, {
        ...enabled,
        managedPolicy: {
          organization: "Example",
          lockedSettings: [],
          limits: { connect: false },
        },
      }),
    ).toBe(false);
    expect(
      available(true, {
        ...enabled,
        managedPolicy: { organization: "Example", lockedSettings: [] },
      }),
    ).toBe(true);
  });
});
