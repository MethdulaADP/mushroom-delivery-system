# 🍄 Mushroom Delivery Management System

A comprehensive React Native application for managing mushroom delivery business operations, built with Expo and Firebase.

## 📋 Table of Contents
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage Guide](#usage-guide)
- [Testing](#testing)
- [Phase Breakdown](#phase-breakdown)

## ✨ Features

### Phase 1-3: Foundation & Master Data
- ✅ Firebase Authentication (Email/Password)
- ✅ Shop Management (CRUD operations)
- ✅ Farmer/Supplier Management
- ✅ Product/Mushroom Management
- ✅ User Profile Management

### Phase 4: Delivery & Payment Management
- ✅ Record deliveries to shops
- ✅ Multiple products per delivery
- ✅ Automatic total calculation
- ✅ Payment status tracking (Pending/Partial/Paid)
- ✅ Record payments from shops
- ✅ Link payments to specific deliveries
- ✅ Automatic delivery status updates
- ✅ Multiple payment methods (Cash/Card/Bank Transfer)

### Phase 5: Enhanced Dashboard & Reports
- ✅ Real-time dashboard with key metrics
- ✅ Pull-to-refresh functionality
- ✅ Today's deliveries count
- ✅ Today's collection total
- ✅ Total outstanding balance
- ✅ Recent deliveries & payments feed
- ✅ Farmer supply recording system
- ✅ Outstanding balance report by shop
- ✅ Comprehensive analytics dashboard
- ✅ Multi-period reports (Today/Week/Month)

### Phase 6: Bluetooth Printing
- ✅ Print service with thermal printer support
- ✅ Delivery bill formatting
- ✅ Payment receipt formatting
- ✅ Printer settings screen
- ✅ Optional print prompts after transactions
- ✅ Print preview functionality
- 🔄 Bluetooth printer integration (requires library installation)

## 🛠 Tech Stack

- **Framework:** React Native (Expo SDK 54)
- **Language:** TypeScript
- **Backend:** Firebase (Firestore, Authentication)
- **Navigation:** React Navigation v6
- **State Management:** React Hooks
- **Printing:** ESC/POS format (ready for Bluetooth integration)

## 📁 Project Structure

```
mushroom-app/
├── src/
│   ├── screens/               # All app screens
│   │   ├── LoginScreen.tsx    # Authentication
│   │   ├── DashboardScreen.tsx # Enhanced dashboard with stats
│   │   ├── ShopsScreen.tsx    # Shop CRUD
│   │   ├── FarmersScreen.tsx  # Farmer CRUD
│   │   ├── ProductsScreen.tsx # Product CRUD
│   │   ├── DeliveriesScreen.tsx # Delivery management
│   │   ├── PaymentsScreen.tsx  # Payment recording
│   │   ├── FarmerSuppliesScreen.tsx # Supply recording
│   │   ├── OutstandingScreen.tsx # Outstanding balances
│   │   ├── ReportsScreen.tsx  # Analytics & reports
│   │   ├── PrinterSettingsScreen.tsx # Printer config
│   │   ├── ProfileScreen.tsx  # User profile
│   │   └── MoreScreen.tsx     # More options menu
│   ├── services/              # Business logic layer
│   │   ├── ShopService.ts
│   │   ├── FarmerService.ts
│   │   ├── ProductService.ts
│   │   ├── DeliveryService.ts
│   │   ├── PaymentService.ts
│   │   ├── FarmerSupplyService.ts
│   │   └── PrintService.ts
│   ├── navigation/
│   │   └── AppNavigator.tsx   # Navigation configuration
│   ├── types/
│   │   └── index.ts           # TypeScript type definitions
│   └── config/
│       └── firebase.ts        # Firebase configuration
├── App.tsx                    # Root component
└── package.json               # Dependencies
```

## 🚀 Installation

### Prerequisites
- Node.js (v16 or later)
- npm or yarn
- Expo CLI (`npm install -g expo-cli`)
- iOS Simulator (Mac) or Android Emulator

### Steps

1. **Navigate to project directory**
   ```bash
   cd "c:\Users\user\Desktop\mushroom delivery system\mushroom-app"
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

## 📦 Build APK (Android)

This project is Expo SDK 54. To generate an installable **APK** use **EAS Build**.

### One-time setup
1. Create / login to an Expo account
   - Run: `npx eas-cli@latest login`

2. Configure EAS for this project (first time only)
   - Run: `npx eas-cli@latest build:configure`

### Build an APK (for testing)
1. Run the APK build profile:
   - `npx eas-cli@latest build -p android --profile apk`

2. When the build finishes:
   - The terminal will show a build URL
   - Open the URL and download the **.apk**
   - Install it on your Android phone

### Notes
- APK builds are for internal testing. For Play Store, use the `production` profile (AAB).
- Android package id is set in `app.json` under `expo.android.package`.

3. **Configure Firebase**
   - Create a Firebase project at https://console.firebase.google.com
   - Enable Firestore Database
   - Enable Authentication (Email/Password)
   - Copy your Firebase config to `src/config/firebase.ts`

4. **Start the development server**
   ```bash
   npx expo start
   ```

5. **Run on device/emulator**
   - Press `i` for iOS Simulator
   - Press `a` for Android Emulator
   - Scan QR code with Expo Go app on physical device

## ⚙️ Configuration

### Firebase Setup

1. **Firestore Collections:**
   - `users` - User profiles
   - `shops` - Shop/customer records
   - `farmers` - Farmer/supplier records
   - `products` - Mushroom products
   - `deliveries` - Delivery transactions
   - `payments` - Payment records
   - `farmerSupplies` - Supply from farmers

2. **Security Rules:**
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read, write: if request.auth != null;
       }
     }
   }
   ```

3. **Test User:**
   - Email: admin@mushroom.lk
   - Password: admin@123

## 📖 Usage Guide

### 1. Dashboard
- View today's key metrics (deliveries, collections, outstanding)
- Interactive stat cards - tap to navigate to detailed screens
- Recent deliveries and payments feed
- Pull down to refresh data

### 2. Recording Deliveries
1. Go to **Deliveries** tab
2. Tap **+** button
3. Select shop (horizontal scroll)
4. Select products (grid view)
5. Enter quantity and price for each product
6. Add optional notes
7. Tap **Save Delivery**
8. Choose to print bill (optional)

### 3. Recording Payments
1. Go to **Payments** tab
2. Tap **+** button
3. Select shop
4. View outstanding deliveries for selected shop
5. Optionally link to specific delivery
6. Enter payment amount
7. Select payment method (Cash/Card/Bank)
8. Add optional notes
9. Tap **Save Payment**
10. Choose to print receipt (optional)

### 4. Farmer Supplies
1. Go to **More** → **Inventory** → **Farmer Supplies**
2. Tap **+** button
3. Select farmer (horizontal chips)
4. Select product (grid)
5. Enter quantity, unit, and price
6. Total is auto-calculated
7. Tap **Save**

### 5. Outstanding Balance
1. Go to **More** → **Reports** → **Outstanding Balance**
2. View all shops with pending payments
3. Sorted by outstanding amount (highest first)
4. Shows payment progress bar
5. Tap shop to see details

### 6. Reports & Analytics
1. Go to **More** → **Reports** → **Reports & Analytics**
2. View comprehensive statistics:
   - Delivery stats (Total, Today, Week, Month)
   - Collection stats (Total, Today, Week, Month)
   - Outstanding balance summary
   - Supply statistics
   - Master data summary
3. Pull down to refresh

### 7. Printer Settings
1. Go to **More** → **Settings** → **Printer Settings**
2. Enter Bluetooth printer name/address
3. Tap **Connect Printer**
4. Configure auto-print settings
5. Test print to verify connection

## 🧪 Testing

### Manual Testing Checklist

#### Authentication
- [ ] Login with valid credentials
- [ ] Login with invalid credentials (error handling)
- [ ] Logout functionality

#### Shops Management
- [ ] Create new shop
- [ ] Edit existing shop
- [ ] Delete shop (long press)
- [ ] View all shops

#### Farmers Management
- [ ] Create new farmer
- [ ] Edit existing farmer
- [ ] Delete farmer (long press)
- [ ] View all farmers

#### Products Management
- [ ] Create new product
- [ ] Edit existing product
- [ ] Delete product (long press)
- [ ] View all products

#### Deliveries
- [ ] Create delivery with single product
- [ ] Create delivery with multiple products
- [ ] Edit quantity using +/- buttons
- [ ] Change price per unit
- [ ] Total amount calculation
- [ ] Save delivery
- [ ] View all deliveries
- [ ] Filter/sort deliveries
- [ ] Delete delivery (long press)
- [ ] Print bill after creating delivery

#### Payments
- [ ] Create payment without linking to delivery
- [ ] Create payment linked to specific delivery
- [ ] Auto-fill outstanding amount
- [ ] Test all payment methods (Cash, Card, Bank)
- [ ] Verify delivery status updates after payment
- [ ] View all payments
- [ ] Delete payment (long press)
- [ ] Print receipt after recording payment

#### Farmer Supplies
- [ ] Record supply from farmer
- [ ] Select multiple products
- [ ] Auto-calculate totals
- [ ] View all supplies
- [ ] Delete supply (long press)

#### Dashboard
- [ ] Verify today's deliveries count
- [ ] Verify today's collections total
- [ ] Verify total outstanding balance
- [ ] Verify shop count
- [ ] Pull-to-refresh updates data
- [ ] Tap stat cards for navigation
- [ ] View recent deliveries feed
- [ ] View recent payments feed

#### Outstanding Balance
- [ ] View all shops with outstanding
- [ ] Verify sorting (highest first)
- [ ] Check payment progress bars
- [ ] Verify totals

#### Reports
- [ ] Verify all statistics
- [ ] Check period filters (Today/Week/Month)
- [ ] Pull-to-refresh

#### Printer Settings
- [ ] Connect to printer
- [ ] Test print
- [ ] Configure auto-print settings
- [ ] Disconnect printer

### Data Integrity Tests
- [ ] Payment amount cannot exceed outstanding
- [ ] Delivery status updates correctly (Pending → Partial → Paid)
- [ ] Outstanding amount calculation accuracy
- [ ] Deleting payment reverses delivery status
- [ ] Firestore timestamps save correctly

### UI/UX Tests
- [ ] All modals open and close properly
- [ ] Forms validate required fields
- [ ] Loading indicators show during operations
- [ ] Error messages display clearly
- [ ] Success confirmations appear
- [ ] Pull-to-refresh works smoothly
- [ ] Navigation flows correctly

## 📊 Phase Breakdown

### Phase 1: Setup & Foundation (COMPLETED ✅)
- Firebase project setup
- React Native Expo initialization
- TypeScript configuration
- Navigation structure

### Phase 2: Authentication & Core (COMPLETED ✅)
- Login screen
- Firebase authentication
- User session management
- Profile screen

### Phase 3: Master Data Management (COMPLETED ✅)
- Shops CRUD
- Farmers CRUD
- Products CRUD
- Service layer architecture

### Phase 4: Delivery & Payment Management (COMPLETED ✅)
- DeliveryService with CRUD operations
- PaymentService with delivery linking
- Deliveries screen with product selection
- Payments screen with delivery selection
- Automatic status updates
- Outstanding amount calculations

### Phase 5: History & Reports (COMPLETED ✅)
- Enhanced dashboard with real-time stats
- Pull-to-refresh functionality
- Recent activities feed
- Farmer supply recording
- Outstanding balance screen
- Comprehensive reports screen
- Analytics dashboard

### Phase 6: Bluetooth Printing (COMPLETED ✅)
- PrintService with ESC/POS formatting
- Delivery bill templates
- Payment receipt templates
- Printer settings screen
- Optional print prompts
- Print preview functionality
- **Ready for Bluetooth library integration**

## 🔮 Future Enhancements

### Optional Additions
1. **Bluetooth Printer Library:**
   ```bash
   npm install react-native-bluetooth-escpos-printer
   ```
   Integrate in PrintService for actual thermal printing

2. **Offline Support:**
   - Implement local storage with AsyncStorage
   - Queue operations when offline
   - Sync when connection restores

3. **Advanced Features:**
   - Delivery scheduling/calendar
   - SMS notifications to shops
   - Inventory tracking with stock levels
   - Profitability analysis
   - Export reports to PDF/Excel
   - Multi-user support with roles

4. **Mobile Optimizations:**
   - Barcode/QR code scanning
   - GPS location tracking
   - Camera for delivery proof
   - Push notifications

## 🐛 Known Issues

1. **TypeScript Warnings:**
   - Some implicit 'any' types in callbacks (doesn't affect functionality)
   - Service instance method warnings (runtime works correctly)

2. **Bluetooth Printing:**
   - Requires library installation for actual printer hardware
   - Currently shows preview alerts

## 📝 Notes

- All timestamps use Firebase Firestore Timestamp
- Dates default to current date/time
- Currency is Sri Lankan Rupees (Rs)
- Pull-to-refresh available on all list screens
- Long press to delete items (with confirmation)
- Print functionality ready for hardware integration

## 👨‍💻 Development

**Version:** 1.0.0 (Phase 6)  
**Created:** 2025  
**Platform:** React Native (Expo)  
**Database:** Firebase Firestore  

## 📄 License

This project is proprietary software for mushroom delivery business management.

---

**Happy Mushroom Delivering! 🍄📦**
