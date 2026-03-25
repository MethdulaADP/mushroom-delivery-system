import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { printerPreviewBus, type PrinterPreviewPayload } from '../services/printer/PrinterPreviewBus';

export default function PrinterPreviewModalHost() {
  const [visible, setVisible] = useState(false);
  const [payload, setPayload] = useState<PrinterPreviewPayload | null>(null);

  useEffect(() => {
    const unsub = printerPreviewBus.subscribe(next => {
      setPayload(next);
      setVisible(true);
    });
    return unsub;
  }, []);

  const title = payload?.title || 'Print Preview';
  const text = payload?.text || '';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => setVisible(false)}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{title}</Text>
          <TouchableOpacity style={styles.closeButton} onPress={() => setVisible(false)}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.mono}>{text}</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    paddingTop: 50,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#34495e',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
    marginRight: 12,
  },
  closeButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 8,
  },
  closeText: {
    color: '#fff',
    fontWeight: '700',
  },
  body: {
    padding: 16,
  },
  mono: {
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 18,
    color: '#2c3e50',
  },
});
