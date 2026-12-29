import type { Meta, StoryObj } from "@storybook/react-vite";
import { AuditLogTable } from "./AuditLogTable";

const meta = {
  title: "Pages/SettingsAuditLogs/AuditLogTable",
  component: AuditLogTable,
} satisfies Meta<typeof AuditLogTable>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = {
  args: {
    items: [
      {
        id: "audit-log-1",
        userId: "user-1",
        action: "role.create",
        detail: '{"targetType":"role","targetId":"role-1","changes":null}',
        occurredAt: "2026-12-27T09:30:00.000Z",
      },
      {
        id: "audit-log-2",
        userId: null,
        action: "auth.login.failure",
        detail: "not json",
        occurredAt: "2026-12-27T08:15:00.000Z",
      },
    ],
  },
};
export const Empty: Story = { args: { items: [] } };
