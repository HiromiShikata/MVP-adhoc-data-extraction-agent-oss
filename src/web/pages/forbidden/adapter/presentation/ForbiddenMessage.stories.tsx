import type { Meta, StoryObj } from "@storybook/react-vite";
import { ForbiddenMessage } from "./ForbiddenMessage";

const meta = {
  title: "Pages/Forbidden/ForbiddenMessage",
  component: ForbiddenMessage,
} satisfies Meta<typeof ForbiddenMessage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
