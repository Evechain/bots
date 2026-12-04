import { Linking, Share } from "react-native";
import * as Notifications from "expo-notifications";
import type { ActionProposal, DeviceCapabilities, JsonValue } from "../../../../packages/shared/src/types";
import { DeviceToolHost } from "../../../../packages/device/src/host";
import { DEFAULT_POLICY_CONFIG } from "../../../../packages/runtime/src/policy";
import {
  normalizeHttpUrl,
  normalizePhoneNumber,
  normalizeReminderSeconds,
} from "./safe-input";

export const MOBILE_TOOL_NAMES = [
  "network.external.open_url",
  "external.call.dial",
  "external.message.share",
  "notifications.schedule",
];

export function createMobileToolHost(): DeviceToolHost {
  const capabilities: DeviceCapabilities = {
    tools: new Set(MOBILE_TOOL_NAMES),
    max_compute_units: 10_000,
    max_storage_bytes: 10 * 1024 * 1024,
    allow_background: true,
    allow_microphone: true,
    allow_notifications: true,
    allow_outbound_calls: true,
    allow_external_network: true,
  };
  const host = new DeviceToolHost(capabilities, {
    ...DEFAULT_POLICY_CONFIG,
    autoApproveLowRisk: false,
    autoApproveMediumRisk: false,
  });

  host.register("network.external.open_url", async (args) => {
    const url = normalizeHttpUrl(String(args.url ?? ""));
    await Linking.openURL(url);
    return { handed_off: true, url } satisfies JsonValue;
  });
  host.register("external.call.dial", async (args) => {
    const phone = normalizePhoneNumber(String(args.phone ?? ""));
    await Linking.openURL("tel:" + phone);
    return { dialler_opened: true, phone } satisfies JsonValue;
  });
  host.register("external.message.share", async (args) => {
    const message = String(args.message ?? "").trim();
    if (!message || message.length > 4000) throw new Error("Message must contain between 1 and 4000 characters");
    const result = await Share.share({ message });
    return { share_sheet_opened: true, action: result.action } satisfies JsonValue;
  });
  host.register("notifications.schedule", async (args) => {
    const permission = await Notifications.getPermissionsAsync();
    const granted = permission.granted
      || (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) throw new Error("Notification permission was not granted");
    const seconds = normalizeReminderSeconds(args.seconds);
    const title = String(args.title ?? "Evechain Agent reminder").slice(0, 80);
    const body = String(args.body ?? "Your agent asked you to check something.").slice(0, 180);
    const identifier = await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: false },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
        channelId: "agent-updates",
      },
    });
    return { scheduled: true, identifier, seconds } satisfies JsonValue;
  });
  return host;
}

export function toolProposalSummary(proposal: ActionProposal): string {
  return proposal.tool + " · " + proposal.resource_scope + " · " + proposal.risk + "\n"
    + JSON.stringify(proposal.arguments);
}
