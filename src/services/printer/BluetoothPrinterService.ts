import RNBluetoothClassic from 'react-native-bluetooth-classic';
import { Buffer } from 'buffer';

export type BluetoothDeviceInfo = {
  name: string;
  address: string;
  bonded?: boolean;
};

export class BluetoothPrinterService {
  private static assertNativeAvailable(): void {
    // In Expo Go (or if the native module isn't linked), this can be undefined and calls will crash.
    const anyMod: any = RNBluetoothClassic as any;
    if (!anyMod || typeof anyMod.isBluetoothAvailable !== 'function') {
      throw new Error(
        'Bluetooth printing requires APK build. ' +
          'This feature is not available in Expo Go. Please use a Development Build or APK (EAS build).'
      );
    }
  }

  private static async withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    if (!ms || ms <= 0) return promise;
    let timeoutId: any;
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  private static async delay(ms: number): Promise<void> {
    if (!ms || ms <= 0) return;
    await new Promise(resolve => setTimeout(resolve, ms));
  }

  static async ensureBluetoothEnabled(): Promise<boolean> {
    this.assertNativeAvailable();
    const available = await RNBluetoothClassic.isBluetoothAvailable();
    if (!available) return false;

    const enabled = await RNBluetoothClassic.isBluetoothEnabled();
    if (enabled) return true;

    // Prompts user to enable Bluetooth (Android).
    try {
      const ok = await RNBluetoothClassic.requestBluetoothEnabled();
      return !!ok;
    } catch {
      return false;
    }
  }

  static async getBondedDevices(): Promise<BluetoothDeviceInfo[]> {
    this.assertNativeAvailable();
    const devices = await RNBluetoothClassic.getBondedDevices();
    return (devices || [])
      .map(d => ({
        name: String((d as any).name || (d as any).deviceName || 'Unknown'),
        address: String((d as any).address || (d as any).id || ''),
        bonded: true,
      }))
      .filter(d => !!d.address);
  }

  /**
   * Android discovery. Returns devices found during scan.
   * Note: many printers require pairing in Android settings first.
   */
  static async startDiscovery(): Promise<BluetoothDeviceInfo[]> {
    this.assertNativeAvailable();
    const devices = await RNBluetoothClassic.startDiscovery();
    return (devices || [])
      .map(d => ({
        name: String((d as any).name || (d as any).deviceName || 'Unknown'),
        address: String((d as any).address || (d as any).id || ''),
        bonded: Boolean((d as any).bonded),
      }))
      .filter(d => !!d.address);
  }

  static async stopDiscovery(): Promise<void> {
    this.assertNativeAvailable();
    try {
      await RNBluetoothClassic.cancelDiscovery();
    } catch {
      // ignore
    }
  }

  static async isConnected(address: string): Promise<boolean> {
    this.assertNativeAvailable();
    if (!address) return false;
    try {
      return await RNBluetoothClassic.isDeviceConnected(address);
    } catch {
      return false;
    }
  }

  static async connect(address: string): Promise<void> {
    this.assertNativeAvailable();
    if (!address) throw new Error('Printer address missing');
    // Discovery can interfere with SPP connections on some devices.
    await this.stopDiscovery();

    const already = await this.isConnected(address);
    if (already) return;

    await this.withTimeout(RNBluetoothClassic.connectToDevice(address), 15000, 'Bluetooth connect');
    // Some printers need a short settle time after connect.
    await this.delay(150);
  }

  static async disconnect(address: string): Promise<void> {
    this.assertNativeAvailable();
    try {
      await RNBluetoothClassic.disconnectFromDevice(address);
    } catch {
      // ignore
    }
  }

  /**
   * Sends raw bytes to printer via Bluetooth SPP.
   * Retries once if not connected / transient disconnect.
   */
  static async write(address: string, data: Buffer, options?: { retryOnce?: boolean }): Promise<void> {
    this.assertNativeAvailable();
    if (!address) throw new Error('Printer address missing');
    if (!data || (data as any).length === 0) throw new Error('Nothing to print');

    const retryOnce = options?.retryOnce !== false;

    const attempt = async () => {
      // Discovery can interfere with SPP connections on some devices.
      await this.stopDiscovery();

      const connected = await this.isConnected(address);
      if (!connected) {
        await this.connect(address);
      }

      // Some versions of react-native-bluetooth-classic accept Buffer/bytes;
      // others accept string. Try bytes first, then fall back to a binary string.
      try {
        const ok = await this.withTimeout(RNBluetoothClassic.writeToDevice(address, data as any), 15000, 'Bluetooth write');
        if (!ok) throw new Error('Bluetooth write failed');
      } catch (e: any) {
        const msg = String(e?.message || e || 'Bluetooth write failed');
        // Heuristic: if the native layer rejects Buffer/ArrayBuffer, retry as latin1 string.
        if (/type|buffer|arraybuffer|bytes|string/i.test(msg)) {
          const binary = Buffer.isBuffer(data) ? data.toString('latin1') : String(data as any);
          const ok2 = await this.withTimeout(
            RNBluetoothClassic.writeToDevice(address, binary as any),
            15000,
            'Bluetooth write'
          );
          if (!ok2) throw new Error('Bluetooth write failed');
          return;
        }
        throw e;
      }
    };

    try {
      await attempt();
    } catch (error) {
      if (!retryOnce) throw error;
      await this.disconnect(address);
      await attempt();
    }
  }
}
