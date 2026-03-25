import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  selectedPrinterAddress: '@printer:selectedAddress',
  selectedPrinterName: '@printer:selectedName',
  developerPreviewMode: '@printer:developerPreviewMode',
  autoPrint: '@printer:autoPrint',
  printDelivery: '@printer:printDelivery',
  printPayment: '@printer:printPayment',
  headerName: '@printer:headerName',
  headerPhone: '@printer:headerPhone',
} as const;

export type StoredPrinterSelection = {
  address: string;
  name?: string;
};

export type StoredPrinterPreferences = {
  autoPrint: boolean;
  printDelivery: boolean;
  printPayment: boolean;
};

export type StoredPrinterHeader = {
  headerName: string;
  headerPhone: string;
};

export class PrinterStorage {
  static async getSelectedPrinter(): Promise<StoredPrinterSelection | null> {
    const [address, name] = await Promise.all([
      AsyncStorage.getItem(KEYS.selectedPrinterAddress),
      AsyncStorage.getItem(KEYS.selectedPrinterName),
    ]);

    const trimmed = String(address || '').trim();
    if (!trimmed) return null;

    return { address: trimmed, name: String(name || '').trim() || undefined };
  }

  static async setSelectedPrinter(selection: StoredPrinterSelection | null): Promise<void> {
    if (!selection?.address?.trim()) {
      await Promise.all([
        AsyncStorage.removeItem(KEYS.selectedPrinterAddress),
        AsyncStorage.removeItem(KEYS.selectedPrinterName),
      ]);
      return;
    }

    await Promise.all([
      AsyncStorage.setItem(KEYS.selectedPrinterAddress, selection.address.trim()),
      AsyncStorage.setItem(KEYS.selectedPrinterName, String(selection.name || '').trim()),
    ]);
  }

  static async getDeveloperPreviewMode(): Promise<boolean> {
    const value = await AsyncStorage.getItem(KEYS.developerPreviewMode);
    return value === '1';
  }

  static async setDeveloperPreviewMode(enabled: boolean): Promise<void> {
    await AsyncStorage.setItem(KEYS.developerPreviewMode, enabled ? '1' : '0');
  }

  static async getPreferences(): Promise<StoredPrinterPreferences> {
    const [autoPrint, printDelivery, printPayment] = await Promise.all([
      AsyncStorage.getItem(KEYS.autoPrint),
      AsyncStorage.getItem(KEYS.printDelivery),
      AsyncStorage.getItem(KEYS.printPayment),
    ]);

    return {
      autoPrint: autoPrint === '1',
      printDelivery: printDelivery === null ? true : printDelivery === '1',
      printPayment: printPayment === null ? true : printPayment === '1',
    };
  }

  static async setPreferences(prefs: Partial<StoredPrinterPreferences>): Promise<void> {
    const current = await this.getPreferences();
    const next: StoredPrinterPreferences = {
      autoPrint: typeof prefs.autoPrint === 'boolean' ? prefs.autoPrint : current.autoPrint,
      printDelivery: typeof prefs.printDelivery === 'boolean' ? prefs.printDelivery : current.printDelivery,
      printPayment: typeof prefs.printPayment === 'boolean' ? prefs.printPayment : current.printPayment,
    };

    await Promise.all([
      AsyncStorage.setItem(KEYS.autoPrint, next.autoPrint ? '1' : '0'),
      AsyncStorage.setItem(KEYS.printDelivery, next.printDelivery ? '1' : '0'),
      AsyncStorage.setItem(KEYS.printPayment, next.printPayment ? '1' : '0'),
    ]);
  }

  static async getHeader(): Promise<StoredPrinterHeader> {
    const [headerName, headerPhone] = await Promise.all([
      AsyncStorage.getItem(KEYS.headerName),
      AsyncStorage.getItem(KEYS.headerPhone),
    ]);
    return {
      headerName: String(headerName || ''),
      headerPhone: String(headerPhone || ''),
    };
  }

  static async setHeader(header: Partial<StoredPrinterHeader>): Promise<void> {
    const current = await this.getHeader();
    const next: StoredPrinterHeader = {
      headerName: header.headerName !== undefined ? String(header.headerName || '') : current.headerName,
      headerPhone: header.headerPhone !== undefined ? String(header.headerPhone || '') : current.headerPhone,
    };

    await Promise.all([
      AsyncStorage.setItem(KEYS.headerName, next.headerName.trim()),
      AsyncStorage.setItem(KEYS.headerPhone, next.headerPhone.trim()),
    ]);
  }
}
