// Fixed-answer stand-in for the Workers AI binding. Used only by the local e2e
// stacks (see worker-entry.ts). It is never referenced from wrangler.toml, so
// no deployed environment can reach it.
type ChatMessage = {
  role: string;
  content?: string | null;
};

type RunInput = {
  messages: ChatMessage[];
};

const storeAndAddressSql =
  "SELECT store_name, address FROM imported_rows ORDER BY store_name";

const toolCallResponse = (name: string, argumentsObject: object) => ({
  choices: [
    {
      finish_reason: "tool_calls",
      message: {
        content: null,
        tool_calls: [
          {
            id: `fake-${name}`,
            type: "function",
            function: { name, arguments: JSON.stringify(argumentsObject) },
          },
        ],
      },
    },
  ],
  usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
});

export const fakeWorkersAi = {
  run: async (_model: string, input: RunInput) => {
    const last = input.messages[input.messages.length - 1];
    if (last?.role === "tool") {
      return toolCallResponse("submit_answer", {
        columns: ["store_name", "address"],
        definitions: ["店舗名と住所の一覧"],
      });
    }
    const question =
      input.messages.find((message) => message.role === "user")?.content ?? "";
    if (question.includes("店舗名と住所")) {
      return toolCallResponse("run_select", { sql: storeAndAddressSql });
    }
    return toolCallResponse("ask_spot_support", {
      reason: "登録されたデータにない内容のため整備を依頼する",
    });
  },
};
