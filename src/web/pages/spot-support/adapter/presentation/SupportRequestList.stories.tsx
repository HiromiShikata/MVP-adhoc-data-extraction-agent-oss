import type { Meta, StoryObj } from "@storybook/react-vite";
import { SupportRequestList } from "./SupportRequestList";

const meta = {
  title: "Spot Support/SupportRequestList",
  component: SupportRequestList,
} satisfies Meta<typeof SupportRequestList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    requests: [
      {
        id: "request-1",
        questionId: "question-1",
        questionText: "Example request about a product detail",
        reason: "The source data needs review",
        status: "open",
        createdAt: "2026-01-15T03:04:05.000Z",
      },
      {
        id: "request-2",
        questionId: "question-2",
        questionText: "Example request about an availability detail",
        reason: "The matching rule needs review",
        status: "open",
        createdAt: "2026-01-15T03:04:05.000Z",
      },
    ],
    onSelect: () => undefined,
  },
};
