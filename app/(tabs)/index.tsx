import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, TextInput, Pressable, ScrollView, View, ActivityIndicator, KeyboardAvoidingView, Platform, Clipboard, AppState, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { DEFAULT_SETTINGS, AppSettings } from '../modal';
import { storageGet, storageSet } from '@/utils/storage';
import { AppEvents } from '@/utils/AppEvents';
import { getResolvedEndpoint } from '@/utils/network';
import { checkModelExists, downloadModel, loadLlamaContext, getLlamaContext, cancelDownload } from '@/utils/llama';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  lastUpdated: string;
}

export default function ChatScreen() {
  const router = useRouter();
  
  // Settings & Configuration state
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  
  // Model state
  const [modelExists, setModelExists] = useState<boolean>(false);
  const [isModelLoading, setIsModelLoading] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [modelError, setModelError] = useState<string | null>(null);
  
  // Chat state
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState<string>('');
  
  // Generation state
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // References
  const scrollViewRef = useRef<ScrollView>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isGeneratingRef = useRef<boolean>(false);

  // Load settings and chats
  const loadSettingsAndChats = async () => {
    try {
      // 1. Load settings
      const savedSettings = await storageGet('lagent_settings');
      let currentSettings = DEFAULT_SETTINGS;
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings) as any;
        currentSettings = {
          ...DEFAULT_SETTINGS,
          ...parsed,
          modelDownloadUrl: parsed.modelDownloadUrl || DEFAULT_SETTINGS.modelDownloadUrl
        };
        setSettings(currentSettings);
      }

      // Check if model exists and try loading it
      const exists = await checkModelExists();
      setModelExists(exists);
      if (exists) {
        setIsModelLoading(true);
        try {
          await loadLlamaContext();
        } catch (err: any) {
          setModelError(err.message || 'Failed to initialize local model');
          setModelExists(false);
        } finally {
          setIsModelLoading(false);
        }
      }

      // 2. Load all chat sessions
      const savedSessions = await storageGet('lagent_chat_sessions');
      let loadedSessions: ChatSession[] = [];
      if (savedSessions) {
        loadedSessions = JSON.parse(savedSessions) as ChatSession[];
        setSessions(loadedSessions);
      }

      // 3. Load active session
      const savedActiveId = await storageGet('lagent_active_session_id');
      if (savedActiveId && loadedSessions.some(s => s.id === savedActiveId)) {
        setActiveSessionId(savedActiveId);
        const activeSes = loadedSessions.find(s => s.id === savedActiveId);
        if (activeSes) {
          setMessages(activeSes.messages);
        }
      } else {
        // No active session or it was deleted, start a new one
        startNewSession(loadedSessions);
      }
    } catch (e) {
      console.error("Failed to load settings or chat history:", e);
    }
  };

  // Mount logic
  useEffect(() => {
    loadSettingsAndChats();

    // Listen for custom app events (cross-screen communication)
    AppEvents.on('lagent_settings_changed', loadSettingsAndChats);
    AppEvents.on('lagent_active_session_changed', loadSettingsAndChats);

    // Reload when app comes back to foreground
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') loadSettingsAndChats();
    });

    return () => {
      AppEvents.off('lagent_settings_changed', loadSettingsAndChats);
      AppEvents.off('lagent_active_session_changed', loadSettingsAndChats);
      appStateSub.remove();
    };
  }, []);

  // Auto-scroll to bottom when messages or generation state changes
  useEffect(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  }, [messages, isGenerating, isThinking]);

  // Download model manually
  const startModelDownload = async () => {
    setIsDownloading(true);
    setDownloadProgress(0);
    setModelError(null);
    try {
      await downloadModel(settings.modelDownloadUrl, (prog) => {
        setDownloadProgress(prog);
      });
      setModelExists(true);
      setIsModelLoading(true);
      await loadLlamaContext();
    } catch (err: any) {
      setModelError(err.message || 'Download failed');
      setModelExists(false);
    } finally {
      setIsDownloading(false);
      setIsModelLoading(false);
    }
  };

  // Start a fresh new session
  const startNewSession = async (currentSessions: ChatSession[] = sessions) => {
    // Abort if generating
    handleStopGeneration();

    const newId = 'session_' + Date.now();
    const newSession: ChatSession = {
      id: newId,
      title: 'New Chat',
      messages: [],
      lastUpdated: new Date().toISOString()
    };

    const updated = [newSession, ...currentSessions];
    setSessions(updated);
    setActiveSessionId(newId);
    setMessages([]);
    await storageSet('lagent_chat_sessions', JSON.stringify(updated));
    await storageSet('lagent_active_session_id', newId);

    // Notify history tab
    AppEvents.emit('lagent_chats_updated');
  };

  // Stop current streaming generation
  const handleStopGeneration = () => {
    const ctx = getLlamaContext();
    if (ctx) {
      try {
        ctx.stopCompletion();
      } catch (e) {
        // ignore
      }
    }
    setIsGenerating(false);
    setIsThinking(false);
    isGeneratingRef.current = false;
  };

  // Send a message
  const handleSendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isGenerating) return;

    setInputText('');
    handleStopGeneration();

    // Create user message
    const userMsg: Message = {
      id: 'msg_' + Date.now(),
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString()
    };

    // Update active messages
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setIsThinking(true);
    setIsGenerating(true);
    isGeneratingRef.current = true;

    try {
      const ctx = getLlamaContext();
      if (!ctx) {
        throw new Error("Local model is not loaded or downloading.");
      }

      // Format prompt for Llama 3 Instruct template
      let promptString = `<|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\n${settings.systemPrompt}<|eot_id|>`;
      for (const msg of updatedMessages) {
        if (msg.role === 'system') continue;
        promptString += `<|start_header_id|>${msg.role}<|end_header_id|>\n\n${msg.content}<|eot_id|>`;
      }
      promptString += `<|start_header_id|>assistant<|end_header_id|>\n\n`;

      const assistantMsgId = 'msg_ai_' + Date.now();
      const assistantMsg: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString()
      };
      setMessages([...updatedMessages, assistantMsg]);
      setIsThinking(false);

      let fullContent = '';
      
      await ctx.completion(
        {
          prompt: promptString,
          n_predict: settings.maxTokens,
          temperature: settings.temperature,
          stop: ["<|eot_id|>", "<|end_of_text|>"]
        },
        (data) => {
          if (!isGeneratingRef.current) return;
          fullContent += data.token;
          setMessages(prev => prev.map(m =>
            m.id === assistantMsgId ? { ...m, content: fullContent } : m
          ));
        }
      );

      finalizeChatHistory([...updatedMessages, { ...assistantMsg, content: fullContent }], trimmed);

    } catch (error: any) {
      console.error(`Generation error:`, error);
      setIsThinking(false);
      setIsGenerating(false);
      isGeneratingRef.current = false;

      const errorMsg: Message = {
        id: 'msg_err_' + Date.now(),
        role: 'system',
        content: `⚠️ Error running local model: ${error.message || 'Unknown error'}. Please check settings and ensure the model is downloaded.`,
        timestamp: new Date().toISOString()
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsGenerating(false);
      setIsThinking(false);
      isGeneratingRef.current = false;
    }
  };

  // Finalize chat session updates and save to storage
  const finalizeChatHistory = async (currentMsgs: Message[], userPrompt: string) => {
    // Load sessions
    const saved = await storageGet('lagent_chat_sessions');
    let loaded: ChatSession[] = [];
    if (saved) {
      loaded = JSON.parse(saved) as ChatSession[];
    }

    // Find the session we need to update
    const sessionIdx = loaded.findIndex(s => s.id === activeSessionId);
    if (sessionIdx !== -1) {
      const activeSes = loaded[sessionIdx];
      
      // Update messages
      activeSes.messages = currentMsgs;
      activeSes.lastUpdated = new Date().toISOString();

      // Auto-title if it was "New Chat" and has messages
      if (activeSes.title === 'New Chat' && currentMsgs.length > 0) {
        // Use first 5 words of user prompt as title
        const words = userPrompt.split(' ');
        const title = words.slice(0, 5).join(' ') + (words.length > 5 ? '...' : '');
        activeSes.title = title;
      }

      // Move to top of list
      loaded.splice(sessionIdx, 1);
      loaded = [activeSes, ...loaded];

      // Save
      setSessions(loaded);
      await storageSet('lagent_chat_sessions', JSON.stringify(loaded));

      // Notify history tab
      AppEvents.emit('lagent_chats_updated');
    }
  };

  // Copy message to Clipboard
  const handleCopyMessage = (text: string, msgId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
    } else {
      Clipboard.setString(text);
    }
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Inline formatting helper for bubbles
  const renderInlineFormatting = (text: string) => {
    const tokens = text.split(/(\*\*.*?\*\*|`.*?`)/g);
    return tokens.map((token, i) => {
      if (token.startsWith('**') && token.endsWith('**')) {
        return (
          <ThemedText key={i} style={styles.boldText}>
            {token.slice(2, -2)}
          </ThemedText>
        );
      }
      if (token.startsWith('`') && token.endsWith('`')) {
        return (
          <ThemedText key={i} style={styles.inlineCodeText}>
            {token.slice(1, -1)}
          </ThemedText>
        );
      }
      return token;
    });
  };

  // Message body parser for code blocks
  const renderMessageContent = (content: string) => {
    if (!content) return null;
    const parts = content.split(/(```[\s\S]*?```)/g);
    return parts.map((part, index) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        // Extract language and code
        const match = part.match(/```(\w*)\n([\s\S]*?)```/);
        const lang = match ? match[1] : '';
        const code = match ? match[2] : part.slice(3, -3);
        
        return (
          <View key={index} style={styles.codeBlockContainer}>
            <View style={styles.codeBlockHeader}>
              <ThemedText style={styles.codeBlockLang}>{lang || 'code'}</ThemedText>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={true} style={styles.codeScroll}>
              <ThemedText style={styles.codeText}>{code.trim()}</ThemedText>
            </ScrollView>
          </View>
        );
      }
      
      return (
        <ThemedText key={index} style={styles.messageText}>
          {renderInlineFormatting(part)}
        </ThemedText>
      );
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style="light" backgroundColor="#0b0d0e" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 60 : 0}
      >
        <ThemedView style={styles.container}>
          {/* Header Bar */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Image 
                source={require('../../assets/images/icon.png')} 
                style={styles.headerLogo} 
              />
              <ThemedText style={styles.headerTitle}>Lagent</ThemedText>
              <View style={[
                styles.healthDot,
                modelExists ? styles.healthDotOnline : styles.healthDotOffline
              ]} />
              <ThemedText style={styles.headerTag}>Local AI</ThemedText>
            </View>

            <View style={styles.headerRight}>
              <Pressable style={styles.headerActionBtn} onPress={() => startNewSession()}>
                <IconSymbol size={20} name="plus" color="#ECEDEE" />
              </Pressable>
              <Pressable style={styles.headerActionBtn} onPress={() => router.push('/modal')}>
                <IconSymbol size={20} name="gearshape.fill" color="#ECEDEE" />
              </Pressable>
            </View>
          </View>

        {/* Scroll Content */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.chatList}
          contentContainerStyle={styles.chatListContent}
          showsVerticalScrollIndicator={true}
        >
          {messages.length === 0 ? (
            /* Blank Slate / Preset Prompts */
            <View style={styles.blankState}>
              <ThemedText style={styles.greetingTitle}>I'm Lagent.</ThemedText>
              <ThemedText style={styles.greetingSubtitle}>
                Your local, secure, and private on-device developer AI.
              </ThemedText>

              {isModelLoading ? (
                <View style={styles.downloadContainer}>
                  <ActivityIndicator size="large" color="#00adb5" style={{ marginBottom: 16 }} />
                  <ThemedText style={styles.downloadDesc}>
                    Loading 1.6GB AI model into device memory...{'\n'}This may take 5-10 seconds.
                  </ThemedText>
                </View>
              ) : !modelExists ? (
                <View style={styles.downloadContainer}>
                  <ThemedText style={styles.downloadDesc}>
                    To run inference securely on your device without the cloud, you must download the local AI model (approx 1.6GB).
                  </ThemedText>
                  
                  {modelError ? <ThemedText style={styles.errorText}>{modelError}</ThemedText> : null}
                  
                  {isDownloading ? (
                    <View style={styles.progressContainer}>
                      <ThemedText style={styles.progressText}>Downloading: {(downloadProgress * 100).toFixed(1)}%</ThemedText>
                      <View style={styles.progressBarBg}>
                        <View style={[styles.progressBarFill, { width: `${downloadProgress * 100}%` }]} />
                      </View>
                      <Pressable style={styles.cancelDownloadBtn} onPress={async () => {
                        await cancelDownload();
                        setIsDownloading(false);
                      }}>
                        <ThemedText style={styles.cancelDownloadText}>Cancel</ThemedText>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable style={styles.downloadBtn} onPress={startModelDownload}>
                      <ThemedText style={styles.downloadBtnText}>Download Local Model</ThemedText>
                    </Pressable>
                  )}
                </View>
              ) : (
                <View style={styles.presetGrid}>
                  <Pressable style={styles.presetCard} onPress={() => handleSendMessage("Write a React Native code snippet for a beautiful glassmorphism card.")}>
                    <ThemedText style={styles.presetCardEmoji}>💡</ThemedText>
                    <ThemedText style={styles.presetCardTitle}>Code styled card</ThemedText>
                    <ThemedText style={styles.presetCardDesc}>Write React Native UI code</ThemedText>
                  </Pressable>

                  <Pressable style={styles.presetCard} onPress={() => handleSendMessage("Refactor this Node.js script to run asynchronously using promises.")}>
                    <ThemedText style={styles.presetCardEmoji}>✍️</ThemedText>
                    <ThemedText style={styles.presetCardTitle}>Async refactoring</ThemedText>
                    <ThemedText style={styles.presetCardDesc}>Optimize Node.js script</ThemedText>
                  </Pressable>

                  <Pressable style={styles.presetCard} onPress={() => handleSendMessage("Explain system design architecture for a local offline chat app in 3 bullet points.")}>
                    <ThemedText style={styles.presetCardEmoji}>🚀</ThemedText>
                    <ThemedText style={styles.presetCardTitle}>System Design</ThemedText>
                    <ThemedText style={styles.presetCardDesc}>Local chat architecture</ThemedText>
                  </Pressable>

                  <Pressable style={styles.presetCard} onPress={() => handleSendMessage("A box has 3 red balls and 7 blue balls. What is the probability of picking 2 red balls sequentially without replacement?")}>
                    <ThemedText style={styles.presetCardEmoji}>🧠</ThemedText>
                    <ThemedText style={styles.presetCardTitle}>Math logic puzzle</ThemedText>
                    <ThemedText style={styles.presetCardDesc}>Test the model reasoning</ThemedText>
                  </Pressable>
                </View>
              )}
            </View>
          ) : (
            /* Render Messages list */
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSystem = msg.role === 'system';

              if (isSystem) {
                return (
                  <View key={msg.id} style={styles.systemMessageContainer}>
                    <ThemedText style={styles.systemMessageText}>{msg.content}</ThemedText>
                  </View>
                );
              }

              return (
                <View key={msg.id} style={[
                  styles.messageRow,
                  isUser ? styles.messageRowUser : styles.messageRowAssistant
                ]}>
                  {/* AI Avatar */}
                  {!isUser && (
                    <View style={styles.avatar}>
                      <ThemedText style={styles.avatarText}>L</ThemedText>
                    </View>
                  )}

                  {/* Bubble body */}
                  <View style={[
                    styles.bubble,
                    isUser ? styles.bubbleUser : styles.bubbleAssistant
                  ]}>
                    {renderMessageContent(msg.content)}

                    {/* Cursor while generating active message */}
                    {isGenerating && !isThinking && msg.id === messages[messages.length - 1].id && (
                      <ThemedText style={styles.cursor}>▋</ThemedText>
                    )}

                    {/* Copy Utility Button for Assistant */}
                    {!isUser && msg.content ? (
                      <View style={styles.bubbleActionRow}>
                        <Pressable 
                          style={styles.copyBtn} 
                          onPress={() => handleCopyMessage(msg.content, msg.id)}
                        >
                          <IconSymbol 
                            size={12} 
                            name={copiedId === msg.id ? "sparkles" : "doc.on.doc.fill"} 
                            color={copiedId === msg.id ? "#4caf50" : "#687076"} 
                          />
                          <ThemedText style={[
                            styles.copyText,
                            copiedId === msg.id && { color: '#4caf50' }
                          ]}>
                            {copiedId === msg.id ? "Copied!" : "Copy"}
                          </ThemedText>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}

          {/* Thinking loading indicator */}
          {isThinking && (
            <View style={[styles.messageRow, styles.messageRowAssistant]}>
              <View style={styles.avatar}>
                <ThemedText style={styles.avatarText}>L</ThemedText>
              </View>
              <View style={[styles.bubble, styles.bubbleAssistant, styles.thinkingBubble]}>
                <ActivityIndicator color="#00adb5" size="small" style={{ marginRight: 8 }} />
                <ThemedText style={styles.thinkingText}>Lagent is thinking...</ThemedText>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Input Bar Section */}
        <View style={styles.inputArea}>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.inputField, isModelLoading && { opacity: 0.5 }]}
              value={inputText}
              onChangeText={setInputText}
              placeholder={isModelLoading ? "Loading model..." : "Ask Lagent anything..."}
              placeholderTextColor="#687076"
              multiline
              maxLength={4000}
              editable={!isModelLoading}
              onSubmitEditing={() => !isModelLoading && handleSendMessage(inputText)}
            />

            {isGenerating ? (
              <Pressable style={[styles.sendBtn, styles.stopBtn]} onPress={handleStopGeneration}>
                <IconSymbol size={18} name="square.fill" color="#ffffff" />
              </Pressable>
            ) : (
              <Pressable 
                style={[
                  styles.sendBtn, 
                  (!inputText.trim() || isModelLoading) && styles.sendBtnDisabled
                ]} 
                onPress={() => handleSendMessage(inputText)}
                disabled={!inputText.trim() || isModelLoading}
              >
                <IconSymbol size={18} name="paperplane.fill" color="#ffffff" />
              </Pressable>
            )}
          </View>

          <ThemedText style={styles.disclaimer}>
            Offline & Local: Lagent executes locally on your CPU/GPU context.
          </ThemedText>
        </View>
      </ThemedView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b0d0e',
  },
  header: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#16191b',
    backgroundColor: '#0b0d0e',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
    marginRight: 10,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#ECEDEE',
    marginRight: 8,
  },
  healthDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  healthDotOnline: {
    backgroundColor: '#4caf50',
    shadowColor: '#4caf50',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  healthDotOffline: {
    backgroundColor: '#f44336',
  },
  headerTag: {
    fontSize: 11,
    color: '#00adb5',
    fontWeight: '600',
    backgroundColor: '#00adb515',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#00adb522',
  },
  headerRight: {
    flexDirection: 'row',
    gap: 12,
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#16191b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#24292e',
  },
  chatList: {
    flex: 1,
  },
  chatListContent: {
    padding: 20,
    paddingBottom: 40,
  },
  blankState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 30,
  },
  greetingTitle: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#ffffff',
    textAlign: 'center',
    marginBottom: 8,
  },
  greetingSubtitle: {
    fontSize: 14,
    color: '#9BA1A6',
    textAlign: 'center',
    maxWidth: 280,
    marginBottom: 40,
    lineHeight: 20,
  },
  downloadContainer: {
    width: '100%',
    maxWidth: 350,
    backgroundColor: '#16191b',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#24292e',
    alignItems: 'center',
  },
  downloadDesc: {
    color: '#9BA1A6',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  downloadBtn: {
    backgroundColor: '#00adb5',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
    width: '100%',
    alignItems: 'center',
  },
  downloadBtnText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 15,
  },
  progressContainer: {
    width: '100%',
    alignItems: 'center',
  },
  progressText: {
    color: '#ECEDEE',
    fontSize: 14,
    marginBottom: 8,
    fontWeight: 'bold',
  },
  progressBarBg: {
    width: '100%',
    height: 8,
    backgroundColor: '#24292e',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 16,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#00adb5',
  },
  cancelDownloadBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  cancelDownloadText: {
    color: '#f44336',
    fontSize: 14,
    fontWeight: '500',
  },
  errorText: {
    color: '#f44336',
    fontSize: 13,
    marginBottom: 16,
    textAlign: 'center',
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 16,
    width: '100%',
    maxWidth: 500,
  },
  presetCard: {
    width: '47%',
    backgroundColor: '#16191b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  presetCardEmoji: {
    fontSize: 20,
    marginBottom: 8,
  },
  presetCardTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#ECEDEE',
    marginBottom: 4,
  },
  presetCardDesc: {
    fontSize: 10,
    color: '#9BA1A6',
    lineHeight: 14,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 20,
    width: '100%',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#00adb5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 4,
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 'bold',
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  bubbleUser: {
    backgroundColor: '#202428',
    borderTopRightRadius: 4,
    borderWidth: 1,
    borderColor: '#2d333b',
  },
  bubbleAssistant: {
    backgroundColor: '#16191b',
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  messageText: {
    fontSize: 14,
    color: '#ECEDEE',
    lineHeight: 22,
  },
  boldText: {
    fontWeight: 'bold',
    color: '#ffffff',
  },
  inlineCodeText: {
    fontFamily: Platform.select({ ios: 'Courier', android: 'monospace', web: 'monospace' }),
    backgroundColor: '#0b0d0e',
    color: '#ff7b72',
    paddingHorizontal: 4,
    borderRadius: 4,
    fontSize: 12.5,
  },
  codeBlockContainer: {
    backgroundColor: '#0b0d0e',
    borderRadius: 10,
    marginVertical: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#24292e',
  },
  codeBlockHeader: {
    backgroundColor: '#16191b',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#24292e',
  },
  codeBlockLang: {
    fontSize: 10,
    color: '#9BA1A6',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  codeScroll: {
    padding: 12,
  },
  codeText: {
    fontFamily: Platform.select({ ios: 'Courier', android: 'monospace', web: 'monospace' }),
    color: '#8ddb8c',
    fontSize: 12.5,
    lineHeight: 18,
  },
  cursor: {
    fontSize: 14,
    color: '#00adb5',
  },
  bubbleActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#24292e',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#202428',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  copyText: {
    fontSize: 9,
    color: '#9BA1A6',
    marginLeft: 4,
    fontWeight: '600',
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thinkingText: {
    fontSize: 13,
    color: '#9BA1A6',
    fontStyle: 'italic',
  },
  systemMessageContainer: {
    alignSelf: 'center',
    backgroundColor: '#f4433615',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginVertical: 15,
    borderWidth: 1,
    borderColor: '#f4433622',
  },
  systemMessageText: {
    color: '#f44336',
    fontSize: 12,
    textAlign: 'center',
  },
  inputArea: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#16191b',
    backgroundColor: '#0b0d0e',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16191b',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  inputField: {
    flex: 1,
    color: '#ECEDEE',
    fontSize: 14,
    paddingVertical: 8,
    maxHeight: 100,
    outlineStyle: 'none',
  } as any,
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#00adb5',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  sendBtnDisabled: {
    backgroundColor: '#1f2d30',
  },
  stopBtn: {
    backgroundColor: '#f44336',
  },
  disclaimer: {
    fontSize: 10,
    color: '#687076',
    textAlign: 'center',
    marginTop: 8,
  },
});
