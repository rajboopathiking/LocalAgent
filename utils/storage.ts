/**
 * storage.ts — cross-platform key/value storage helper.
 * Uses AsyncStorage on native (iOS/Android) and localStorage on Web.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const isWeb = Platform.OS === 'web';

export const storageGet = async (key: string): Promise<string | null> => {
  if (isWeb && typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage.getItem(key);
  }
  return AsyncStorage.getItem(key);
};

export const storageSet = async (key: string, value: string): Promise<void> => {
  if (isWeb && typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(key, value);
    return;
  }
  await AsyncStorage.setItem(key, value);
};

export const storageRemove = async (key: string): Promise<void> => {
  if (isWeb && typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(key);
    return;
  }
  await AsyncStorage.removeItem(key);
};
