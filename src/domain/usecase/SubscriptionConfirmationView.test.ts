import { describe, expect, it } from "vitest";
import { viewSubscriptionConfirmation } from "./SubscriptionConfirmationView";

describe("viewSubscriptionConfirmation", () => {
  it.each([
    [11000, 1000],
    [33000, 3000],
    [55000, 5000],
  ])(
    "computes 10 percent tax for %i JPY including tax",
    (priceIncludingTaxJpy, taxJpy) => {
      expect(
        viewSubscriptionConfirmation({
          productName: "データ抽出エージェント",
          monthlyPriceIncludingTaxJpy: priceIncludingTaxJpy,
          monthlyAiCostLimitUsd: 20,
        }),
      ).toEqual({
        productName: "データ抽出エージェント",
        priceIncludingTaxJpy,
        priceExcludingTaxJpy: priceIncludingTaxJpy - taxJpy,
        taxJpy,
        billingPeriod: "monthly",
        serviceVolume: {
          userLimit: "unlimited",
          dataSourceLimit: "unlimited",
          monthlyAiCostLimitUsd: 20,
        },
        paymentMethod: "card",
        paymentTiming: "before_each_period",
        provisionTiming: "immediately_after_payment",
        cancellationTerms: "cancel_stops_renewal_access_until_period_end",
        refundPolicy: "none_for_paid_period",
      });
    },
  );
});
