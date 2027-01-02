import type { Meta, StoryObj } from "@storybook/react-vite";
import { PasswordResetNewResult } from "./PasswordResetNewResult";

const meta = {
  title: "Pages/PasswordResetNew/PasswordResetNewResult",
  component: PasswordResetNewResult,
} satisfies Meta<typeof PasswordResetNewResult>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Completed: Story = { args: { kind: "completed" } };
export const Invalid: Story = { args: { kind: "invalid" } };
