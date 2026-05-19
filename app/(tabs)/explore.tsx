import React, { useState, useEffect } from 'react';
import { StyleSheet, Pressable, View, FlatList, Alert, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { storageGet, storageSet } from '@/utils/storage';
import { AppEvents } from '@/utils/AppEvents';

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

export default function ExploreScreen() {
  const router = useRouter();
  const [sessions, setSessions] = useState<ChatSession[]>([]);

  // Function to load all saved conversations from storage
  const loadSessions = async () => {
    try {
      const saved = await storageGet('lagent_chat_sessions');
      if (saved) {
        const parsed = JSON.parse(saved) as ChatSession[];
        // Sort sessions by lastUpdated in descending order (newest first)
        parsed.sort((a, b) => new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime());
        setSessions(parsed);
      } else {
        setSessions([]);
      }
    } catch (e) {
      console.error("Failed to load saved chat sessions:", e);
    }
  };

  // Load sessions when screen loads, and listen for refresh events
  useEffect(() => {
    loadSessions();

    AppEvents.on('lagent_chats_updated', loadSessions);

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') loadSessions();
    });

    return () => {
      AppEvents.off('lagent_chats_updated', loadSessions);
      appStateSub.remove();
    };
  }, []);

  // Handle clicking a saved session to load it
  const handleSelectSession = async (sessionId: string) => {
    await storageSet('lagent_active_session_id', sessionId);

    // Notify Chat screen to reload
    AppEvents.emit('lagent_active_session_changed');

    // Navigate back to the main Chat screen (tab)
    router.replace('/');
  };

  // Handle deleting a saved session
  const handleDeleteSession = (sessionId: string, e: any) => {
    e.stopPropagation(); // Avoid triggering card click

    const performDelete = async () => {
      try {
        const saved = await storageGet('lagent_chat_sessions');
        if (saved) {
          let parsed = JSON.parse(saved) as ChatSession[];
          parsed = parsed.filter(s => s.id !== sessionId);
          await storageSet('lagent_chat_sessions', JSON.stringify(parsed));

          // If the deleted session was the active one, clear active session reference
          const activeId = await storageGet('lagent_active_session_id');
          if (activeId === sessionId) {
            await storageSet('lagent_active_session_id', '');
          }

          // Reload list and notify Chat screen
          loadSessions();
          AppEvents.emit('lagent_chats_updated');
          AppEvents.emit('lagent_active_session_changed');
        }
      } catch (err) {
        console.error("Error deleting session:", err);
      }
    };

    // Use Alert.alert on native; on web fall back gracefully
    Alert.alert(
      "Delete Chat",
      "Are you sure you want to delete this conversation?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: performDelete }
      ]
    );
  };

  // Formatter for relative timestamps
  const formatTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays === 1) return 'Yesterday';
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch (e) {
      return '';
    }
  };

  const renderSessionItem = ({ item }: { item: ChatSession }) => {
    const lastMsg = item.messages.length > 0 ? item.messages[item.messages.length - 1] : null;
    const msgPreview = lastMsg 
      ? lastMsg.content.slice(0, 75) + (lastMsg.content.length > 75 ? '...' : '') 
      : 'Empty conversation';

    return (
      <Pressable style={styles.card} onPress={() => handleSelectSession(item.id)}>
        <View style={styles.cardHeader}>
          <View style={styles.titleWrapper}>
            <IconSymbol size={18} name="message.fill" color="#00adb5" style={{ marginRight: 8 }} />
            <ThemedText style={styles.sessionTitle} numberOfLines={1}>
              {item.title || 'Untitled Conversation'}
            </ThemedText>
          </View>
          <ThemedText style={styles.timestamp}>
            {formatTime(item.lastUpdated)}
          </ThemedText>
        </View>

        <ThemedText style={styles.previewText} numberOfLines={2}>
          {msgPreview}
        </ThemedText>

        <View style={styles.cardFooter}>
          <ThemedText style={styles.msgCount}>
            {item.messages.length} message{item.messages.length !== 1 ? 's' : ''}
          </ThemedText>
          <Pressable 
            style={styles.deleteBtn} 
            onPress={(e) => handleDeleteSession(item.id, e)}
          >
            <IconSymbol size={16} name="trash.fill" color="#f44336" />
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#0b0d0e' }} edges={['top', 'left', 'right']}>
      <StatusBar style="light" backgroundColor="#0b0d0e" />
      <ThemedView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <ThemedText type="title" style={styles.headerTitle}>Saved Conversations</ThemedText>
          <ThemedText style={styles.headerSubtitle}>Locally stored chat logs</ThemedText>
        </View>

        {sessions.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconBg}>
              <IconSymbol size={48} name="clock.fill" color="#24292e" />
            </View>
            <ThemedText style={styles.emptyTitle}>No saved chats yet</ThemedText>
            <ThemedText style={styles.emptyDesc}>
              Your conversations with Lagent are encrypted and saved locally in your browser/device context.
            </ThemedText>
            <Pressable style={styles.startBtn} onPress={() => router.replace('/')}>
              <ThemedText style={styles.startBtnText}>Start a New Chat</ThemedText>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={sessions}
            keyExtractor={(item) => item.id}
            renderItem={renderSessionItem}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        )}
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b0d0e',
    paddingHorizontal: 20,
  },
  header: {
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#16191b',
    marginBottom: 20,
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
  listContent: {
    paddingBottom: 24,
  },
  card: {
    backgroundColor: '#16191b',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  titleWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  sessionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ECEDEE',
    flex: 1,
  },
  timestamp: {
    fontSize: 11,
    color: '#687076',
  },
  previewText: {
    fontSize: 13,
    color: '#9BA1A6',
    lineHeight: 18,
    marginBottom: 12,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#24292e',
    paddingTop: 10,
  },
  msgCount: {
    fontSize: 11,
    color: '#687076',
  },
  deleteBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ff4d4f15',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: -40,
  },
  emptyIconBg: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#16191b',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#24292e',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ECEDEE',
    marginBottom: 8,
  },
  emptyDesc: {
    fontSize: 13,
    color: '#9BA1A6',
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  startBtn: {
    backgroundColor: '#00adb5',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    elevation: 2,
  },
  startBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
});
