export const DEFAULT_PRODUCT_NAME = "データ抽出エージェント";
export const DEFAULT_MONTHLY_AI_COST_LIMIT_USD = 20;

export type BillingSettingsInput = {
  PRODUCT_NAME?: string;
  MONTHLY_AI_COST_LIMIT_USD?: string;
};

export type BillingSettings = {
  productName: string;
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
    monthlyAiCostLimitUsd,
  };
};
