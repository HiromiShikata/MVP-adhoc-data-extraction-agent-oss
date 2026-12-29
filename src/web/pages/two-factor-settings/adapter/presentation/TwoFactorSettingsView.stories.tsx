import type { Meta, StoryObj } from "@storybook/react-vite";
import { TwoFactorSettingsView } from "./TwoFactorSettingsView";

const meta = {
  title: "Pages/TwoFactorSettings/TwoFactorSettingsView",
  component: TwoFactorSettingsView,
} satisfies Meta<typeof TwoFactorSettingsView>;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;
export const Loading: Story = {
  args: {
    status: null,
    setup: null,
    error: "",
    onEnable: noop,
    onDisable: noop,
  },
};
export const NotEnabled: Story = {
  args: {
    ...Loading.args,
    status: { enabled: false },
  },
};
export const RecoveryEnrolled: Story = {
  args: {
    ...Loading.args,
    status: { enabled: false },
    setup: {
      secret: "<example-base32-secret>",
      otpauthUri: "otpauth://totp/x",
      recoveryCodes: [
        "a7k2-9mzq",
        "p4w8-2nrt",
        "c3xd-6hue",
        "m9b5-7kvy",
        "e1r0-4ztj",
        "q8g6-0wsa",
        "h5lf-3cnp",
        "t2yi-8dbx",
        "j6ua-1emg",
        "r7vo-5kzh",
      ],
    },
  },
};
export const Enabled: Story = {
  args: { ...Loading.args, status: { enabled: true } },
};
