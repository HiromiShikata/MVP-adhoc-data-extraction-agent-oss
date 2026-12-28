import { describe, expect, it, vi } from "vitest";
import { notifyTenantChanged } from "./tenantChangedEvent";

describe("tenant changed event notification", () => {
  it("dispatches a real tenant-changed Event when dispatch is available", () => {
    const dispatchEvent = vi.fn();
    globalThis.dispatchEvent = dispatchEvent;

    notifyTenantChanged();

    expect(dispatchEvent).toHaveBeenCalledOnce();
    const [event] = dispatchEvent.mock.calls[0] as [Event];
    expect(event).toBeInstanceOf(Event);
    expect(event.type).toBe("tenant-changed");
  });

  it("does not throw when dispatchEvent is unavailable", () => {
    const originalDispatchEvent = globalThis.dispatchEvent;
    Reflect.deleteProperty(globalThis, "dispatchEvent");
    try {
      expect(() => notifyTenantChanged()).not.toThrow();
    } finally {
      globalThis.dispatchEvent = originalDispatchEvent;
    }
  });
});
