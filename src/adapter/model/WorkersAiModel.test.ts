import { describe, expect, it, vi } from "vitest";
import { WorkersAiModel } from "./WorkersAiModel";

describe("Workers AI model adapter", () => {
  it("maps the model port request and response", async () => {
    const run = vi.fn(async () => ({
      response: {
        stop_reason: "tool_use",
        content: [
          { type: "text", text: "" },
          {
            type: "tool_use",
            id: "call-1",
            name: "run_select",
            input: { sql: "SELECT 1" },
          },
        ],
        usage: {
          input_tokens: 4,
          output_tokens: 2,
          cache_read_input_tokens: 3,
        },
      },
    }));
    const adapter = new WorkersAiModel({ run });

    const result = await adapter.converse({
      systemPrompt: "system",
      messages: [{ role: "user", content: "question" }],
      tools: [
        {
          name: "run_select",
          description: "select",
          inputSchema: { sql: "string" },
        },
      ],
    });

    expect(run).toHaveBeenCalledOnce();
    expect(result).toEqual({
      stopReason: "tool_use",
      text: "",
      toolCalls: [
        { id: "call-1", name: "run_select", input: { sql: "SELECT 1" } },
      ],
      usage: { inputTokens: 4, cacheReadTokens: 3, outputTokens: 2 },
    });
  });
});
