import * as FileSystem from 'expo-file-system/legacy';
import { initLlama, LlamaContext } from 'llama.rn';

let llamaContext: LlamaContext | null = null;
let currentDownload: FileSystem.DownloadResumable | null = null;

export const MODEL_FILENAME = 'llama-model.gguf';
export const MODEL_LOCAL_PATH = `${FileSystem.documentDirectory}${MODEL_FILENAME}`;

// Check if model exists locally
export const checkModelExists = async (): Promise<boolean> => {
  try {
    const info = await FileSystem.getInfoAsync(MODEL_LOCAL_PATH);
    return info.exists && info.size > 1000000; // Must be at least 1MB to be considered valid
  } catch (e) {
    return false;
  }
};

// Download model
export const downloadModel = async (
  downloadUrl: string, 
  onProgress: (progress: number) => void
): Promise<void> => {
  if (currentDownload) {
    throw new Error('Download already in progress');
  }

  const callback = (downloadProgress: FileSystem.DownloadProgressData) => {
    const progress = downloadProgress.totalBytesWritten / downloadProgress.totalBytesExpectedToWrite;
    onProgress(progress);
  };

  currentDownload = FileSystem.createDownloadResumable(
    downloadUrl,
    MODEL_LOCAL_PATH,
    {},
    callback
  );

  try {
    const result = await currentDownload.downloadAsync();
    if (!result) throw new Error('Download failed');
  } finally {
    currentDownload = null;
  }
};

export const cancelDownload = async (): Promise<void> => {
  if (currentDownload) {
    await currentDownload.cancelAsync();
    currentDownload = null;
  }
};

// Initialize the local Llama engine
export const loadLlamaContext = async (): Promise<void> => {
  if (llamaContext) return;
  const exists = await checkModelExists();
  if (!exists) throw new Error('Model file not found on device storage');

  try {
    llamaContext = await initLlama({
      model: MODEL_LOCAL_PATH.replace('file://', ''),
      use_mlock: true,
      n_ctx: 2048,
      n_gpu_layers: 99, // Will use Metal on iOS, OpenCL/CPU on Android
    });
  } catch (e) {
    llamaContext = null;
    throw e;
  }
};

export const getLlamaContext = (): LlamaContext | null => {
  return llamaContext;
};

export const releaseLlamaContext = async (): Promise<void> => {
  if (llamaContext) {
    await llamaContext.release();
    llamaContext = null;
  }
};
