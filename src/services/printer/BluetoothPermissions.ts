import { Alert, PermissionsAndroid, Platform } from 'react-native';

export class BluetoothPermissions {
  /**
   * Android 12+ requires BLUETOOTH_SCAN / BLUETOOTH_CONNECT at runtime.
   * Older Android versions generally require location permission for discovery.
   */
  static async ensureAndroidBluetoothPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;

    try {
      const sdkInt = Number(Platform.Version) || 0;

      // Android 12 (API 31) and above
      if (sdkInt >= 31) {
        const scan = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          {
            title: 'Bluetooth Scan Permission',
            message:
              'This app needs Bluetooth permission to scan and connect to your thermal printer.',
            buttonPositive: 'Allow',
            buttonNegative: 'Cancel',
          }
        );

        const connect = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          {
            title: 'Bluetooth Connect Permission',
            message:
              'This app needs Bluetooth permission to connect to your thermal printer and print receipts.',
            buttonPositive: 'Allow',
            buttonNegative: 'Cancel',
          }
        );

        const ok =
          scan === PermissionsAndroid.RESULTS.GRANTED &&
          connect === PermissionsAndroid.RESULTS.GRANTED;

        if (!ok) {
          Alert.alert(
            'Permission Needed',
            'Bluetooth permissions were denied. Please allow Bluetooth permissions in Settings to scan/connect your printer.'
          );
        }
        return ok;
      }

      // Android 11 and below (discovery often requires location)
      const fineLocation = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Permission',
          message:
            'Android requires Location permission to scan for nearby Bluetooth devices. This app uses it only to find your printer.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        }
      );

      const ok = fineLocation === PermissionsAndroid.RESULTS.GRANTED;
      if (!ok) {
        Alert.alert(
          'Permission Needed',
          'Location permission was denied. Please allow it in Settings to scan for your Bluetooth printer.'
        );
      }
      return ok;
    } catch (error) {
      console.warn('Bluetooth permission request failed', error);
      Alert.alert('Error', 'Unable to request Bluetooth permissions.');
      return false;
    }
  }
}
