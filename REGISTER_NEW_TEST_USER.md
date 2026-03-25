# Register a New Test User (Fresh Account)

This guide helps you create a **brand‑new** user for testing in the Mushroom Delivery app.

## Before you start

1. Ensure you have the correct Firebase project
   - Open Firebase Console: https://console.firebase.google.com/
   - Select the project used by this app.

2. Enable Email/Password login
   - Firebase Console → **Build** → **Authentication**
   - Tab: **Sign-in method** (or **Providers**)
   - Enable: **Email/Password**

3. Start the app

- In the project folder, run: `npx expo start`
- Open the app in **Expo Go** by scanning the QR code.

## Option A (best): Register inside the app (Sign Up)

Use this if your app shows a **Sign Up / Register** button.

1. Open the app
2. Go to **More** → **Profile & Account**
3. Tap **Log out** (only if you are already logged in)
4. On the Login screen tap **Sign Up / Register**
5. Enter a new email + password
   - Example email: `test.user.01@example.com`
   - Example password: `Test12345!`
6. Tap **Create Account / Register**
7. Confirm you are logged in as the new user

## Option B: Create a user in Firebase Console (works even if the app has no Sign Up)

1. Firebase Console → **Build** → **Authentication**
2. Open the **Users** tab
3. Click **Add user**
4. Enter **Email** and **Password**
5. Click **Add user**
6. Open the app
7. Log in using that email + password

## Option C (testing only): Delete an old test user and create again

This is useful if you want the same email to be “fresh”.

1. Firebase Console → **Authentication** → **Users**
2. Find the test user email
3. Delete it
4. Recreate using Option A or Option B

## Tips for clean testing

- Use a predictable pattern for test accounts, for example:
  - `test.user.01@example.com`
  - `test.user.02@example.com`
- Keep a small list of test accounts in a private note.

## Common problems & fixes

### 1) “There is no Sign Up button in the app”
- Use **Option B** (Firebase Console user creation).

### 2) “Invalid email”
- Email must contain `@` and a domain (example: `name@gmail.com`).

### 3) “Weak password”
- Use at least 6 characters (Firebase default). Prefer 8+.

### 4) “User disabled / deleted”
- In Firebase Console → Authentication → Users
  - Make sure the user exists and is not disabled.

### 5) “Wrong Firebase project”
- If login works for one account but not another, double-check you selected the same Firebase project your app is connected to.

## Quick verification checklist

After creating the user:

- You can log in successfully
- You can open tabs (Home, Shops, Deliveries, Payments, More)
- You can create at least 1 record (Shop/Farmer/Product/Delivery) without permission errors

If you get a permission error (Firestore rules), tell me the exact error message and I’ll guide you to fix the rules safely for testing.
