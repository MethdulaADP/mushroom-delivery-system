import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View, ActivityIndicator, StyleSheet, Text, TextInput, Alert, Linking, TouchableOpacity } from 'react-native';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import LoginScreen from './src/screens/LoginScreen';
import AppNavigator from './src/navigation/AppNavigator';
import SubscriptionLockedScreen from './src/screens/SubscriptionLockedScreen';
import PrinterPreviewModalHost from './src/components/PrinterPreviewModalHost';
import { OfflineBanner } from './src/components/OfflineBanner';
import { checkAppVersion, getCurrentAppVersion, type VersionConfig } from './src/services/VersionCheckService';

// Global fixed light theme overrides:
// Ensure system Dark Mode cannot make default text white on light backgrounds.
const DEFAULT_TEXT_COLOR = '#2c3e50';
const DEFAULT_PLACEHOLDER_COLOR = '#7f8c8d';
const DEFAULT_SELECTION_COLOR = '#27ae60';

const existingTextDefaults = ((Text as any).defaultProps || {}) as any;
(Text as any).defaultProps = {
  ...existingTextDefaults,
  style: [existingTextDefaults.style, { color: DEFAULT_TEXT_COLOR }],
};

const existingInputDefaults = ((TextInput as any).defaultProps || {}) as any;
(TextInput as any).defaultProps = {
  ...existingInputDefaults,
  placeholderTextColor: existingInputDefaults.placeholderTextColor ?? DEFAULT_PLACEHOLDER_COLOR,
  selectionColor: (existingInputDefaults as any).selectionColor ?? DEFAULT_SELECTION_COLOR,
  style: [existingInputDefaults.style, { color: DEFAULT_TEXT_COLOR }],
};

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  state = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: unknown) {
    console.error('ErrorBoundary caught:', error);
    console.error('Component stack:', info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#e74c3c" />
          <Text style={{ color: '#e74c3c', marginTop: 20, textAlign: 'center', paddingHorizontal: 20 }}>
            {this.state.errorMessage || 'An error occurred'}
          </Text>
        </View>
      );
    }

    return this.props.children;
  }
}

// Print native HostFunction errors with more context into Metro logs.
const errorUtils = (globalThis as any)?.ErrorUtils;
if (errorUtils?.getGlobalHandler && errorUtils?.setGlobalHandler) {
  const defaultHandler = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error: unknown, isFatal: boolean) => {
    console.error('GlobalErrorHandler:', { error, isFatal });
    defaultHandler(error, isFatal);
  });
}

function AppContent() {
  const { user, loading, subscriptionActive } = useAuth();

  // ─── Version check ──────────────────────────────────────────────────────────
  // Runs once on mount. Network failures are silently swallowed (never blocks app).
  const [forceUpdateConfig, setForceUpdateConfig] = useState<VersionConfig | null>(null);

  useEffect(() => {
    checkAppVersion().then(result => {
      if (result.status === 'force_update') {
        // Hard block — render a full-screen update wall
        setForceUpdateConfig(result.config);
      } else if (result.status === 'soft_update') {
        // Soft nudge — dismissable alert, user can continue using the app
        const { config } = result;
        Alert.alert(
          'Update Available',
          `Version ${config.latestVersion} is available.\n\n${config.updateMessage}`,
          [
            { text: 'Later', style: 'cancel' },
            config.updateUrl
              ? { text: 'Update Now', onPress: () => Linking.openURL(config.updateUrl) }
              : { text: 'OK', style: 'cancel' },
          ]
        );
      }
    });
  }, []);

  // Force-update wall: user cannot interact with anything below until they update
  if (forceUpdateConfig) {
    return (
      <View style={styles.updateContainer}>
        <Text style={styles.updateIcon}>🔄</Text>
        <Text style={styles.updateTitle}>Update Required</Text>
        <Text style={styles.updateMessage}>{forceUpdateConfig.updateMessage}</Text>
        <Text style={styles.updateVersion}>
          Your version: {getCurrentAppVersion()} → Required: {forceUpdateConfig.minVersion}
        </Text>
        {forceUpdateConfig.updateUrl ? (
          <TouchableOpacity
            style={styles.updateButton}
            onPress={() => Linking.openURL(forceUpdateConfig!.updateUrl)}
          >
            <Text style={styles.updateButtonText}>Download Update</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  if (user && !subscriptionActive) {
    return <SubscriptionLockedScreen />;
  }

  return user ? (
    <ErrorBoundary>
      <View style={styles.appContainer}>
        <OfflineBanner />
        <View style={styles.mainContent}>
          <AppNavigator />
        </View>
      </View>
      <PrinterPreviewModalHost />
    </ErrorBoundary>
  ) : (
    <LoginScreen />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <AppContent />
        <StatusBar style="dark" />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
  },
  appContainer: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
  },
  updateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
    paddingHorizontal: 32,
  },
  updateIcon: {
    fontSize: 56,
    marginBottom: 16,
  },
  updateTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#c0392b',
    marginBottom: 12,
    textAlign: 'center',
  },
  updateMessage: {
    fontSize: 15,
    color: '#2c3e50',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 12,
  },
  updateVersion: {
    fontSize: 12,
    color: '#7f8c8d',
    textAlign: 'center',
    marginBottom: 28,
  },
  updateButton: {
    backgroundColor: '#27ae60',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 32,
  },
  updateButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
});
