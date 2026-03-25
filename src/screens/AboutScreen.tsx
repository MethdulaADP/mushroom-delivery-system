import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';

export default function AboutScreen() {
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>About</Text>
        <Text style={styles.headerSubtitle}>Mushroom Delivery System</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>What this app does</Text>
        <Text style={styles.text}>
          Manage shops, deliveries, payments, farmers/suppliers, and reports.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Printing</Text>
        <Text style={styles.text}>
          This app can generate printable bills/receipts. On Android, printing depends on your device\'s
          print/share options and any installed printer/ESC-POS apps.
        </Text>
        <Text style={styles.text}>
          For 58mm Bluetooth thermal printers (example: YHD-5808L), you may need a dedicated printing
          app/service to send the generated receipt to the printer.
        </Text>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Version 1.0.0</Text>
        <Text style={styles.footerText}>© 2025 Mushroom Delivery App</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  content: {
    paddingBottom: 40,
  },
  header: {
    backgroundColor: '#27ae60',
    padding: 20,
    paddingTop: 50,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerSubtitle: {
    marginTop: 6,
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
  },
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 20,
    marginTop: 20,
    padding: 16,
    borderRadius: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 8,
  },
  text: {
    fontSize: 14,
    color: '#2c3e50',
    marginBottom: 10,
    lineHeight: 20,
  },
  footer: {
    alignItems: 'center',
    padding: 30,
  },
  footerText: {
    fontSize: 12,
    color: '#95a5a6',
    marginBottom: 5,
  },
});
