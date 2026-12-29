import type { Meta, StoryObj } from "@storybook/react-vite";
import { SsoSettingsForm } from "./SsoSettingsForm";
import { ssoSaveErrorMessage } from "./ssoSaveErrorMessage";

const meta = { component: SsoSettingsForm } satisfies Meta<
  typeof SsoSettingsForm
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    loginUrl: "/api/sso/tenant-1/start",
    issuer: "https://issuer.example",
    clientId: "client-1",
    clientSecret: "",
    enforceSso: false,
    onIssuerChange: () => {},
    onClientIdChange: () => {},
    onClientSecretChange: () => {},
    onEnforceSsoChange: () => {},
    message: null,
    onSave: () => {},
  },
};
export const SaveFailed: Story = {
  args: {
    ...Default.args,
    message: ssoSaveErrorMessage("unavailable"),
  },
};
