import type { Meta, StoryObj } from "@storybook/react-vite";
import { TenantList } from "./TenantList";

const meta = {
  title: "Pages/AdminTenants/TenantList",
  component: TenantList,
} satisfies Meta<typeof TenantList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = {
  args: {
    items: [
      {
        id: "tenant-a",
        name: "Example Retail Inc.",
        suspended: false,
        ownerCount: 0,
        userCount: 1,
        dataSourceCount: 1,
      },
    ],
  },
};
export const Empty: Story = { args: { items: [] } };
