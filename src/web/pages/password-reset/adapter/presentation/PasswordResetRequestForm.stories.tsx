import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordResetRequestForm } from "./PasswordResetRequestForm";

const meta = {
  title: "Pages/PasswordReset/PasswordResetRequestForm",
  component: PasswordResetRequestForm,
} satisfies Meta<typeof PasswordResetRequestForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    email: "member@example.test",
    onEmailChange: () => undefined,
    onSubmit: () => undefined,
  },
};
