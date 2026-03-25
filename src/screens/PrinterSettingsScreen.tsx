import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  TextInput,
  Platform,
  ActivityIndicator,
  FlatList,
} from 'react-native';
import PrintService from '../services/PrintService';
import { BluetoothPrinterService, BluetoothDeviceInfo } from '../services/printer/BluetoothPrinterService';
import { BluetoothPermissions } from '../services/printer/BluetoothPermissions';
import { PrinterStorage } from '../services/printer/PrinterStorage';
import KeyboardSpacer from '../components/KeyboardSpacer';

const PrinterSettingsScreen = () => {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>('');

  const [selectedPrinter, setSelectedPrinter] = useState<{ name?: string; address?: string } | null>(null);
  const [connected, setConnected] = useState(false);

  const [pairedDevices, setPairedDevices] = useState<BluetoothDeviceInfo[]>([]);
  const [scanning, setScanning] = useState(false);

  const [autoPrint, setAutoPrint] = useState(false);
  const [printDelivery, setPrintDelivery] = useState(true);
  const [printPayment, setPrintPayment] = useState(true);
  const [headerName, setHeaderName] = useState('');
  const [headerPhone, setHeaderPhone] = useState('');

  const selectedLabel = useMemo(() => {
    if (!selectedPrinter?.address) return 'No printer selected';
    return `${selectedPrinter?.name || 'Unknown'} (${selectedPrinter.address})`;
  }, [selectedPrinter?.address, selectedPrinter?.name]);

  const refreshConnectionStatus = useCallback(async () => {
    if (!selectedPrinter?.address) {
      setConnected(false);
      return;
    }
    try {
      const isConnected = await BluetoothPrinterService.isConnected(selectedPrinter.address);
      setConnected(isConnected);
    } catch {
      setConnected(false);
    }
  }, [selectedPrinter?.address]);

  useEffect(() => {
    refreshConnectionStatus();
  }, [refreshConnectionStatus]);

  useEffect(() => {
    const loadSettings = async () => {
      setLoading(true);
      try {
        const [printer, prefs, header] = await Promise.all([
          PrinterStorage.getSelectedPrinter(),
          PrinterStorage.getPreferences(),
          PrinterStorage.getHeader(),
        ]);

        setSelectedPrinter(printer);
        setAutoPrint(prefs.autoPrint);
        setPrintDelivery(prefs.printDelivery);
        setPrintPayment(prefs.printPayment);
        setHeaderName(header.headerName);
        setHeaderPhone(header.headerPhone);
        
        setStatus('Settings loaded');
      } catch (e: any) {
        setStatus(`Error loading settings: ${e.message}`);
      } finally {
        setLoading(false);
      }
    };
    loadSettings();
  }, []);

  const handleRequestPermissions = useCallback(async () => {
    setBusy(true);
    setStatus('Requesting permissions...');
    try {
      const ok = await BluetoothPermissions.ensureAndroidBluetoothPermissions();
      setStatus(ok ? 'Permissions granted' : 'Permission denied');
    } catch (error: any) {
      setStatus(`Permission error: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, []);

  const handleScanDevices = useCallback(async () => {
    if (scanning) return;
    
    setScanning(true);
    setBusy(true);
    setStatus('Scanning for paired devices...');
    
    try {
      // Check for Expo Go
      try {
        await BluetoothPrinterService.ensureBluetoothEnabled();
      } catch (error: any) {
        if (error.message.includes('APK build')) {
          setStatus('Bluetooth printing requires APK build');
          return;
        }
        throw error;
      }

      const devices = await BluetoothPrinterService.getBondedDevices();
      setPairedDevices(devices);
      setStatus(devices.length > 0 ? `Found ${devices.length} paired device(s)` : 'No paired devices found');
    } catch (error: any) {
      setStatus(`Scan failed: ${error.message}`);
      setPairedDevices([]);
    } finally {
      setScanning(false);
      setBusy(false);
    }
  }, [scanning]);

  const handleSelectPrinter = useCallback(async (device: BluetoothDeviceInfo) => {
    setBusy(true);
    setStatus('Selecting printer...');
    
    try {
      await PrinterStorage.setSelectedPrinter({
        address: device.address,
        name: device.name,
      });
      
      setSelectedPrinter(device);
      setStatus(`Printer selected: ${device.name}`);
      
      // Check connection status
      await refreshConnectionStatus();
    } catch (error: any) {
      setStatus(`Failed to select printer: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, [refreshConnectionStatus]);

  const handleConnectPrinter = useCallback(async () => {
    if (!selectedPrinter?.address) {
      Alert.alert('Error', 'No printer selected');
      return;
    }

    setBusy(true);
    setStatus('Connecting to printer...');
    
    try {
      await BluetoothPrinterService.connect(selectedPrinter.address);
      setConnected(true);
      setStatus('Connected to printer');
    } catch (error: any) {
      setStatus(`Connection failed: ${error.message}`);
      setConnected(false);
    } finally {
      setBusy(false);
    }
  }, [selectedPrinter]);

  const handleDisconnectPrinter = useCallback(() => {
    if (!selectedPrinter?.address) return;

    Alert.alert(
      'Disconnect Printer',
      'Are you sure you want to disconnect?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await BluetoothPrinterService.disconnect(selectedPrinter.address!);
              setConnected(false);
              setStatus('Printer disconnected');
            } catch (error: any) {
              setStatus(`Disconnect error: ${error.message}`);
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  }, [selectedPrinter]);

  const handleSaveSettings = useCallback(async () => {
    setBusy(true);
    setStatus('Saving settings...');
    
    try {
      await Promise.all([
        PrinterStorage.setPreferences({ autoPrint, printDelivery, printPayment }),
        PrinterStorage.setHeader({ headerName: headerName.trim(), headerPhone: headerPhone.trim() }),
      ]);
      setStatus('Settings saved');
    } catch (error: any) {
      setStatus(`Save failed: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, [autoPrint, printDelivery, printPayment, headerName, headerPhone]);

  const handleTestPrint = useCallback(async () => {
    if (!selectedPrinter?.address) {
      Alert.alert('Error', 'No printer selected');
      return;
    }

    setBusy(true);
    setStatus('Test printing...');
    
    try {
      await handleSaveSettings();
      await PrintService.testPrint();
      setStatus('Test print sent successfully');
    } catch (error: any) {
      setStatus(`Test print failed: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }, [selectedPrinter, handleSaveSettings]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#27ae60" />
        <Text style={styles.loadingText}>Loading printer settings...</Text>
      </View>
    );
  }

  const renderDeviceItem = ({ item }: { item: BluetoothDeviceInfo }) => {
    const isSelected = item.address === selectedPrinter?.address;
    
    return (
      <TouchableOpacity
        style={[styles.deviceItem, isSelected && styles.deviceItemSelected]}
        onPress={() => handleSelectPrinter(item)}
      >
        <View style={styles.deviceInfo}>
          <Text style={styles.deviceName}>{item.name}</Text>
          <Text style={styles.deviceAddress}>{item.address}</Text>
        </View>
        {isSelected && <Text style={styles.deviceSelectedIcon}>✓</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>🖨️ Printer Settings</Text>
        <Text style={styles.headerSubtitle}>Configure Bluetooth thermal printer</Text>
      </View>

      {/* Status Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Status</Text>
        <View style={styles.statusContainer}>
          <Text style={[styles.statusText, busy && styles.statusBusy]}>
            {busy ? '⏳ Processing...' : status || 'Ready'}
          </Text>
        </View>
      </View>

      {/* Connection Status */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Connection Status</Text>
        <View style={[styles.statusCard, connected ? styles.connected : styles.disconnected]}>
          <Text style={styles.statusIcon}>{connected ? '✅' : '❌'}</Text>
          <View style={styles.statusTextContainer}>
            <Text style={styles.statusText}>
              {connected ? 'Printer Connected' : 'Not Connected'}
            </Text>
            <Text style={styles.statusSubtext}>{selectedLabel}</Text>
          </View>
        </View>
      </View>

      {/* Bluetooth Permissions */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Bluetooth Setup</Text>
        
        <TouchableOpacity
          style={[styles.button, styles.permissionButton]}
          onPress={handleRequestPermissions}
          disabled={busy}
        >
          <Text style={styles.buttonText}>📱 Request Permissions</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.scanButton]}
          onPress={handleScanDevices}
          disabled={busy || scanning}
        >
          <Text style={styles.buttonText}>
            {scanning ? '🔍 Scanning...' : '🔍 Find Paired Devices'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Device List */}
      {pairedDevices.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Paired Printers</Text>
          <FlatList
            data={pairedDevices}
            keyExtractor={(item) => item.address}
            renderItem={renderDeviceItem}
            scrollEnabled={false}
            style={styles.deviceList}
          />
        </View>
      )}

      {/* Connection Control */}
      {selectedPrinter && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Connection Control</Text>
          
          {!connected ? (
            <TouchableOpacity
              style={[styles.button, styles.connectButton]}
              onPress={handleConnectPrinter}
              disabled={busy}
            >
              <Text style={styles.buttonText}>🔗 Connect to Printer</Text>
            </TouchableOpacity>
          ) : (
            <View>
              <TouchableOpacity
                style={[styles.button, styles.disconnectButton]}
                onPress={handleDisconnectPrinter}
                disabled={busy}
              >
                <Text style={styles.buttonText}>🔌 Disconnect</Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.button, styles.testButton]}
                onPress={handleTestPrint}
                disabled={busy}
              >
                <Text style={styles.buttonText}>🧪 Test Print</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {/* Header Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Receipt Header</Text>

        <Text style={styles.inputLabel}>Business Name</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. My Mushroom Shop"
          value={headerName}
          onChangeText={setHeaderName}
          editable={!busy}
        />

        <Text style={styles.inputLabel}>Phone Number</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 07XXXXXXXX"
          value={headerPhone}
          onChangeText={setHeaderPhone}
          keyboardType="phone-pad"
          editable={!busy}
        />
      </View>

      {/* Print Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Print Settings</Text>
        
        <View style={styles.settingRow}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingText}>Auto Print</Text>
            <Text style={styles.settingSubtext}>
              Automatically print after creating delivery or payment
            </Text>
          </View>
          <Switch
            value={autoPrint}
            onValueChange={setAutoPrint}
            trackColor={{ false: '#ccc', true: '#27ae60' }}
            disabled={busy}
          />
        </View>

        <View style={styles.settingRow}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingText}>Print Delivery Bills</Text>
            <Text style={styles.settingSubtext}>
              Print bill after creating delivery
            </Text>
          </View>
          <Switch
            value={printDelivery}
            onValueChange={setPrintDelivery}
            trackColor={{ false: '#ccc', true: '#3498db' }}
            disabled={busy}
          />
        </View>

        <View style={styles.settingRow}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingText}>Print Payment Receipts</Text>
            <Text style={styles.settingSubtext}>
              Print receipt after recording payment
            </Text>
          </View>
          <Switch
            value={printPayment}
            onValueChange={setPrintPayment}
            trackColor={{ false: '#ccc', true: '#27ae60' }}
            disabled={busy}
          />
        </View>

        <TouchableOpacity
          style={[styles.button, styles.saveButton]}
          onPress={handleSaveSettings}
          disabled={busy}
        >
          <Text style={styles.buttonText}>💾 Save Settings</Text>
        </TouchableOpacity>
      </View>

      {/* Information */}
      <View style={styles.infoSection}>
        <Text style={styles.infoTitle}>ℹ️ Setup Instructions</Text>
        <Text style={styles.infoText}>
          1. Ensure printer is on and Bluetooth enabled{'\n'}
          2. Pair printer in device Bluetooth settings{'\n'}
          3. Request permissions and scan for devices{'\n'}
          4. Select your printer from the list{'\n'}
          5. Connect and test printing{'\n'}
          6. Configure header and print settings
        </Text>
      </View>

      <View style={styles.infoSection}>
        <Text style={styles.infoTitle}>📋 Supported Printers</Text>
        <Text style={styles.infoText}>
          • ESC/POS compatible thermal printers{'\n'}
          • Bluetooth Classic (SPP) protocol{'\n'}
          • 58mm paper width (32 columns){'\n'}
          • YHD-5808L and similar models{'\n'}
          • Requires APK build (not Expo Go)
        </Text>
      </View>

      <View style={[styles.infoSection, styles.warningSection]}>
        <Text style={styles.warningTitle}>⚠️ APK Build Required</Text>
        <Text style={styles.warningText}>
          Bluetooth printing only works in APK builds, not in Expo Go. The app will gracefully 
          handle this limitation and display appropriate messages when running in development.
        </Text>
      </View>

      <KeyboardSpacer />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#7f8c8d',
  },
  header: {
    backgroundColor: '#34495e',
    padding: 20,
    paddingTop: 50,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
    marginTop: 5,
  },
  section: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 15,
  },
  statusContainer: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#3498db',
  },
  statusText: {
    fontSize: 16,
    color: '#2c3e50',
  },
  statusBusy: {
    color: '#f39c12',
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    borderRadius: 12,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  connected: {
    borderLeftWidth: 4,
    borderLeftColor: '#27ae60',
  },
  disconnected: {
    borderLeftWidth: 4,
    borderLeftColor: '#e74c3c',
  },
  statusIcon: {
    fontSize: 32,
    marginRight: 15,
  },
  statusTextContainer: {
    flex: 1,
  },
  statusSubtext: {
    fontSize: 14,
    color: '#7f8c8d',
    marginTop: 4,
  },
  input: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    marginBottom: 15,
    fontSize: 16,
  },
  inputLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 6,
    fontWeight: '600',
  },
  button: {
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  permissionButton: {
    backgroundColor: '#3498db',
  },
  scanButton: {
    backgroundColor: '#9b59b6',
  },
  connectButton: {
    backgroundColor: '#27ae60',
  },
  disconnectButton: {
    backgroundColor: '#e74c3c',
  },
  testButton: {
    backgroundColor: '#3498db',
  },
  saveButton: {
    backgroundColor: '#27ae60',
    marginTop: 10,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  deviceList: {
    maxHeight: 300,
  },
  deviceItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  deviceItemSelected: {
    borderColor: '#27ae60',
    backgroundColor: '#e8f5e9',
  },
  deviceInfo: {
    flex: 1,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
  },
  deviceAddress: {
    fontSize: 12,
    color: '#7f8c8d',
    marginTop: 2,
  },
  deviceSelectedIcon: {
    fontSize: 20,
    color: '#27ae60',
    fontWeight: 'bold',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  settingInfo: {
    flex: 1,
    marginRight: 15,
  },
  settingText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 4,
  },
  settingSubtext: {
    fontSize: 12,
    color: '#7f8c8d',
  },
  infoSection: {
    backgroundColor: '#e8f5e9',
    padding: 20,
    margin: 20,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#27ae60',
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
    marginBottom: 10,
  },
  infoText: {
    fontSize: 14,
    color: '#2c3e50',
    lineHeight: 22,
  },
  warningSection: {
    backgroundColor: '#fff3cd',
    borderLeftColor: '#f39c12',
  },
  warningTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f39c12',
    marginBottom: 10,
  },
  warningText: {
    fontSize: 14,
    color: '#856404',
    lineHeight: 22,
  },
});

export default PrinterSettingsScreen;
