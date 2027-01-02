import type { Meta, StoryObj } from "@storybook/react-vite";
import { SsoSettingsScreen } from "./SsoSettingsScreen";

const meta = { component: SsoSettingsScreen } satisfies Meta<
  typeof SsoSettingsScreen
>;
export default meta;
type Story = StoryObj<typeof meta>;
const unconfiguredArgs = {
  loginUrl: "https://data-extract.example.invalid/api/sso/tenant-1/start",
  callbackUrl: "https://data-extract.example.invalid/api/sso/callback",
  enforceSso: false,
  issuer: "",
  clientId: "",
  clientSecret: "",
  secretSaved: false,
  message: null,
  loading: false,
  onEnforceSsoChange: () => {},
  onIssuerChange: () => {},
  onClientIdChange: () => {},
  onClientSecretChange: () => {},
  onSave: () => {},
};
export const Unconfigured: Story = {
  args: unconfiguredArgs,
};
export const Loading: Story = {
  args: { ...unconfiguredArgs, loading: true },
};
export const Configured: Story = {
  args: {
    ...unconfiguredArgs,
    enforceSso: true,
    issuer: "https://login.example.invalid/tenant-a",
    clientId: "client-1",
    secretSaved: true,
  },
};
export const WithMessage: Story = {
  args: {
    ...Configured.args,
    message: "SSO 設定を保存しました。",
  },
};
