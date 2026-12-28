import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./badge";

const meta = { title: "UI/Badge", component: Badge } satisfies Meta<
  typeof Badge
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Answered: Story = { args: { children: "回答済み" } };
export const Pending: Story = { args: { children: "整備中" } };
