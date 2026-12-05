import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import * as Speech from "expo-speech";
import { MobileEncryptedVault } from "../src/storage/mobile-vault";
import { VoiceRecorder } from "../src/components/VoiceRecorder";
import { saveActiveAgentId, loadActiveAgentId, clearActiveAgentId } from "../src/services/active-agent";
import {
  DEFAULT_MOBILE_SETTINGS,
  loadMobileSettings,
  saveMobileSettings,
  saveModelApiKey,
  loadModelApiKey,
  type MobileSettings,
} from "../src/services/settings";
import { discoverPublicEntities } from "../src/services/network-directory";
import { createMobileToolHost, MOBILE_TOOL_NAMES, toolProposalSummary } from "../src/services/device-tools";
import { registerResidentMaintenance } from "../src/services/background";
import { createEd25519Keypair } from "../../../packages/network/src/signers.native";
import { DeviceAgentRepository, DeviceAgentKeyRepository } from "../../../packages/storage/src/repository";
import { DeviceMemoryStore } from "../../../packages/storage/src/store";
import { createAgent } from "../../../packages/runtime/src/agent";
import { ResidentAgentEngine } from "../../../packages/runtime/src/engine";
import { OpenAICompatibleProvider } from "../../../packages/models/src/provider";
import { buildAgentMessages, type AdaptationContext } from "../../../packages/models/src/adaptation";
import { planWithModel } from "../../../packages/models/src/planner";
import { createId } from "../../../packages/shared/src/canonical";
import { actionProposalHash } from "../../../packages/runtime/src/policy";
import type { ActionProposal, AgentV2, EntityManifest, JsonValue, UserApproval } from "../../../packages/shared/src/types";

type ChatRow = { role: "owner" | "agent"; text: string };
type PendingAction = ActionProposal;

function Panel(props: { title: string; children: ReactNode; note?: string }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>{props.title}</Text>
      {props.children}
      {props.note ? <Text style={styles.note}>{props.note}</Text> : null}
    </View>
  );
}
function Field(props: {
  label: string; value: string; onChangeText: (value: string) => void;
  placeholder?: string; secureTextEntry?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor="#687587"
        secureTextEntry={props.secureTextEntry}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
    </View>
  );
}
function ActionButton(props: { label: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.actionButton, props.quiet && styles.quietButton, props.disabled && styles.disabled]}
    >
      <Text style={[styles.actionText, props.quiet && styles.quietText]}>{props.label}</Text>
    </Pressable>
  );
}
function makeProvider(settings: MobileSettings, apiKey: string): OpenAICompatibleProvider {
  if (!settings.modelId.trim()) throw new Error("Set the selected Entity's model ID first.");
  return new OpenAICompatibleProvider({
    providerId: settings.modelProvider,
    modelId: settings.modelId,
    baseUrl: settings.modelUrl,
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    allowRemoteInference: settings.allowRemoteInference,
  });
}

export default function IndexScreen() {
  const vault = useMemo(() => new MobileEncryptedVault(), []);
  const profiles = useMemo(() => new DeviceAgentRepository(vault), [vault]);
  const keys = useMemo(() => new DeviceAgentKeyRepository(vault), [vault]);

  const [settings, setSettings] = useState<MobileSettings>({ ...DEFAULT_MOBILE_SETTINGS });
  const [apiKey, setApiKey] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [health, setHealth] = useState("Checking secure device storage…");
  const [agent, setAgent] = useState<AgentV2 | null>(null);
  const [engine, setEngine] = useState<ResidentAgentEngine | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("Mira");
  const [personId, setPersonId] = useState("");
  const [personalEntityId, setPersonalEntityId] = useState("");
  const [selectedEntityId, setSelectedEntityId] = useState("");
  const [gender, setGender] = useState<"FEMININE" | "MASCULINE" | "ANDROGYNOUS">("FEMININE");
  const [entities, setEntities] = useState<EntityManifest[]>([]);
  const [networkInfo, setNetworkInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chat, setChat] = useState<ChatRow[]>([]);
  const [pending, setPending] = useState<PendingAction[]>([]);
  const [lastAction, setLastAction] = useState("");
  const [lastOwnerRequest, setLastOwnerRequest] = useState("");
  const [showSettings, setShowSettings] = useState(true);
  const [backgroundStatus, setBackgroundStatus] = useState("Background maintenance is OS-managed");
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const loaded = await loadMobileSettings(vault);
        const storedApiKey = await loadModelApiKey();
        const activeId = await loadActiveAgentId();
        const storageHealth = await vault.healthCheck();
        if (!alive) return;
        setSettings(loaded);
        setApiKey(storedApiKey);
        setHealth(storageHealth.secureStore
          ? storageHealth.vaultExists ? "Encrypted device vault ready" : "Secure key store ready · vault will be created on first save"
          : "OS secure storage unavailable");
        setSettingsLoaded(true);
        const maintenanceAvailable = await registerResidentMaintenance().catch(() => false);
        setBackgroundStatus(maintenanceAvailable
          ? "Background maintenance registered · OS decides when it runs"
          : "Background maintenance currently unavailable");
        if (activeId) {
          const memory = new DeviceMemoryStore(vault, activeId);
          const resumed = await ResidentAgentEngine.resume(activeId, memory, profiles);
          if (!alive) return;
          setEngine(resumed);
          setAgent(resumed.agent);
          setAgentId(activeId);
          setPersonId(resumed.agent.person_id);
          setPersonalEntityId(resumed.agent.personal_entity_id);
          setSelectedEntityId(resumed.agent.selected_entity_id);
          setDisplayName(resumed.agent.display_name);
          setGender(resumed.agent.personality.gender_presentation === "MASCULINE"
            ? "MASCULINE"
            : resumed.agent.personality.gender_presentation === "ANDROGYNOUS" ? "ANDROGYNOUS" : "FEMININE");
          setChat([{
            role: "agent",
            text: "I am " + resumed.agent.display_name + ". My resident profile has been restored from this device.",
          }]);
        }
      } catch (error) {
        if (alive) {
          setHealth(error instanceof Error ? error.message : "Secure device setup failed");
          setSettingsLoaded(true);
        }
      }
    })();
    return () => { alive = false; };
  }, [profiles, vault]);

  const persistSettings = async () => {
    try {
      await saveMobileSettings(vault, settings);
      await saveModelApiKey(apiKey);
      Alert.alert("Saved on device", "Model endpoint, API key and remote-inference preference were stored locally.");
    } catch (error) {
      Alert.alert("Settings not saved", error instanceof Error ? error.message : "Secure settings could not be saved.");
    }
  };

  const discover = async () => {
    try {
      setBusy(true);
      const result = await discoverPublicEntities(settings.apiUrl);
      setEntities(result.entities);
      setNetworkInfo(result.networkId + (result.height === null ? "" : " · height " + result.height));
      if (result.entities.length === 0) {
        Alert.alert("No public Bots Entities", "The ledger scan succeeded, but no active Entity with an explicit public Bots manifest was found.");
      }
    } catch (error) {
      Alert.alert("Entity discovery failed", error instanceof Error ? error.message : "Could not read the Evechain ledger.");
    } finally {
      setBusy(false);
    }
  };

  const selectEntity = (item: EntityManifest) => {
    setSelectedEntityId(item.entity.entity_id);
    setSettings((old) => ({
      ...old,
      modelProvider: item.model.provider,
      modelId: item.model.model_id,
    }));
    setShowSettings(true);
  };

  const createLocalAgent = async () => {
    if (!personId.trim() || !personalEntityId.trim() || !selectedEntityId.trim() || !displayName.trim()) {
      Alert.alert("Complete the identity fields", "Person ID, Personal Entity ID, selected Entity ID and Agent name are required.");
      return;
    }
    try {
      setBusy(true);
      const deviceKey = await createEd25519Keypair();
      const newAgentId = createId("agt");
      await keys.persist(newAgentId, {
        public_key_hex: deviceKey.public_key_hex,
        private_key_hex: deviceKey.private_key_hex,
      });
      const created = createAgent({
        agentId: newAgentId,
        publicKeyHex: deviceKey.public_key_hex,
        personId: personId.trim(),
        personalEntityId: personalEntityId.trim(),
        selectedEntityId: selectedEntityId.trim(),
        displayName: displayName.trim(),
        genderPresentation: gender,
        pronouns: gender === "FEMININE" ? ["she", "her"] : gender === "MASCULINE" ? ["he", "him"] : ["they", "them"],
        biography: "A distinct resident Evechain Agent. Learns from the owner's feedback and the selected Entity's knowledge.",
        expectedLifespanMs: 1000 * 60 * 60 * 24 * 365,
        computeBudget: 1000,
      });
      const memory = new DeviceMemoryStore(vault, newAgentId);
      const resident = await ResidentAgentEngine.create(created, memory, profiles);
      await saveActiveAgentId(newAgentId);
      setAgentId(newAgentId);
      setAgent(created);
      setEngine(resident);
      setChat([{
        role: "agent",
        text: displayName.trim() + " is now resident on this device. My network enrolment is still pending.",
      }]);
      const maintenanceAvailable = await registerResidentMaintenance().catch(() => false);
      setBackgroundStatus(maintenanceAvailable
        ? "Background maintenance registered · OS decides when it runs"
        : "Background maintenance currently unavailable");
    } catch (error) {
      Alert.alert("Agent creation failed", error instanceof Error ? error.message : "Could not create the local Agent.");
    } finally {
      setBusy(false);
    }
  };

  const buildContext = async (ownerRequest: string): Promise<AdaptationContext> => {
    if (!engine) throw new Error("Create or resume an Agent first.");
    const memory = new DeviceMemoryStore(vault, engine.agent.agent_id);
    const snapshot = await memory.snapshot();
    const summaries = snapshot.semantic_summaries.slice(-8).map((summary) =>
      "Earlier experiences through sequence " + summary.through_sequence + ": " + summary.topics.join(", "),
    );
    return {
      ownerRequest,
      relevantMemory: summaries,
      entityKnowledge: [],
      recentEvents: snapshot.events.slice(-10),
      remoteInferenceConsent: settings.allowRemoteInference,
    };
  };

  const sendMessage = async () => {
    const text = chatInput.trim();
    if (!text || !engine || busy) return;
    setChatInput("");
    setLastOwnerRequest(text);
    setChat((old) => [...old, { role: "owner", text }]);
    try {
      setBusy(true);
      await engine.observe({ observation: { type: "OWNER_MESSAGE", text, urgency: 0.25 } });
      const provider = makeProvider(settings, apiKey);
      const context = await buildContext(text);
      const messages = buildAgentMessages(engine.agent, context, provider.dataBoundary);
      const result = await provider.complete({
        model: provider.modelId,
        messages,
        temperature: 0.55,
        max_tokens: 900,
      });
      await engine.recordOutcome({ type: "AGENT_REPLY", text: result.content }, 0.9);
      setAgent(engine.agent);
      setChat((old) => [...old, { role: "agent", text: result.content }]);
    } catch (error) {
      setChat((old) => [...old, {
        role: "agent",
        text: "I couldn't finish that request: " + (error instanceof Error ? error.message : "unknown error"),
      }]);
    } finally {
      setBusy(false);
    }
  };

  const planActions = async () => {
    if (!engine || busy) return;
    try {
      setBusy(true);
      const provider = makeProvider(settings, apiKey);
      const request = lastOwnerRequest || "Suggest a useful, low-risk device action for the owner.";
      const context = await buildContext(request);
      const plan = await planWithModel(provider, engine.agent, context, MOBILE_TOOL_NAMES);
      setPending(plan.proposals);
      setLastAction(plan.summary || "The agent prepared a device action plan.");
      if (plan.proposals.length === 0) Alert.alert("No action proposed", plan.summary || "The model did not propose a device action.");
    } catch (error) {
      Alert.alert("Planning failed", error instanceof Error ? error.message : "The model could not create a safe action plan.");
    } finally {
      setBusy(false);
    }
  };

  const executeApproved = async (proposal: PendingAction) => {
    if (!engine) return;
    try {
      setBusy(true);
      const host = createMobileToolHost();
      const approval: UserApproval = {
        proposal_id: proposal.proposal_id,
        proposal_hash: actionProposalHash(proposal),
        approved: true,
        approved_at_ms: Date.now(),
        approver: "OWNER",
      };
      const result = await host.execute(proposal, {
        agentId: proposal.agent_id,
        ownerId: engine.agent.person_id,
      }, approval);
      if (!result.executed) throw new Error(result.decision.reason);
      const output = result.output ?? { completed: true };
      await engine.recordOutcome({
        type: "DEVICE_ACTION_COMPLETED",
        tool: proposal.tool,
        resource_scope: proposal.resource_scope,
        output,
      } as JsonValue, 1);
      setPending((old) => old.filter((item) => item.proposal_id !== proposal.proposal_id));
      setLastAction("Completed through the device host: " + proposal.tool);
      setAgent(engine.agent);
    } catch (error) {
      Alert.alert("Action not completed", error instanceof Error ? error.message : "The device action failed.");
    } finally {
      setBusy(false);
    }
  };

  const speakLatestReply = async () => {
    const latest = [...chat].reverse().find((item) => item.role === "agent");
    if (!latest) return;
    try {
      if (await Speech.isSpeakingAsync()) await Speech.stop();
      setSpeaking(true);
      Speech.speak(latest.text.slice(0, Speech.maxSpeechInputLength), {
        rate: 0.96,
        pitch: agent?.personality.gender_presentation === "MASCULINE" ? 0.94
          : agent?.personality.gender_presentation === "FEMININE" ? 1.04 : 1,
        onDone: () => setSpeaking(false),
        onStopped: () => setSpeaking(false),
        onError: () => setSpeaking(false),
      });
    } catch (error) {
      setSpeaking(false);
      Alert.alert("Speech unavailable", error instanceof Error ? error.message : "The phone's speech engine could not start.");
    }
  };

  const stopSpeaking = async () => {
    await Speech.stop();
    setSpeaking(false);
  };

  const shareAgentIdentity = async () => {
    if (!agent) return;
    await Share.share({
      message: [
        "Evechain resident Agent",
        "Name: " + agent.display_name,
        "Agent ID: " + agent.agent_id,
        "Entity: " + agent.selected_entity_id,
        "Public key: " + agent.public_key_hex,
      ].join("\n"),
    });
  };

  const forgetLocalMemory = async () => {
    if (!engine) return;
    Alert.alert(
      "Erase private device memory?",
      "This removes locally retained event details and semantic summaries. Committed Evechain events can be rebuilt later, but private conversations and thoughts that were never committed cannot be recovered.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Erase memory",
          style: "destructive",
          onPress: async () => {
            try {
              await engine.erasePrivateMemory();
              setAgent(engine.agent);
              setChat([{ role: "agent", text: "My private local memory was erased. The on-network history anchor remains." }]);
            } catch (error) {
              Alert.alert("Memory deletion failed", error instanceof Error ? error.message : "Could not erase local memory.");
            }
          },
        },
      ],
    );
  };

  const removeLocalAgent = async () => {
    if (!engine || !agentId) return;
    Alert.alert(
      "Remove this device Agent?",
      "This stops the local Agent and removes its active profile and signing key. It does not revoke or delete a network Agent identity.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove local profile",
          style: "destructive",
          onPress: async () => {
            try {
              // Remove private episodic and semantic records as well as the profile and key.
              await new DeviceMemoryStore(vault, agentId).removeLocalJournal();
              await profiles.removeLocalProfile(agentId);
              await keys.remove(agentId);
              await clearActiveAgentId();
              setEngine(null);
              setAgent(null);
              setAgentId(null);
              setChat([]);
              setPending([]);
            } catch (error) {
              Alert.alert("Removal failed", error instanceof Error ? error.message : "Could not remove the local profile.");
            }
          },
        },
      ],
    );
  };

  if (!settingsLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color="#b6e3d1" />
        <Text style={styles.muted}>Opening the encrypted resident vault…</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>EVECHAIN · DEVICE RESIDENT</Text>
            <Text style={styles.title}>Agent host</Text>
          </View>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>LOCAL FIRST</Text>
          </View>
        </View>

        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>This device hosts the Agent runtime</Text>
          <Text style={styles.noticeBody}>
            The Agent profile, private key, event journal and self-model are encrypted on this device. The operating system controls when background work is allowed.
          </Text>
        </View>

        <Panel title="Device security">
          <Text style={styles.value}>{health}</Text>
          <Text style={styles.note}>AES-256-GCM encrypted app storage · key held by iOS Keychain / Android Keystore-backed SecureStore</Text>
          <Text style={styles.note}>{backgroundStatus}</Text>
        </Panel>

        {agent && engine ? (
          <>
            <Panel title="Resident Agent" note="LOCAL DEVICE PROFILE · NOT YET ENROLLED ON-CHAIN">
              <Text style={styles.agentName}>{agent.display_name}</Text>
              <Text style={styles.value}>{agent.personality.gender_presentation} · {agent.personality.pronouns.join("/")}</Text>
              <Text style={styles.note}>Agent ID: {agent.agent_id}</Text>
              <Text style={styles.note}>Selected Entity: {agent.selected_entity_id}</Text>
              <Text style={styles.note}>
                Self-model confidence: {agent.self_model.self_confidence.toFixed(2)} · stability: {agent.self_model.stability.toFixed(2)}
              </Text>
              <Text style={styles.note}>
                Life stage: {agent.runtime_state.life_stage} · event sequence: {agent.event_sequence}
              </Text>
              <View style={styles.row}>
                <ActionButton label="Plan a device action" onPress={planActions} disabled={busy} />
                <ActionButton label="Share Agent identity" onPress={shareAgentIdentity} quiet />
              </View>
            </Panel>

            <Panel title="Talk to your Agent">
              <View style={styles.chatList}>
                {chat.slice(-12).map((item, index) => (
                  <View key={String(index)} style={[styles.chatBubble, item.role === "owner" ? styles.ownerBubble : styles.agentBubble]}>
                    <Text style={styles.chatRole}>{item.role === "owner" ? "YOU" : agent.display_name.toUpperCase()}</Text>
                    <Text style={styles.chatText}>{item.text}</Text>
                  </View>
                ))}
              </View>
              <TextInput
                multiline
                value={chatInput}
                onChangeText={setChatInput}
                placeholder="Tell your agent what you need…"
                placeholderTextColor="#687587"
                style={[styles.input, styles.chatInput]}
              />
              <View style={styles.row}>
                <ActionButton label={busy ? "Working…" : "Send message"} onPress={sendMessage} disabled={busy || !chatInput.trim()} />
                <ActionButton label={speaking ? "Stop voice" : "Speak last reply"} onPress={speaking ? stopSpeaking : speakLatestReply} quiet />
              </View>
              <Text style={styles.note}>The selected model answers as this Agent. The model checkpoint is not the Agent's identity. Speech uses a voice installed on this device.</Text>
            </Panel>

            <VoiceRecorder />

            <Panel title="Pending device actions" note="Nothing executes until you approve it below. The shared policy engine raises sensitive actions to approval-required.">
              {pending.length === 0 ? <Text style={styles.muted}>No pending actions.</Text> : pending.map((proposal) => (
                <View key={proposal.proposal_id} style={styles.pending}>
                  <Text style={styles.value}>{toolProposalSummary(proposal)}</Text>
                  <ActionButton label={"Approve and run · " + proposal.tool} onPress={() => executeApproved(proposal)} disabled={busy} />
                  <ActionButton label="Reject" onPress={() => setPending((old) => old.filter((item) => item.proposal_id !== proposal.proposal_id))} quiet />
                </View>
              ))}
              {lastAction ? <Text style={styles.note}>{lastAction}</Text> : null}
            </Panel>

            <Panel title="Agent memory">
              <ActionButton label="Erase private local memory" onPress={forgetLocalMemory} quiet />
              <ActionButton label="Remove local Agent profile" onPress={removeLocalAgent} quiet />
            </Panel>
          </>
        ) : (
          <Panel
            title="Create a resident Agent"
            note="This creates the encrypted device profile. Core Agent registration and participant assignment still require their respective authorized signatures."
          >
            <Field label="Your Person ID" value={personId} onChangeText={setPersonId} placeholder="per_…" />
            <Field label="Your Personal Entity ID" value={personalEntityId} onChangeText={setPersonalEntityId} placeholder="ent_…" />
            <Field label="Selected Entity ID" value={selectedEntityId} onChangeText={setSelectedEntityId} placeholder="Choose a public Entity below or paste its ID" />
            <Field label="Agent display name" value={displayName} onChangeText={setDisplayName} />
            <Text style={styles.label}>Gender presentation</Text>
            <View style={styles.row}>
              {(["FEMININE", "MASCULINE", "ANDROGYNOUS"] as const).map((value) => (
                <Pressable key={value} onPress={() => setGender(value)} style={[styles.choice, gender === value && styles.choiceSelected]}>
                  <Text style={styles.choiceText}>{value}</Text>
                </Pressable>
              ))}
            </View>
            <ActionButton label={busy ? "Creating local Agent…" : "Create on this device"} onPress={createLocalAgent} disabled={busy} />
            <Text style={styles.note}>
              The signing key uses the native cryptographic random source and is encrypted on this device before the profile is activated.
            </Text>
          </Panel>
        )}

        <Panel title="Discover public Evechain Entities" note="The directory is reconstructed from verified ledger events. Only active Entities that opted into public visibility appear here.">
          <Field label="Evechain API URL" value={settings.apiUrl} onChangeText={(value) => setSettings((old) => ({ ...old, apiUrl: value }))} placeholder="https://your-evechain-node" />
          <ActionButton label={busy ? "Reading ledger…" : "Find public Entities"} onPress={discover} disabled={busy} quiet />
          {networkInfo ? <Text style={styles.note}>Network: {networkInfo}</Text> : null}
          {entities.map((item) => (
            <Pressable key={item.entity.entity_id} onPress={() => selectEntity(item)} style={[styles.entityRow, selectedEntityId === item.entity.entity_id && styles.entitySelected]}>
              <Text style={styles.value}>{item.entity.name}</Text>
              <Text style={styles.note}>{item.scope.kind} · {item.model.provider}/{item.model.model_id}</Text>
              <Text style={styles.note}>{item.entity.entity_id}</Text>
            </Pressable>
          ))}
        </Panel>

        <Panel title="Model and inference">
          <Field label="Existing model ID" value={settings.modelId} onChangeText={(value) => setSettings((old) => ({ ...old, modelId: value }))} placeholder="deepseek-local-9b" />
          <Field label="OpenAI-compatible endpoint base URL" value={settings.modelUrl} onChangeText={(value) => setSettings((old) => ({ ...old, modelUrl: value }))} placeholder="http://127.0.0.1:11434/v1" />
          <Field label="Provider API key (stored in SecureStore)" value={apiKey} onChangeText={setApiKey} secureTextEntry />
          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <Text style={styles.value}>Allow remote inference</Text>
              <Text style={styles.note}>Private local memory is not sent to remote models unless enabled here.</Text>
            </View>
            <Switch
              value={settings.allowRemoteInference}
              onValueChange={(value) => setSettings((old) => ({ ...old, allowRemoteInference: value }))}
              trackColor={{ true: "#78bfa2", false: "#394351" }}
            />
          </View>
          <ActionButton label="Save model settings" onPress={persistSettings} quiet />
          <ActionButton label="Open model endpoint" onPress={() => Linking.openURL(settings.modelUrl).catch(() => Alert.alert("Cannot open URL"))} quiet />
          <Pressable onPress={() => setShowSettings((old) => !old)}>
            <Text style={styles.note}>{showSettings ? "Model settings are visible" : "Model settings are available below"}</Text>
          </Pressable>
        </Panel>

        <Text style={styles.footer}>
          Evechain Bots · Agent v2 · Device-local identity · Network authority remains in Evechain/core
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0b0f14" },
  content: { padding: 18, paddingTop: Platform.OS === "ios" ? 64 : 36, paddingBottom: 48, gap: 14 },
  loading: { flex: 1, backgroundColor: "#0b0f14", alignItems: "center", justifyContent: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  eyebrow: { color: "#8ea99e", fontSize: 10, letterSpacing: 2, fontWeight: "700" },
  title: { color: "#f3f6fa", fontSize: 32, fontWeight: "800", letterSpacing: -1 },
  statusPill: { borderRadius: 20, borderWidth: 1, borderColor: "#36584c", paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", gap: 7, alignItems: "center" },
  statusDot: { width: 7, height: 7, borderRadius: 8, backgroundColor: "#85d5ae" },
  statusText: { color: "#a4d8bd", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  notice: { borderWidth: 1, borderColor: "#35443e", borderRadius: 20, padding: 16, backgroundColor: "#121c19", gap: 7 },
  noticeTitle: { color: "#d7f1e4", fontSize: 15, fontWeight: "700" },
  noticeBody: { color: "#a7b8ae", fontSize: 13, lineHeight: 20 },
  panel: { backgroundColor: "#151a22", borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: "#242d38" },
  panelTitle: { color: "#f3f6fa", fontSize: 16, fontWeight: "700" },
  field: { gap: 6 },
  label: { color: "#9cabbc", fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  input: { backgroundColor: "#0c1118", borderWidth: 1, borderColor: "#303a48", borderRadius: 12, color: "#f4f6f9", paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
  chatInput: { minHeight: 72, textAlignVertical: "top" },
  value: { color: "#e7edf5", fontSize: 13, lineHeight: 19 },
  muted: { color: "#8794a4", fontSize: 13 },
  note: { color: "#8290a1", fontSize: 11, lineHeight: 17 },
  agentName: { color: "#d0f0df", fontSize: 26, fontWeight: "800" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  actionButton: { backgroundColor: "#b6e3d1", borderRadius: 13, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center", justifyContent: "center", marginTop: 2 },
  actionText: { color: "#101820", fontWeight: "800", fontSize: 12 },
  quietButton: { borderWidth: 1, borderColor: "#4a5665", backgroundColor: "#1b232d" },
  quietText: { color: "#e1e8f0" },
  disabled: { opacity: 0.5 },
  choice: { borderRadius: 12, borderWidth: 1, borderColor: "#465364", paddingHorizontal: 11, paddingVertical: 9 },
  choiceSelected: { borderColor: "#b6e3d1", backgroundColor: "#253c34" },
  choiceText: { color: "#dce5ed", fontSize: 10, fontWeight: "700" },
  chatList: { gap: 8 },
  chatBubble: { borderRadius: 14, padding: 12, gap: 5, maxWidth: "94%" },
  ownerBubble: { alignSelf: "flex-end", backgroundColor: "#263b35" },
  agentBubble: { alignSelf: "flex-start", backgroundColor: "#202833" },
  chatRole: { color: "#93ad9f", fontSize: 9, letterSpacing: 1, fontWeight: "800" },
  chatText: { color: "#e7edf5", fontSize: 13, lineHeight: 19 },
  pending: { borderTopWidth: 1, borderTopColor: "#35404d", paddingTop: 12, gap: 8 },
  entityRow: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#303a48", gap: 3 },
  entitySelected: { borderColor: "#8fcab0", backgroundColor: "#1b3029" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  switchCopy: { flex: 1, gap: 4 },
  footer: { color: "#596675", fontSize: 10, textAlign: "center", lineHeight: 16, paddingTop: 8 },
});
