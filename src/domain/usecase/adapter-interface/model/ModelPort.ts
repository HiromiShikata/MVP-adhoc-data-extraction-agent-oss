export type ModelMessage = {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: { id: string; name: string; arguments: string }[];
  toolCallId?: string;
};

export type ModelTool = {
  name: "run_select" | "submit_answer" | "ask_spot_support";
  description: string;
  inputSchema: Record<string, unknown>;
};

export type ModelTurn = {
  stopReason: "tool_use" | "end_turn";
  text: string;
  toolCalls: {
    id: string;
    name: string;
    input: Record<string, unknown>;
  }[];
  usage: {
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
  };
};

export interface ModelPort {
  converse(input: {
    systemPrompt: string;
    messages: ModelMessage[];
    tools: ModelTool[];
    maxOutputTokens: number;
  }): Promise<ModelTurn>;
}
