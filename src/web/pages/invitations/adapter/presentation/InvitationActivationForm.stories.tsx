import type { Meta, StoryObj } from "@storybook/react-vite";
import { InvitationActivationForm } from "./InvitationActivationForm";

const meta = {
  title: "Pages/Invitations/InvitationActivationForm",
  component: InvitationActivationForm,
} satisfies Meta<typeof InvitationActivationForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {
  args: {
    tenantName: "Example Retail Inc.",
    name: "架空の担当者",
    error: "",
    onSubmit: () => undefined,
  },
};
export const Failed: Story = {
  args: {
    tenantName: "Example Retail Inc.",
    name: "架空の担当者",
    error: "アカウントを有効化できません",
    onSubmit: () => undefined,
  },
};
