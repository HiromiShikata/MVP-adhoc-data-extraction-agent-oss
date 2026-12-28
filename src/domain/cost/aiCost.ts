export type AiUsage = {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
};

export type QuestionCostLimit = {
  spentUsdMicros: number;
  capUsdMicros: number;
};

export const usdMicrosForUsage = (usage: AiUsage): number => {
  if (
    usage.inputTokens === 0 &&
    usage.cacheReadTokens === 0 &&
    usage.outputTokens === 0
  )
    return 0;
  const calculatedMicros =
    usage.inputTokens * 0.35 +
    usage.cacheReadTokens * 0.35 +
    usage.outputTokens * 0.75;
  return Math.max(13, Math.ceil(calculatedMicros));
};

export const canStartQuestion = ({
  spentUsdMicros,
  capUsdMicros,
}: QuestionCostLimit): boolean => spentUsdMicros < capUsdMicros;
