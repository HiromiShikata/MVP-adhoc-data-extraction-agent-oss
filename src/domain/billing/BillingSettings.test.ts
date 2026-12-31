import { describe, expect, it } from "vitest";
import { resolveBillingSettings } from "./BillingSettings";

describe("resolveBillingSettings", () => {
  it("uses the default values when no setting is given and reads given values", () => {
    const cases: Array<{
      name: string;
      input: Parameters<typeof resolveBillingSettings>[0];
      expected?: ReturnType<typeof resolveBillingSettings>;
      throws?: true;
    }> = [
      {
        name: "defaults",
        input: {},
        expected: {
          productName: "データ抽出エージェント",
          subscriptionPriceMonthlyJpyIncludingTax: 33000,
          monthlyAiCostLimitUsd: 20,
        },
      },
      {
        name: "given values",
        input: {
          PRODUCT_NAME: "Sample product",
          SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX: "55000",
          MONTHLY_AI_COST_LIMIT_USD: "40",
        },
        expected: {
          productName: "Sample product",
          subscriptionPriceMonthlyJpyIncludingTax: 55000,
          monthlyAiCostLimitUsd: 40,
        },
      },
      {
        name: "zero AI cost limit",
        input: { MONTHLY_AI_COST_LIMIT_USD: "0" },
        throws: true,
      },
      {
        name: "non-numeric AI cost limit",
        input: { MONTHLY_AI_COST_LIMIT_USD: "abc" },
        throws: true,
      },
    ];
    for (const testCase of cases) {
      if (testCase.throws) {
        expect(
          () => resolveBillingSettings(testCase.input),
          testCase.name,
        ).toThrow();
      } else {
        expect(resolveBillingSettings(testCase.input), testCase.name).toEqual(
          testCase.expected,
        );
      }
    }
  });
});
