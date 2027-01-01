export const viewSubscriptionConfirmation = (input: {
  productName: string;
  monthlyPriceIncludingTaxJpy: number;
  monthlyAiCostLimitUsd: number;
}) => {
  const taxJpy = Math.floor(input.monthlyPriceIncludingTaxJpy / 11);
  return {
    productName: input.productName,
    priceIncludingTaxJpy: input.monthlyPriceIncludingTaxJpy,
    priceExcludingTaxJpy: input.monthlyPriceIncludingTaxJpy - taxJpy,
    taxJpy,
    billingPeriod: "monthly" as const,
    serviceVolume: {
      userLimit: "unlimited" as const,
      dataSourceLimit: "unlimited" as const,
      monthlyAiCostLimitUsd: input.monthlyAiCostLimitUsd,
    },
    paymentMethod: "card" as const,
    paymentTiming: "before_each_period" as const,
    provisionTiming: "immediately_after_payment" as const,
    cancellationTerms: "cancel_stops_renewal_access_until_period_end" as const,
    refundPolicy: "none_for_paid_period" as const,
  };
};
