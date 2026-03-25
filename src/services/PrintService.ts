import { Delivery, Payment, Shop, Product, Farmer, FarmerPurchase, FarmerPayment } from '../types';
import { formatUnit, normalizeUnit } from '../utils/quantity';
import { buildReceiptFooterText } from './printer/ReceiptFooter';
import { EscPosBuilder } from './printer/EscPosBuilder';
import { BluetoothPermissions } from './printer/BluetoothPermissions';
import { BluetoothPrinterService } from './printer/BluetoothPrinterService';
import { PrinterStorage } from './printer/PrinterStorage';
import { printerPreviewBus } from './printer/PrinterPreviewBus';
import { printQueue } from './printer/PrintQueue';

/**
 * PrintService - REAL Bluetooth Classic (SPP) ESC/POS printing.
 *
 * Requirements:
 * - No PDF/system print dialog for receipts.
 * - Use raw ESC/POS bytes over Bluetooth SPP.
 * - 32 columns (58mm) formatting.
 * - Developer Preview Mode shows the exact ESC/POS text that would be sent.
 */

class PrintService {
  private getEscPosFooterText(): string {
    return buildReceiptFooterText({ variant: 'escpos', cols: EscPosBuilder.COLS_58MM });
  }

  private async getHeaderFromLocal(): Promise<{ headerName?: string; headerPhone?: string } | null> {
    const header = await PrinterStorage.getHeader();
    const headerName = String(header.headerName || '').trim();
    const headerPhone = String(header.headerPhone || '').trim();
    if (!headerName && !headerPhone) return null;
    return { headerName: headerName || undefined, headerPhone: headerPhone || undefined };
  }

  private async sendReceiptText(
    title: string,
    receiptText: string,
    options?: { includeFooter?: boolean }
  ): Promise<void> {
    // Resolve all async config BEFORE enqueuing so the job itself is fast
    // and carries no async-storage reads that could interleave with other jobs.
    const selection = await PrinterStorage.getSelectedPrinter();
    if (!selection?.address) throw new Error('Printer not selected');

    const developerPreview = await PrinterStorage.getDeveloperPreviewMode();
    const normalized = String(receiptText ?? '').replace(/\s+$/g, '');
    const includeFooter = options?.includeFooter !== false;
    const fullText = includeFooter
      ? `${normalized}\n${this.getEscPosFooterText()}\n`
      : `${normalized}\n`;

    if (developerPreview) {
      // Preview mode: also serialize through the queue so multiple previews
      // open sequentially rather than overwriting each other instantly.
      return printQueue.enqueue(async () => {
        const safe = EscPosBuilder.sanitizeAscii(fullText);
        printerPreviewBus.show({ title, text: safe });
      }, `Preview: ${title}`);
    }

    // ── Real Bluetooth print ──────────────────────────────────────────────────
    // All permission checks happen OUTSIDE the queue so we fail fast and never
    // hold an occupied queue slot during a user-facing permission dialog.
    const okPerm = await BluetoothPermissions.ensureAndroidBluetoothPermissions();
    if (!okPerm) throw new Error('Bluetooth permission denied');

    const btEnabled = await BluetoothPrinterService.ensureBluetoothEnabled();
    if (!btEnabled) throw new Error('Bluetooth is off');

    // Enqueue: serialized execution + POST_JOB_DELAY_MS pause after each job.
    return printQueue.enqueue(async () => {
      const bytes = new EscPosBuilder()
        .init()
        .lineSpacing(20)   // Compact line spacing
        .align('left')
        .bold(false)
        .text(fullText)
        // 4 blank lines before cut = ensures the last text line is fully
        // advanced past the cutter blade on most 58mm printers.
        .newline(4)
        .cut()
        .build();

      await BluetoothPrinterService.write(selection!.address, bytes, { retryOnce: true });
    }, title);
  }

  /**
   * Format delivery bill for printing
   */
  private formatDeliveryBill(
    delivery: Delivery,
    shop: Shop,
    products: Map<string, Product>
  ): string {
    const date = delivery.deliveryDate?.toDate() || new Date();
    const formattedDate = date.toLocaleDateString();
    const formattedTime = date.toLocaleTimeString();

    let bill = '================================\n';
    bill += '   MUSHROOM DELIVERY BILL\n';
    bill += '================================\n';
    bill += `Date: ${formattedDate}\n`;
    bill += `Time: ${formattedTime}\n`;
    bill += `Invoice: ${delivery.invoiceNumber || '-'}\n`;
    bill += '--------------------------------\n';
    bill += `Shop: ${shop.name}\n`;
    bill += `Phone: ${shop.phone}\n`;
    bill += '--------------------------------\n';
    bill += 'ITEMS:\n';
    delivery.items.forEach((item, index) => {
      const product = products.get(item.productId);
      const productName = product?.name || 'Unknown Product';
      const delivered = Number((item as any).deliveredQty ?? item.quantity) || 0;
      const returned = Number((item as any).returnedQty || 0) || 0;
      const unitPrice = Number((item as any).sellingPrice ?? item.pricePerUnit) || 0;
      const payableField = Number((item as any).payableQty);
      const payableQty = Number.isFinite(payableField)
        ? payableField
        : Math.max(0, delivered - returned);
      const lineTotal =
        Number((item as any).lineTotal) || Number(payableQty * unitPrice) || 0;
      bill += `${index + 1}. ${productName}\n`;
      bill += `   ${delivered} ${item.unit} x Rs ${unitPrice.toFixed(2)}\n`;
      if (returned > 0) {
        bill += `   Ret: ${returned}, Pay: ${payableQty} ${item.unit}\n`;
      }
      bill += `   = Rs ${lineTotal.toFixed(2)}\n`;
    });
    
    bill += '--------------------------------\n';
    bill += `TOTAL: Rs ${delivery.totalAmount.toFixed(2)}\n`;
    if (delivery.paidAmount && delivery.paidAmount > 0) {
      bill += `PAID: Rs ${delivery.paidAmount.toFixed(2)}\n`;
      bill += `DUE: Rs ${(delivery.outstandingAmount || 0).toFixed(2)}\n`;
    } else {
      bill += 'STATUS: PENDING\n';
    }
    bill += '================================\n';
    bill += '     Thank you!\n';
    bill += '================================\n';
    return bill;
  }

  /**
   * Format payment receipt for printing
   */
  private formatPaymentReceipt(
    payment: Payment,
    shop: Shop,
    deliveries?: Delivery[]
  ): string {
    const date = payment.paymentDate?.toDate() || new Date();
    const formattedDate = date.toLocaleDateString();
    const formattedTime = date.toLocaleTimeString();

    let receipt = '================================\n';
    receipt += '      PAYMENT RECEIPT\n';
    receipt += '================================\n';
    receipt += `Date: ${formattedDate}\n`;
    receipt += `Time: ${formattedTime}\n`;
    const invoiceNumber =
      (payment as any)?.invoiceNumber ? String((payment as any).invoiceNumber) : deliveries?.[0]?.invoiceNumber;
    receipt += `Invoice: ${invoiceNumber || '-'}\n`;
    receipt += '--------------------------------\n';
    receipt += `Shop: ${shop.name}\n`;
    receipt += `Phone: ${shop.phone}\n`;
    receipt += '--------------------------------\n';
    receipt += `AMOUNT PAID: Rs ${payment.amount.toFixed(2)}\n`;
    receipt += `METHOD: ${payment.paymentMethod.toUpperCase()}\n`;
    
    if (payment.notes) {
      receipt += `Notes: ${payment.notes}\n`;
    }
    if (deliveries && deliveries.length > 0) {
      receipt += '--------------------------------\n';
      receipt += 'Payment applied to deliveries:\n';
      deliveries.forEach((delivery, index) => {
        const deliveryDate = delivery.deliveryDate?.toDate().toLocaleDateString();
        receipt += `${index + 1}. ${delivery.invoiceNumber || '-'} - ${deliveryDate}\n`;
        receipt += `   - Rs ${delivery.totalAmount.toFixed(2)}\n`;
      });
    }
    receipt += '================================\n';
    receipt += '   Thank you for payment!\n';
    receipt += '================================\n';

    return receipt;
  }

  /**
   * Format farmer purchase bill for printing (single bill with multiple items)
   */
  private formatFarmerPurchaseBill(
    purchase: FarmerPurchase,
    farmer: Farmer,
    products: Map<string, Product>
  ): string {
    const date = purchase.purchaseDate?.toDate ? purchase.purchaseDate.toDate() : new Date();
    const formattedDate = date.toLocaleDateString();
    const formattedTime = date.toLocaleTimeString();

    const total = purchase.totalAmount || 0;
    const paid = purchase.paidAmount || 0;
    const outstanding = Math.max(0, total - paid);
    const status = (outstanding <= 0 ? 'paid' : (purchase.paymentStatus || 'pending')) as
      | 'paid'
      | 'pending';

    let bill = '================================\n';
    bill += '   FARMER PURCHASE BILL\n';
    bill += '================================\n';
    bill += `Date: ${formattedDate}\n`;
    bill += `Time: ${formattedTime}\n`;
    bill += '--------------------------------\n';
    bill += `Farmer: ${farmer.name}\n`;
    bill += `Phone: ${farmer.phone}\n`;
    bill += '--------------------------------\n';
    bill += 'ITEMS:\n';

    (purchase.items || []).forEach((item, index) => {
      const product = products.get(item.productId);
      const productName = product?.name || item.productName || 'Unknown Product';
      const unitKey = normalizeUnit(item.unit ?? product?.unit);
      const unitLabel = formatUnit(unitKey, item.quantity);
      const price = (item as any).buyingPrice ?? (item as any).pricePerUnit ?? 0;
      const lineTotal = item.totalPrice ?? (item.quantity || 0) * price;
      bill += `${index + 1}. ${productName}\n`;
      bill += `   ${item.quantity} ${unitLabel} x Rs ${Number(price).toFixed(2)}\n`;
      bill += `   = Rs ${Number(lineTotal).toFixed(2)}\n`;
    });

    bill += '--------------------------------\n';
    bill += `TOTAL: Rs ${Number(total).toFixed(2)}\n`;
    if (status === 'paid') {
      bill += `PAID: Rs ${Number(total).toFixed(2)}\n`;
      bill += 'STATUS: PAID\n';
    } else {
      bill += 'STATUS: PENDING\n';
      bill += `DUE: Rs ${Number(outstanding).toFixed(2)}\n`;
    }
    bill += '================================\n';
    bill += '      Thank you!\n';
    bill += '================================\n';
    return bill;
  }

  /**
   * Format farmer payment receipt for printing
   */
  private formatFarmerPaymentReceipt(
    payment: FarmerPayment,
    farmer: Farmer,
    purchase?: FarmerPurchase
  ): string {
    const date = payment.paymentDate?.toDate ? payment.paymentDate.toDate() : new Date();
    const formattedDate = date.toLocaleDateString();
    const formattedTime = date.toLocaleTimeString();

    const method = (payment.paymentMethod || 'cash').toUpperCase();

    let receipt = '================================\n';
    receipt += '  FARMER PAYMENT RECEIPT\n';
    receipt += '================================\n';
    receipt += `Date: ${formattedDate}\n`;
    receipt += `Time: ${formattedTime}\n`;
    receipt += '--------------------------------\n';
    receipt += `Farmer: ${farmer.name}\n`;
    receipt += `Phone: ${farmer.phone || '-'}\n`;
    receipt += '--------------------------------\n';
    receipt += `AMOUNT PAID: Rs ${Number(payment.amount || 0).toFixed(2)}\n`;
    receipt += `METHOD: ${method}\n`;

    if (purchase) {
      const total = purchase.totalAmount || 0;
      const paid = purchase.paidAmount || 0;
      const outstanding = Math.max(0, total - paid);
      receipt += '--------------------------------\n';
      receipt += `Bill: Rs ${Number(total).toFixed(2)}\n`;
      receipt += `Due(before): Rs ${Number(outstanding).toFixed(2)}\n`;
    }
    if (payment.notes) {
      receipt += `Notes: ${payment.notes}\n`;
    }
    receipt += '================================\n';
    receipt += '       Thank you!\n';
    receipt += '================================\n';
    return receipt;
  }

  /**
   * Print delivery bill
   * @param delivery - Delivery object
   * @param shop - Shop object
   * @param products - Map of product IDs to Product objects
   */
  async printDeliveryBill(
    delivery: Delivery,
    shop: Shop,
    products: Map<string, Product>
  ): Promise<void> {
    const base = this.formatDeliveryBill(delivery, shop, products);
    const header = await this.getHeaderFromLocal();
    const bill = header?.headerName
      ? `${EscPosBuilder.padCenter(header.headerName, EscPosBuilder.COLS_58MM)}\n${header.headerPhone ? `Phone: ${header.headerPhone}\n` : ''}${base}`
      : base;

    await this.sendReceiptText('Delivery Bill', bill);
  }

  /**
   * Print payment receipt
   * @param payment - Payment object
   * @param shop - Shop object
   * @param deliveries - Optional array of deliveries related to payment
   */
  async printPaymentReceipt(
    payment: Payment,
    shop: Shop,
    deliveries?: Delivery[]
  ): Promise<void> {
    const base = this.formatPaymentReceipt(payment, shop, deliveries);
    const header = await this.getHeaderFromLocal();
    const receipt = header?.headerName
      ? `${EscPosBuilder.padCenter(header.headerName, EscPosBuilder.COLS_58MM)}\n${header.headerPhone ? `Phone: ${header.headerPhone}\n` : ''}${base}`
      : base;

    await this.sendReceiptText('Payment Receipt', receipt);
  }

  /**
   * Print farmer purchase bill
   */
  async printFarmerPurchaseBill(
    purchase: FarmerPurchase,
    farmer: Farmer,
    products: Map<string, Product>
  ): Promise<void> {
    const base = this.formatFarmerPurchaseBill(purchase, farmer, products);
    const header = await this.getHeaderFromLocal();
    const bill = header?.headerName
      ? `${EscPosBuilder.padCenter(header.headerName, EscPosBuilder.COLS_58MM)}\n${header.headerPhone ? `Phone: ${header.headerPhone}\n` : ''}${base}`
      : base;

    await this.sendReceiptText('Farmer Purchase Bill', bill);
  }

  /**
   * Print farmer payment receipt
   */
  async printFarmerPaymentReceipt(
    payment: FarmerPayment,
    farmer: Farmer,
    purchase?: FarmerPurchase
  ): Promise<void> {
    const base = this.formatFarmerPaymentReceipt(payment, farmer, purchase);
    const header = await this.getHeaderFromLocal();
    const receipt = header?.headerName
      ? `${EscPosBuilder.padCenter(header.headerName, EscPosBuilder.COLS_58MM)}\n${header.headerPhone ? `Phone: ${header.headerPhone}\n` : ''}${base}`
      : base;

    await this.sendReceiptText('Farmer Payment Receipt', receipt);
  }

  async testPrint(): Promise<void> {
    const cols = EscPosBuilder.COLS_58MM;
    const hr = '-'.repeat(cols);
    const lines = [
      hr,
      EscPosBuilder.padCenter('TEST PRINT', cols),
      hr,
      'Printer OK',
      'ESC/POS OK',
      'Bluetooth OK',
      hr,
      EscPosBuilder.padCenter('Thank you!', cols),
      hr,
      EscPosBuilder.padCenter('Onix Solutions | 0717703304', cols),
    ];

    await this.sendReceiptText('Test Print', lines.join('\n'), { includeFooter: false });
  }

  /**
   * Get formatted bill preview (for testing)
   */
  getDeliveryBillPreview(
    delivery: Delivery,
    shop: Shop,
    products: Map<string, Product>
  ): string {
    return this.formatDeliveryBill(delivery, shop, products);
  }

  /**
   * Get formatted receipt preview (for testing)
   */
  getPaymentReceiptPreview(
    payment: Payment,
    shop: Shop,
    deliveries?: Delivery[]
  ): string {
    return this.formatPaymentReceipt(payment, shop, deliveries);
  }

  // ─── Batch / Queue helpers ───────────────────────────────────────────────────

  /**
   * Print multiple delivery bills in sequence.
   *
   * Each bill is automatically queued: the second job does not start until the
   * first job's bytes have been sent AND PrintQueue.POST_JOB_DELAY_MS has
   * elapsed (paper-cut settle time).
   *
   * Returns a settled array so the caller knows which bills failed individually
   * without one failure blocking the others.
   *
   * Usage:
   *   const results = await PrintService.printMultipleDeliveryBills(selected, shops, products);
   *   const failed = results.filter(r => r.status === 'rejected');
   */
  async printMultipleDeliveryBills(
    deliveries: Delivery[],
    shops: Map<string, Shop>,
    products: Map<string, Product>
  ): Promise<PromiseSettledResult<void>[]> {
    const jobs = deliveries.map(delivery => {
      const shop = shops.get(delivery.shopId);
      if (!shop) {
        return Promise.reject(new Error(`Shop not found for delivery ${delivery.id}`));
      }
      return this.printDeliveryBill(delivery, shop, products);
    });
    // allSettled: one failure does NOT cancel remaining jobs
    return Promise.allSettled(jobs);
  }

  /**
   * How many print jobs are currently waiting in the queue.
   * Use this in UI to show "Printing 2 of 5…" style feedback.
   */
  get queuePendingCount(): number {
    return printQueue.pendingCount;
  }

  /**
   * Whether a print job is currently executing.
   */
  get isPrinting(): boolean {
    return printQueue.isRunning;
  }

  /**
   * Cancel all queued (not-yet-started) print jobs.
   * Useful if the user navigates away mid-batch.
   */
  cancelPendingPrints(): void {
    printQueue.clearPending();
  }
}

export default new PrintService();
