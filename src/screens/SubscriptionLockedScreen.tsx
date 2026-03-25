import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useAuth } from '../context/AuthContext';

export default function SubscriptionLockedScreen() {
  const { signOut, userData } = useAuth();

  const expiryText = userData?.subscriptionExpiry
    ? userData.subscriptionExpiry.toLocaleString()
    : 'Not set';

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Subscription Required</Text>
      <Text style={styles.message}>
        Your subscription is not active. Please contact admin to activate your account.
      </Text>
      <Text style={styles.detail}>Subscription expiry: {expiryText}</Text>

      <TouchableOpacity style={styles.button} onPress={signOut}>
        <Text style={styles.buttonText}>Sign Out</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    backgroundColor: '#f5f5f5',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 12,
    color: '#2c3e50',
  },
  message: {
    fontSize: 16,
    lineHeight: 22,
    marginBottom: 10,
    color: '#34495e',
  },
  detail: {
    fontSize: 14,
    marginBottom: 18,
    color: '#7f8c8d',
  },
  button: {
    backgroundColor: '#e74c3c',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
});
