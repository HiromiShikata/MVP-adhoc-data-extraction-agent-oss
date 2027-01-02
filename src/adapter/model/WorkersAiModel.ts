import type { ModelPort } from "../../domain/usecase/adapter-interface/model/ModelPort";

type AiResponse = {
  response?: {
    stop_reason?: string;
    content?: unknown[];
    usage?: Record<string, unknown>;
  };
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: {
        id: string;
        function: { name: string; arguments: string };
      }[];
    };
    finish_reason?: string;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cached_tokens?: number;
  };
};

const parseArguments = (value: unknown): Record<string, unknown> => {
  if (typeof value === "object" && value !== null)
    return value as Record<string, unknown>;
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

export class WorkersAiModel implements ModelPort {
  private readonly run: (model: string, input: unknown) => Promise<unknown>;
  private readonly model: string;
  constructor(
    ai:
      | { run: (...args: never[]) => Promise<unknown>; model?: string }
      | { run: () => Promise<unknown> },
  ) {
    this.model =
      ("model" in ai ? ai.model : undefined) ?? "@cf/openai/gpt-oss-120b";
    this.run =
      ai.run.length >= 2
        ? (ai.run as (model: string, input: unknown) => Promise<unknown>)
        : ((() => ai.run()) as (
            model: string,
            input: unknown,
          ) => Promise<unknown>);
  }

  async converse(input: Parameters<ModelPort["converse"]>[0]) {
    const result = (await this.run(this.model, {
      messages: [
        { role: "system", content: input.systemPrompt },
        ...input.messages.map((message) =>
          message.toolCalls
            ? {
                role: "assistant",
                content: message.content || "",
                tool_calls: message.toolCalls.map((call) => ({
                  id: call.id,
                  type: "function",
                  function: { name: call.name, arguments: call.arguments },
                })),
              }
            : message.toolCallId
              ? {
                  role: "tool",
                  tool_call_id: message.toolCallId,
                  content: message.content,
                }
              : { role: message.role, content: message.content },
        ),
      ],
      tools: input.tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      })),
      max_tokens: input.maxOutputTokens,
    })) as AiResponse;
    const response = result.response ?? {};
    const choice = result.choices?.[0];
    if (choice?.message) {
      const calls = choice.message.tool_calls ?? [];
      const usage = result.usage ?? {};
      return {
        stopReason: (calls.length > 0 ? "tool_use" : "end_turn") as
          | "tool_use"
          | "end_turn",
        text: choice.message.content ?? "",
        toolCalls: calls.map((call) => ({
          id: call.id,
          name: call.function.name as
            | "run_select"
            | "submit_answer"
            | "ask_spot_support",
          input: parseArguments(call.function.arguments),
        })),
        usage: {
          inputTokens: Number(usage.prompt_tokens ?? 0),
          cacheReadTokens: Number(usage.cached_tokens ?? 0),
          outputTokens: Number(usage.completion_tokens ?? 0),
        },
      };
    }
    const content = Array.isArray(response.content) ? response.content : [];
    const text = content.find(
      (item) => (item as { type?: string }).type === "text",
    ) as { text?: string } | undefined;
    const calls = content.filter(
      (item) => (item as { type?: string }).type === "tool_use",
    ) as { id?: string; name?: string; input?: Record<string, unknown> }[];
    const usage = response.usage ?? {};
    return {
      stopReason: (response.stop_reason === "tool_use"
        ? "tool_use"
        : "end_turn") as "tool_use" | "end_turn",
      text: text?.text ?? "",
      toolCalls: calls
        .filter((call) => call.id && call.name)
        .map((call) => ({
          id: call.id as string,
          name: call.name as
            | "run_select"
            | "submit_answer"
            | "ask_spot_support",
          input: call.input ?? {},
        })),
      usage: {
        inputTokens: Number(usage.input_tokens ?? 0),
        cacheReadTokens: Number(usage.cache_read_input_tokens ?? 0),
        outputTokens: Number(usage.output_tokens ?? 0),
      },
    };
  }
}
