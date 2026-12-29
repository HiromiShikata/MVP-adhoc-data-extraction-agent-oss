import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordResetRequestComplete } from "./PasswordResetRequestComplete";

const meta = {
  title: "Pages/PasswordReset/PasswordResetRequestComplete",
  component: PasswordResetRequestComplete,
} satisfies Meta<typeof PasswordResetRequestComplete>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
