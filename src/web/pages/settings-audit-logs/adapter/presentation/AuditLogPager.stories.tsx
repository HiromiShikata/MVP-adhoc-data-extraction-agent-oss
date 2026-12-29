import type { Meta, StoryObj } from "@storybook/react-vite";
import { AuditLogPager } from "./AuditLogPager";

const meta = {
  title: "Pages/SettingsAuditLogs/AuditLogPager",
  component: AuditLogPager,
  args: {
    limit: 50,
    onMove: () => undefined,
  },
} satisfies Meta<typeof AuditLogPager>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FirstPage: Story = {
  args: { offset: 0, total: 120, count: 50 },
};
export const MiddlePage: Story = {
  args: { offset: 50, total: 120, count: 50 },
};
export const LastPage: Story = {
  args: { offset: 100, total: 120, count: 20 },
};
export const Empty: Story = { args: { offset: 0, total: 0, count: 0 } };
