# Firebase Setup Guide

## Step 1: Create Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com)
2. Click "Add Project"
3. Enter project name: `mushroom-delivery-app`
4. Disable Google Analytics (optional for now)
5. Click "Create Project"

## Step 2: Enable Authentication

1. In Firebase Console, click "Authentication" in left menu
2. Click "Get Started"
3. Click "Sign-in method" tab
4. Click "Email/Password"
5. Enable "Email/Password"
6. Click "Save"

## Step 3: Create Firestore Database

1. Click "Firestore Database" in left menu
2. Click "Create Database"
3. Choose "Start in test mode" (we'll add security rules later)
4. Select region closest to Sri Lanka (e.g., `asia-south1`)
5. Click "Enable"

## Step 4: Get Firebase Configuration

1. Click the gear icon ⚙️ next to "Project Overview"
2. Click "Project Settings"
3. Scroll down to "Your apps"
4. Click the Web icon `</>`
5. Register app with nickname: `mushroom-app`
6. Copy the `firebaseConfig` object

## Step 5: Add Configuration to App

1. Open `src/config/firebase.ts`
2. Replace the placeholder values with your actual config:

```typescript
const firebaseConfig = {
  apiKey: "AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  authDomain: "mushroom-delivery-app.firebaseapp.com",
  projectId: "mushroom-delivery-app",
  storageBucket: "mushroom-delivery-app.appspot.com",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef123456"
};
```

## Step 6: Create First User (Manual)

1. In Firebase Console, go to "Authentication"
2. Click "Users" tab
3. Click "Add User"
4. Enter email: `admin@mushroom.lk`
5. Enter password: (choose a strong password)
6. Click "Add User"

## Step 7: Create User Document in Firestore

1. Go to "Firestore Database"
2. Click "Start Collection"
3. Collection ID: `users`
4. Document ID: (copy the UID from Authentication > Users)
5. Add fields:
   - `email` (string): admin@mushroom.lk
   - `name` (string): Admin User
   - `role` (string): admin
   - `subscriptionExpiry` (timestamp): Set to 1 year from now
   - `createdAt` (timestamp): Current time
6. Click "Save"

## Step 8: Test the App

1. Run the app: `npm start`
2. Try logging in with the credentials you created
3. If successful, you're ready for Phase 2!

## Security Rules (To Add Later)

This app now expects **multi-tenant** Firestore structure under `users/{uid}/...`.

To deploy the included rules:

1. Install Firebase CLI (once): `npm i -g firebase-tools`
2. Login: `firebase login`
3. Initialize Firestore (if not already): `firebase init firestore`
  - When prompted for rules file, use `firestore.rules`
4. Deploy rules: `firebase deploy --only firestore:rules`

The included rules in `firestore.rules` enforce:
- Tenant isolation: users can only access `users/{theirUid}/...`
- Subscription gating: non-admin users need an active `subscriptionExpiry`
- Admins can update user profiles (e.g. set subscription), but business data remains per-tenant

## Troubleshooting

**Error: "Firebase not configured"**
- Make sure you copied the config correctly to `src/config/firebase.ts`

**Error: "Auth domain not authorized"**
- Make sure you're running the app with Expo Go or on emulator

**Login fails**
- Double-check the email and password you created in Firebase Console
