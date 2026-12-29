import type { Meta, StoryObj } from "@storybook/react-vite";
import { AuditLogFilterForm } from "./AuditLogFilterForm";

const meta = {
  title: "Pages/SettingsAuditLogs/AuditLogFilterForm",
  component: AuditLogFilterForm,
} satisfies Meta<typeof AuditLogFilterForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    from: null,
    to: null,
    action: null,
    onSubmit: () => undefined,
  },
};
export const WithConditions: Story = {
  args: {
    ...Default.args,
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-31T23:59:59.999Z",
    action: "role.create",
  },
};
