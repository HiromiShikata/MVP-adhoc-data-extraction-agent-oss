import { TwoFactorSettingsView } from "./adapter/presentation/TwoFactorSettingsView";
import { useMyTwoFactor } from "./adapter/repository/useMyTwoFactor";

export const TwoFactorSettingsPage = () => {
  const myTwoFactor = useMyTwoFactor();
  return (
    <TwoFactorSettingsView
      status={myTwoFactor.status}
      setup={myTwoFactor.setup}
      error={myTwoFactor.error}
      onEnable={myTwoFactor.enable}
      onDisable={myTwoFactor.disable}
    />
  );
};
