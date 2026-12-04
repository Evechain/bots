import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as ExpoCrypto from "expo-crypto";
import * as Notifications from "expo-notifications";
import { configureIdentifierSource } from "../../../packages/shared/src/canonical";
import { registerResidentMaintenance } from "../src/services/background";

configureIdentifierSource(() => ExpoCrypto.randomUUID());

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  useEffect(() => {
    registerResidentMaintenance().catch(() => undefined);
  }, []);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#0b0f14" } }} />
    </>
  );
}
