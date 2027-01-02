import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordResetNewForm } from "./PasswordResetNewForm";

const meta = {
  title: "Pages/PasswordResetNew/PasswordResetNewForm",
  component: PasswordResetNewForm,
} satisfies Meta<typeof PasswordResetNewForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    password: "new-password-12",
    confirmation: "new-password-12",
    onPasswordChange: () => undefined,
    onConfirmationChange: () => undefined,
    onSubmit: () => undefined,
  },
};
