// User Types
export interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  businessName?: string;
  printerSettings?: {
    printerName?: string;
    autoPrint?: boolean;
    printDelivery?: boolean;
    printPayment?: boolean;
    headerName?: string;
    headerPhone?: string;
  };
  subscriptionExpiry: Date | null;
  deviceId?: string;
  role: 'admin' | 'user';
  createdAt: Date;
}

// Shop (Customer) Types
export interface Shop {
  id?: string;
  name: string;
  phone: string;
  address?: string;
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Farmer (Supplier) Types
export interface Farmer {
  id?: string;
  name: string;
  phone: string;
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Product (Mushroom) Types
export interface Product {
  id?: string;
  name: string;
  unit: 'kg' | 'box' | 'packet';
  defaultPrice: number;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Farmer Purchase (Single Bill) Types
export interface FarmerPurchaseItem {
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  buyingPrice: number;
  totalPrice: number;
}

export interface FarmerPurchase {
  id?: string;
  farmerId: string;
  farmerName: string;
  purchaseDate?: any; // Firestore Timestamp
  items: FarmerPurchaseItem[];
  totalAmount: number;
  paymentStatus?: 'paid' | 'pending';
  paidAmount?: number;
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Farmer Supply Types
export interface FarmerSupply {
  id?: string;
  farmerId: string;
  farmerName: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  totalPrice: number;
  paymentStatus?: 'paid' | 'pending';
  paidAmount?: number;
  supplyDate?: any; // Firestore Timestamp
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Farmer Payment Types (Supplier payments)
export interface FarmerPayment {
  id?: string;
  farmerId: string;
  farmerName: string;
  supplyId?: string;
  purchaseId?: string;
  amount: number;
  paymentMethod?: 'cash' | 'bank' | 'card';
  paymentDate?: any; // Firestore Timestamp
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Manual Farmer Return Adjustments (audit trail for settlement)
export interface FarmerReturnAdjustment {
  id?: string;
  farmerId: string;
  farmerName: string;
  productId: string;
  productName: string;
  returnedQuantity: number;
  unit: string;
  buyingPrice: number;
  adjustmentAmount: number;
  adjustmentDate?: any; // Firestore Timestamp
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Delivery Types
export interface Delivery {
  id?: string;
  invoiceNumber?: string;
  shopId: string;
  shopName: string;
  deliveryDate?: any; // Firestore Timestamp
  items: DeliveryItem[];
  totalAmount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  paymentStatus?: 'pending' | 'partial' | 'paid';
  // Return-aware status (kept separate from paymentStatus for backwards compatibility)
  returnStatus?: 'none' | 'partially_returned';
  notes?: string;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

export interface DeliveryItem {
  productId: string;
  productName: string;
  // Legacy: treated as delivered quantity in existing data/UI.
  quantity: number;
  // New: explicit quantities to support returns at payment time.
  deliveredQty?: number;
  returnedQty?: number;
  payableQty?: number;
  unit: string;
  // Product default price at the time of sale (reference only).
  defaultPrice?: number;
  // Selling price used for all calculations (stored per transaction).
  sellingPrice?: number;
  // Legacy field (treated as selling price).
  pricePerUnit: number;
  // Line total for the payable quantity.
  lineTotal?: number;
  // Legacy field (treated as lineTotal).
  totalPrice: number;
}

// Payment Types
export interface Payment {
  id?: string;
  deliveryId?: string;
  invoiceNumber?: string;
  shopId: string;
  shopName: string;
  amount: number;
  // Some screens store/display a breakdown (kept optional for backwards compatibility)
  amountPaid?: number;
  invoiceTotal?: number;
  returnedValue?: number;
  paymentMethod: 'cash' | 'card' | 'bank';
  paymentDate?: any; // Firestore Timestamp
  notes?: string;
  // Optional audit: returned quantities recorded with this payment.
  returnsByProductId?: Record<string, number>;
  createdAt?: any; // Firestore Timestamp
  updatedAt?: any; // Firestore Timestamp
}

// Outstanding Balance Types
export interface OutstandingBalance {
  shopId: string;
  shopName: string;
  totalDeliveries: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  oldestDeliveryDate: Date;
}
