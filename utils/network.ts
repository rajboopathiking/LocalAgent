import { Platform, NativeModules } from 'react-native';

/**
 * Resolves localhost/127.0.0.1 to the correct IP address:
 * Extracts the Metro packager IP from SourceCode.scriptURL and maps localhost to it.
 * This guarantees physical devices and emulators connect to the correct host machine.
 */
export const getResolvedEndpoint = (configuredEndpoint: string): string => {
  let endpoint = configuredEndpoint.trim();
  
  // Ensure protocol exists
  if (!endpoint.startsWith('http://') && !endpoint.startsWith('https://')) {
    endpoint = 'http://' + endpoint;
  }
  
  // Remove trailing slash if present
  if (endpoint.endsWith('/')) {
    endpoint = endpoint.slice(0, -1);
  }

  if (Platform.OS === 'web') {
    return endpoint;
  }

  // Treat localhost, 127.0.0.1, and 10.0.2.2 as interchangeable local hostnames
  const hasLocalhost = endpoint.includes('localhost') || endpoint.includes('127.0.0.1') || endpoint.includes('10.0.2.2');

  if (hasLocalhost) {
    try {
      const scriptURL = NativeModules.SourceCode?.scriptURL;
      if (scriptURL) {
        const urlParts = scriptURL.split('//')[1].split(':')[0];
        if (urlParts && urlParts !== 'localhost' && urlParts !== '127.0.0.1' && urlParts !== '10.0.2.2') {
          return endpoint.replace(/localhost|127\.0\.0\.1|10\.0\.2\.2/, urlParts);
        }
      }
    } catch (err) {
      // Fallback
    }

    if (Platform.OS === 'android') {
      return endpoint.replace(/localhost|127\.0\.0\.1/, '10.0.2.2');
    }
  }

  return endpoint;
};
