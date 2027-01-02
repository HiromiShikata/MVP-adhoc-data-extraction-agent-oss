import type { Meta, StoryObj } from "@storybook/react-vite";
import { TwoFactorChallengeForm } from "./TwoFactorChallengeForm";

const meta = {
  title: "Pages/TwoFactor/TwoFactorChallengeForm",
  component: TwoFactorChallengeForm,
} satisfies Meta<typeof TwoFactorChallengeForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Verify: Story = {
  args: { email: "user@example.com", error: "", onSubmit: () => undefined },
};
export const Failed: Story = {
  args: {
    email: "user@example.com",
    error: "確認コードが正しくありません",
    onSubmit: () => undefined,
  },
};
