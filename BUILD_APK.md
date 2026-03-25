# Build APK (Android) — Step by Step

This creates an installable **APK** you can install on any Android phone for testing.

## 0) Requirements
- Node.js installed
- Internet connection (EAS Build is a cloud build)
- An Expo account (free is fine for testing)

## 1) Go to the project

```bash
cd "c:\Users\user\Desktop\mushroom delivery system\mushroom-app"
```

## 2) Install dependencies

```bash
npm install
```

## 3) Login to Expo (one time)

```bash
npx eas-cli@latest login
```

If it opens a browser, complete login and come back to terminal.

## 4) Configure EAS (first time only)

```bash
npx eas-cli@latest build:configure
```

## 5) Build APK

```bash
npx eas-cli@latest build -p android --profile apk
```

## 6) Download and install

When build finishes:
- The terminal prints a **Build URL**
- Open that URL → download the **.apk**
- Send APK to your phone (WhatsApp/USB/Drive)
- Install it

### If Android blocks installation
- Settings → Security → enable **Install unknown apps** for your File Manager/Browser

## Notes
- APK is for testing. For Play Store use AAB: `npx eas-cli@latest build -p android --profile production`
