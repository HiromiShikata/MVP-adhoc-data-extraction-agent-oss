import { describe, expect, it } from "vitest";
import { deliveryForCategory } from "./operatorNotice";

describe("operator notice delivery", () => {
  it.each([
    ["serverError", "immediate"],
    ["scheduledJobFailure", "immediate"],
    ["paymentNotificationFailure", "immediate"],
    ["clientError", "dailyDigest"],
  ] as const)("routes %s to %s", (category, expected) => {
    expect(deliveryForCategory(category)).toBe(expected);
  });
});
