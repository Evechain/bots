import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Sharing from "expo-sharing";

export function VoiceRecorder() {
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    directory: "document",
  });
  const state = useAudioRecorderState(recorder);
  const [busy, setBusy] = useState(false);
  const [lastRecording, setLastRecording] = useState<string | null>(null);

  const start = async () => {
    try {
      setBusy(true);
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Microphone permission", "Allow microphone access in device settings to record a voice note.");
        return;
      }
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (error) {
      Alert.alert("Recording unavailable", error instanceof Error ? error.message : "The microphone could not start.");
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    try {
      setBusy(true);
      await recorder.stop();
      setLastRecording(recorder.uri ?? null);
    } catch (error) {
      Alert.alert("Recording failed", error instanceof Error ? error.message : "The recording could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!lastRecording) return;
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) throw new Error("The device share sheet is unavailable");
      await Sharing.shareAsync(lastRecording, {
        dialogTitle: "Share your agent voice note",
        mimeType: "audio/m4a",
      });
    } catch (error) {
      Alert.alert("Share failed", error instanceof Error ? error.message : "The voice note could not be shared.");
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Voice notes</Text>
      <Text style={styles.description}>
        Record on this device. The operating system opens the share sheet; you choose where the audio goes.
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={state.isRecording ? stop : start}
          style={[styles.button, state.isRecording ? styles.stop : styles.start, busy && styles.disabled]}
        >
          <Text style={styles.buttonText}>
            {busy ? "Please wait…" : state.isRecording ? "Stop recording" : "Record voice note"}
          </Text>
        </Pressable>
        {lastRecording ? (
          <Pressable accessibilityRole="button" onPress={share} style={styles.secondary}>
            <Text style={styles.secondaryText}>Share audio</Text>
          </Pressable>
        ) : null}
      </View>
      {state.isRecording ? (
        <Text style={styles.recording}>Recording · {Math.floor(state.durationMillis / 1000)}s</Text>
      ) : lastRecording ? (
        <Text style={styles.saved}>Saved in this app's documents until you remove it.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, borderRadius: 20, backgroundColor: "#151a22", gap: 10 },
  heading: { color: "#f4f6fa", fontSize: 16, fontWeight: "700" },
  description: { color: "#aeb8c7", lineHeight: 20, fontSize: 13 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  button: { borderRadius: 14, paddingHorizontal: 15, paddingVertical: 12 },
  start: { backgroundColor: "#b6e3d1" },
  stop: { backgroundColor: "#e28c8c" },
  disabled: { opacity: 0.6 },
  buttonText: { color: "#101820", fontWeight: "700" },
  secondary: { borderRadius: 14, borderWidth: 1, borderColor: "#475465", paddingHorizontal: 15, paddingVertical: 12 },
  secondaryText: { color: "#e4eaf2", fontWeight: "600" },
  recording: { color: "#f1a6a6", fontSize: 12 },
  saved: { color: "#aeb8c7", fontSize: 12 },
});
