import { describe, expect, it, vi } from "vitest";
import type { SpotRequest } from "../../../../types";
import { SupportRequestList } from "./SupportRequestList";

describe("SupportRequestList", () => {
  it("renders each request as separate text, reason, and datetime elements", () => {
    const requests: SpotRequest[] = [
      {
        id: "request-1",
        questionId: "question-1",
        questionText: "商品の在庫を確認してください",
        reason: "在庫数が空欄です",
        status: "pending",
        createdAt: "2026-01-02T03:04:05.000Z",
      },
    ];

    const list = SupportRequestList({ requests, onSelect: vi.fn() });
    const row = list.props.children[0];
    const [text, reason, datetime] = row.props.children;

    expect(text.type).toBe("span");
    expect(text.props.children).toBe("商品の在庫を確認してください");
    expect(reason.type).toBe("span");
    expect(reason.props.children).toBe("在庫数が空欄です");
    expect(datetime.type).toBe("time");
    expect(datetime.props.children).toBe("2026/01/02 12:04");
    expect(new Set([text, reason, datetime]).size).toBe(3);
  });

  it("reports the selected request when its row is clicked", () => {
    const request: SpotRequest = {
      id: "request-1",
      questionId: "question-1",
      text: "質問本文",
      reason: "理由",
      status: "pending",
      createdAt: "2026-01-02T03:04:05.000Z",
    };
    const onSelect = vi.fn();

    const list = SupportRequestList({ requests: [request], onSelect });
    list.props.children[0].props.onClick();

    expect(onSelect).toHaveBeenCalledWith(request);
  });
});
