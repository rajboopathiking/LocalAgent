import React, { useState, useEffect } from 'react';
import { StyleSheet, TextInput, Pressable, ScrollView, View, ActivityIndicator, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { storageGet, storageSet } from '@/utils/storage';
import { AppEvents } from '@/utils/AppEvents';
import { getResolvedEndpoint } from '@/utils/network';

export interface AppSettings {
  modelDownloadUrl: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  // Default to the same Llama 3.2 3B GGUF model on HuggingFace
  modelDownloadUrl: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-IQ3_M.gguf',
  systemPrompt: 'You are Lagent, a helpful, friendly, and highly intelligent local AI assistant. Answer the user\'s queries precisely, creatively, and clearly.',
  temperature: 0.7,
  maxTokens: 2048,
};

export default function ModalScreen() {
  const router = useRouter();
  
  // Settings State
  const [modelDownloadUrl, setModelDownloadUrl] = useState(DEFAULT_SETTINGS.modelDownloadUrl);
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_SETTINGS.systemPrompt);
  const [temperature, setTemperature] = useState(DEFAULT_SETTINGS.temperature);
  const [maxTokens, setMaxTokens] = useState(DEFAULT_SETTINGS.maxTokens);

  // Load settings on mount
  useEffect(() => {
    const load = async () => {
      try {
        const saved = await storageGet('lagent_settings');
        if (saved) {
          const parsed = JSON.parse(saved) as AppSettings;
          setModelDownloadUrl(parsed.modelDownloadUrl || DEFAULT_SETTINGS.modelDownloadUrl);
          setSystemPrompt(parsed.systemPrompt || DEFAULT_SETTINGS.systemPrompt);
          setTemperature(parsed.temperature !== undefined ? parsed.temperature : DEFAULT_SETTINGS.temperature);
          setMaxTokens(parsed.maxTokens || DEFAULT_SETTINGS.maxTokens);
        }
      } catch (e) {
        console.error("Failed to load settings:", e);
      }
    };
    load();
  }, []);

  // Save settings
  const handleSave = async () => {
    const settings: AppSettings = {
      modelDownloadUrl,
      systemPrompt,
      temperature,
      maxTokens
    };
    await storageSet('lagent_settings', JSON.stringify(settings));

    // Notify Chat screen of new settings
    AppEvents.emit('lagent_settings_changed');

    router.back();
  };

  // Reset engine context on backend
  const handleResetEngine = async () => {
    // Left as placeholder. Could be used to unload/reload local llama context.
  };

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <ThemedText type="subtitle" style={styles.headerTitle}>Lagent Configuration</ThemedText>
          <ThemedText style={styles.headerSubtitle}>Customize your local inference settings</ThemedText>
        </View>

        {/* Removed Health Panel for On-Device mode */}

        {/* API Endpoint Settings */}
        <View style={styles.card}>
          <ThemedText style={styles.cardTitle}>GGUF Model Download URL</ThemedText>
          <TextInput
            style={styles.input}
            value={modelDownloadUrl}
            onChangeText={setModelDownloadUrl}
            placeholder="https://huggingface.co/.../model.gguf"
            placeholderTextColor="#687076"
          />
        </View>

        {/* System Prompt Settings */}
        <View style={styles.card}>
          <ThemedText style={styles.cardTitle}>System Persona (System Prompt)</ThemedText>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={systemPrompt}
            onChangeText={setSystemPrompt}
            multiline
            numberOfLines={4}
            placeholder="Enter instructions for the AI..."
            placeholderTextColor="#687076"
          />
          <View style={styles.presetContainer}>
            <Pressable 
              style={styles.presetBadge} 
              onPress={() => setSystemPrompt('You are Lagent, a helpful, friendly, and highly intelligent local AI assistant. Answer the user\'s queries precisely, creatively, and clearly.')}
            >
              <ThemedText style={styles.presetText}>Balanced Assistant</ThemedText>
            </Pressable>
            <Pressable 
              style={styles.presetBadge} 
              onPress={() => setSystemPrompt('You are Lagent, an expert senior software engineer. Write high-quality, efficient, clean, and bug-free code. Explain concepts concisely with code blocks.')}
            >
              <ThemedText style={styles.presetText}>Expert Coder</ThemedText>
            </Pressable>
            <Pressable 
              style={styles.presetBadge} 
              onPress={() => setSystemPrompt('You are Lagent, a concise editor. Keep all answers under 2 sentences, extremely direct, and factual.')}
            >
              <ThemedText style={styles.presetText}>Concise/Short</ThemedText>
            </Pressable>
          </View>
        </View>

        {/* Temperature Settings */}
        <View style={styles.card}>
          <View style={styles.labelRow}>
            <ThemedText style={styles.cardTitle}>Creativity (Temperature)</ThemedText>
            <ThemedText style={styles.valueDisplay}>{temperature.toFixed(1)}</ThemedText>
          </View>
          <ThemedText style={styles.cardDesc}>
            Lower values are precise and repetitive; higher values are creative and random.
          </ThemedText>
          
          <View style={styles.tempControls}>
            <Pressable 
              style={[styles.tempBtn, temperature === 0.2 && styles.tempBtnActive]} 
              onPress={() => setTemperature(0.2)}
            >
              <ThemedText style={[styles.tempBtnText, temperature === 0.2 && styles.tempBtnTextActive]}>0.2 Precise</ThemedText>
            </Pressable>
            <Pressable 
              style={[styles.tempBtn, temperature === 0.7 && styles.tempBtnActive]} 
              onPress={() => setTemperature(0.7)}
            >
              <ThemedText style={[styles.tempBtnText, temperature === 0.7 && styles.tempBtnTextActive]}>0.7 Default</ThemedText>
            </Pressable>
            <Pressable 
              style={[styles.tempBtn, temperature === 1.0 && styles.tempBtnActive]} 
              onPress={() => setTemperature(1.0)}
            >
              <ThemedText style={[styles.tempBtnText, temperature === 1.0 && styles.tempBtnTextActive]}>1.0 Creative</ThemedText>
            </Pressable>
          </View>
        </View>

        {/* Max Tokens settings */}
        <View style={styles.card}>
          <View style={styles.labelRow}>
            <ThemedText style={styles.cardTitle}>Max Response Tokens</ThemedText>
            <ThemedText style={styles.valueDisplay}>{maxTokens}</ThemedText>
          </View>
          <View style={styles.tempControls}>
            {[512, 1024, 2048, 4096].map((tokens) => (
              <Pressable 
                key={tokens}
                style={[styles.tempBtn, maxTokens === tokens && styles.tempBtnActive]} 
                onPress={() => setMaxTokens(tokens)}
              >
                <ThemedText style={[styles.tempBtnText, maxTokens === tokens && styles.tempBtnTextActive]}>{tokens}</ThemedText>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Removed Reset Engine Section since inference is local */}

        {/* Footer Actions */}
        <View style={styles.actionsRow}>
          <Pressable style={[styles.footerBtn, styles.cancelBtn]} onPress={() => router.back()}>
            <ThemedText style={styles.cancelBtnText}>Cancel</ThemedText>
          </Pressable>
          <Pressable style={[styles.footerBtn, styles.saveBtn]} onPress={handleSave}>
            <ThemedText style={styles.saveBtnText}>Save Settings</ThemedText>
          </Pressable>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b0d0e',
  },
  scrollContent: {
    padding: 24,
    paddingBottom: 48,
  },
  header: {
    marginBottom: 24,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#ECEDEE',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#9BA1A6',
    marginTop: 4,
  },
  card: {
    backgroundColor: '#16191b',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ECEDEE',
    marginBottom: 10,
  },
  cardDesc: {
    fontSize: 13,
    color: '#9BA1A6',
    marginBottom: 12,
    lineHeight: 18,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0b0d0e',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  pulseDotOnline: {
    backgroundColor: '#4caf50',
    shadowColor: '#4caf50',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  pulseDotOffline: {
    backgroundColor: '#f44336',
  },
  pulseDotChecking: {
    backgroundColor: '#ffeb3b',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#ECEDEE',
  },
  refreshBtn: {
    backgroundColor: '#0b0d0e',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#24292e',
  },
  healthStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 15,
    paddingTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#24292e',
  },
  statText: {
    fontSize: 12,
    color: '#9BA1A6',
  },
  statVal: {
    fontWeight: '600',
    color: '#ECEDEE',
  },
  warningText: {
    fontSize: 12,
    color: '#ff9800',
    marginTop: 12,
    lineHeight: 16,
  },
  input: {
    backgroundColor: '#0b0d0e',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
    color: '#ECEDEE',
    borderWidth: 1,
    borderColor: '#24292e',
  },
  textArea: {
    height: 90,
    textAlignVertical: 'top',
  },
  presetContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  presetBadge: {
    backgroundColor: '#202428',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2d333b',
  },
  presetText: {
    fontSize: 11,
    color: '#9BA1A6',
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  valueDisplay: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#00adb5',
  },
  tempControls: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  tempBtn: {
    flex: 1,
    backgroundColor: '#0b0d0e',
    borderWidth: 1,
    borderColor: '#24292e',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  tempBtnActive: {
    borderColor: '#00adb5',
    backgroundColor: '#00adb522',
  },
  tempBtnText: {
    fontSize: 12,
    color: '#9BA1A6',
    fontWeight: '500',
  },
  tempBtnTextActive: {
    color: '#00adb5',
    fontWeight: 'bold',
  },
  dangerCard: {
    borderColor: '#f44336aa',
  },
  dangerTitle: {
    color: '#f44336',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 4,
  },
  dangerBtn: {
    backgroundColor: '#f44336',
  },
  dangerBtnText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  dangerStatus: {
    fontSize: 11,
    color: '#9BA1A6',
    marginTop: 8,
    textAlign: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    marginTop: 10,
  },
  footerBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    backgroundColor: '#16191b',
    borderWidth: 1,
    borderColor: '#24292e',
  },
  cancelBtnText: {
    color: '#9BA1A6',
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: '#00adb5',
  },
  saveBtnText: {
    color: '#ffffff',
    fontWeight: 'bold',
  },
});
