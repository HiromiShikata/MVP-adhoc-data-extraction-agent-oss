import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { Layout } from "./Layout";

const meta = {
  title: "Shared/Layout",
  component: Layout,
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
} satisfies Meta<typeof Layout>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Tenant: Story = {
  args: {
    me: {
      name: "管理担当",
      tenantName: "Example Tenant",
      isSuperAdmin: false,
      roleNames: ["Owner"],
      permissions: [
        { code: "users.manage" },
        { code: "invitations.issue" },
        { code: "roles.manage" },
        { code: "tenant-settings.manage" },
      ],
    },
    children: <div className="p-8">コンテンツ</div>,
  },
};
export const LongNames: Story = {
  args: {
    me: {
      name: "管理担当",
      tenantName: "Example Tenant With A Very Long Name For Truncation Check",
      isSuperAdmin: false,
      roleNames: ["Example Long Role Name For Header Overflow Check"],
      permissions: [],
    },
    children: <div className="p-8">コンテンツ</div>,
  },
};
