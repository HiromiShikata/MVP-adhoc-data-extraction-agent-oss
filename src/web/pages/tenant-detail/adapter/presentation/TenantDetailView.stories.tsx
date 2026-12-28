import type { Meta, StoryObj } from "@storybook/react-vite";
import { TenantDetailView } from "./TenantDetailView";

const meta = {
  title: "Pages/TenantDetail/TenantDetailView",
  component: TenantDetailView,
} satisfies Meta<typeof TenantDetailView>;
export default meta;
type Story = StoryObj<typeof meta>;
const base = {
  tenant: {
    id: "tenant-a",
    name: "Example Retail Inc.",
    suspended: false,
  },
  invite: true,
  email: "owner@example.invalid",
  setEmail: () => undefined,
  name: "架空のOwner",
  setName: () => undefined,
  url: "",
  setInvite: () => undefined,
  enter: () => undefined,
  toggle: () => undefined,
  inviteOwner: () => undefined,
};
export const OwnerForm: Story = { args: base };
export const Suspended: Story = {
  args: { ...base, invite: false, tenant: { ...base.tenant, suspended: true } },
};
