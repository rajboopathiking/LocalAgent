/**
 * AppEvents — a minimal in-memory pub/sub event emitter.
 * Replaces browser-only window.addEventListener / window.dispatchEvent
 * so custom events work the same on iOS, Android, and Web.
 */

type Listener = () => void;
type EventName =
  | 'lagent_settings_changed'
  | 'lagent_active_session_changed'
  | 'lagent_chats_updated';

const listeners: Record<string, Set<Listener>> = {};

export const AppEvents = {
  on(event: EventName, listener: Listener) {
    if (!listeners[event]) {
      listeners[event] = new Set();
    }
    listeners[event].add(listener);
  },

  off(event: EventName, listener: Listener) {
    listeners[event]?.delete(listener);
  },

  emit(event: EventName) {
    listeners[event]?.forEach((l) => l());
  },
};
