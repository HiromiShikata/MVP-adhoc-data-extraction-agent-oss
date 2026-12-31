export const DEFAULT_PRODUCT_NAME = "データ抽出エージェント";
export const DEFAULT_SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX = 33000;
export const DEFAULT_MONTHLY_AI_COST_LIMIT_USD = 20;

export type BillingSettingsInput = {
  PRODUCT_NAME?: string;
  SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX?: string;
  MONTHLY_AI_COST_LIMIT_USD?: string;
};

export type BillingSettings = {
  productName: string;
  subscriptionPriceMonthlyJpyIncludingTax: number;
  monthlyAiCostLimitUsd: number;
};

export const resolveBillingSettings = (
  input: BillingSettingsInput,
): BillingSettings => {
  const monthlyAiCostLimitUsd =
    input.MONTHLY_AI_COST_LIMIT_USD === undefined
      ? DEFAULT_MONTHLY_AI_COST_LIMIT_USD
      : Number(input.MONTHLY_AI_COST_LIMIT_USD);
  if (!Number.isFinite(monthlyAiCostLimitUsd) || monthlyAiCostLimitUsd <= 0)
    throw new Error("MONTHLY_AI_COST_LIMIT_USD must be a positive number");
  return {
    productName: input.PRODUCT_NAME ?? DEFAULT_PRODUCT_NAME,
    subscriptionPriceMonthlyJpyIncludingTax:
      input.SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX === undefined
        ? DEFAULT_SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX
        : Number(input.SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX),
    monthlyAiCostLimitUsd,
  };
};
