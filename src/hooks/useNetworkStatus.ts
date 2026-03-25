import { useEffect, useState } from 'react';

/**
 * Hook to monitor network connectivity status using a simple fetch check.
 * This approach doesn't require any native modules.
 * 
 * @example
 * const { isOnline, isOffline } = useNetworkStatus();
 * 
 * {isOffline && (
 *   <View style={styles.offlineBanner}>
 *     <Text>You're offline. Changes will sync when connected.</Text>
 *   </View>
 * )}
 */
export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    let mounted = true;

    const checkNetwork = async () => {
      try {
        // Try to fetch a small resource to check connectivity
        // Using Google's generate_204 endpoint which returns empty 204 response
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        
        const response = await fetch('https://www.google.com/generate_204', {
          method: 'HEAD',
          mode: 'no-cors',
          signal: controller.signal,
        });
        
        clearTimeout(timeoutId);
        
        if (mounted) {
          setIsOnline(true);
        }
      } catch {
        // Network error - we're offline
        if (mounted) {
          setIsOnline(false);
        }
      }
    };

    // Check immediately
    checkNetwork();

    // Poll every 10 seconds
    const interval = setInterval(checkNetwork, 10000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  return {
    isOnline,
    isOffline: !isOnline,
  };
}
