import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { sanitizeForFirestore } from './firestoreSanitize';

export type PrinterSettings = {
  printerName: string;
  autoPrint: boolean;
  printDelivery: boolean;
  printPayment: boolean;
  headerName: string;
  headerPhone: string;
};

const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  printerName: '',
  autoPrint: false,
  printDelivery: true,
  printPayment: true,
  headerName: '',
  headerPhone: '',
};

export class UserSettingsService {
  static async getUserDoc(userId: string): Promise<Record<string, any> | null> {
    const snap = await getDoc(doc(db, 'users', userId));
    return snap.exists() ? (snap.data() as any) : null;
  }

  static async updateUser(userId: string, patch: Record<string, any>): Promise<void> {
    const sanitized = sanitizeForFirestore(patch);
    await setDoc(doc(db, 'users', userId), sanitized, { merge: true });
  }

  static async getPrinterSettings(userId: string): Promise<PrinterSettings> {
    const data = await UserSettingsService.getUserDoc(userId);
    const settings = (data?.printerSettings ?? {}) as Partial<PrinterSettings>;
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...settings,
    };
  }

  static async updatePrinterSettings(
    userId: string,
    patch: Partial<PrinterSettings>
  ): Promise<void> {
    await UserSettingsService.updateUser(userId, {
      printerSettings: {
        ...patch,
      },
    });
  }
}
