import type { Meta, StoryObj } from "@storybook/react-vite";
import { LoginForm } from "./LoginForm";

const meta = {
  title: "Pages/Login/LoginForm",
  component: LoginForm,
} satisfies Meta<typeof LoginForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = { args: { error: "", onSubmit: () => undefined } };
export const Failed: Story = {
  args: { error: "ログインできません", onSubmit: () => undefined },
};
