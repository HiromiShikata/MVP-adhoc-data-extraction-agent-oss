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

export const MAX_OUTPUT_TOKENS_PER_MODEL_CALL = 4096;

// Each token of a byte-level tokenizer covers at least one UTF-8 byte, so the
// byte length of the serialized request bounds its input tokens from above.
// The per-entry and fixed terms cover the chat template tokens that the bytes
// do not include.
const TEMPLATE_TOKENS_PER_ENTRY = 32;
const TEMPLATE_TOKENS_FIXED = 512;

export const inputTokenCeilingOfRequest = (request: {
  systemPrompt: string;
  messages: readonly unknown[];
  tools: readonly unknown[];
}): number => {
  const serializedBytes = new TextEncoder().encode(
    JSON.stringify(request),
  ).length;
  return (
    serializedBytes +
    TEMPLATE_TOKENS_PER_ENTRY *
      (request.messages.length + request.tools.length) +
    TEMPLATE_TOKENS_FIXED
  );
};

export const maxUsdMicrosOfModelCall = (request: {
  systemPrompt: string;
  messages: readonly unknown[];
  tools: readonly unknown[];
}): number =>
  usdMicrosForUsage({
    inputTokens: inputTokenCeilingOfRequest(request),
    cacheReadTokens: 0,
    outputTokens: MAX_OUTPUT_TOKENS_PER_MODEL_CALL,
  });

export const canStartQuestion = ({
  spentUsdMicros,
  capUsdMicros,
}: QuestionCostLimit): boolean => spentUsdMicros < capUsdMicros;
