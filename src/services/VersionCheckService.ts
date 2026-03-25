/**
 * VersionCheckService
 *
 * ARCHITECTURE
 * ─────────────────────────────────────────────────────────────────────────────
 * Version configuration lives in Firestore at: app_config/version
 * (global collection, NOT under users/{uid}/ — no authentication needed to read)
 *
 * The developer updates this document manually in the Firebase console to trigger
 * update prompts in users' apps. No code deployment is needed to change the
 * minimum required version.
 *
 * FIRESTORE DOCUMENT FORMAT  (app_config/version)
 * ─────────────────────────────────────────────────────────────────────────────
 * {
 *   "minVersion":     "1.1.0",          // App versions below this are BLOCKED
 *   "latestVersion":  "1.2.0",          // App versions below this get a soft nudge
 *   "forceUpdate":    true,             // If true, block usage below minVersion
 *   "updateMessage":  "Critical bug fix released. Please update now.",
 *   "updateUrl":      "https://drive.google.com/file/d/YOUR_APK_ID/view"
 * }
 *
 * HOW TO CREATE THE DOCUMENT
 * ─────────────────────────────────────────────────────────────────────────────
 * In Firebase Console → Firestore → Start collection:
 *   Collection ID : app_config
 *   Document ID   : version
 *   Fields        : (as above)
 *
 * Firestore security rule (add to firestore.rules):
 *   match /app_config/{doc} {
 *     allow read: if true;          // Public read — version config is not secret
 *     allow write: if false;        // Only writable via Firebase Console / Admin SDK
 *   }
 *
 * NETWORK SAFETY
 * ─────────────────────────────────────────────────────────────────────────────
 * All errors (network down, document missing, malformed data) are caught and
 * treated as "no update required". The version check must NEVER block the user
 * from using the app due to a network failure.
 */

import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { APP_VERSION } from '../config/appVersion';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface VersionConfig {
  minVersion: string;
  latestVersion: string;
  /** If true, the user cannot continue using the app below minVersion */
  forceUpdate: boolean;
  updateMessage: string;
  updateUrl: string;
}

export type VersionStatus =
  | { status: 'ok' }
  | { status: 'soft_update'; config: VersionConfig }    // Newer version available, non-blocking
  | { status: 'force_update'; config: VersionConfig };  // Must update to continue

// ─── Semver comparison ────────────────────────────────────────────────────────

/**
 * Compare two semver strings (major.minor.patch).
 * Returns: -1 if a < b, 0 if equal, +1 if a > b
 */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    String(v || '0.0.0')
      .split('.')
      .map(n => Math.max(0, parseInt(n, 10) || 0));

  const [aMaj, aMin, aPat] = parse(a);
  const [bMaj, bMin, bPat] = parse(b);

  if (aMaj !== bMaj) return aMaj < bMaj ? -1 : 1;
  if (aMin !== bMin) return aMin < bMin ? -1 : 1;
  if (aPat !== bPat) return aPat < bPat ? -1 : 1;
  return 0;
}

// ─── Service ─────────────────────────────────────────────────────────────────

/**
 * Returns the current app version from appVersion.ts.
 * Keep appVersion.ts in sync with the "version" field in app.json.
 */
export function getCurrentAppVersion(): string {
  return APP_VERSION;
}

/**
 * Fetches the version config from Firestore and determines whether the current
 * app build needs to update.
 *
 * Network failures always resolve to { status: 'ok' } to avoid false-blocking.
 */
export async function checkAppVersion(): Promise<VersionStatus> {
  try {
    const ref = doc(db, 'app_config', 'version');
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      // Document not created yet — treat as no update required
      return { status: 'ok' };
    }

    const data = snap.data() as Partial<VersionConfig>;

    const config: VersionConfig = {
      minVersion: String(data.minVersion || '0.0.0'),
      latestVersion: String(data.latestVersion || '0.0.0'),
      forceUpdate: Boolean(data.forceUpdate ?? false),
      updateMessage: String(data.updateMessage || 'A new version is available. Please update.'),
      updateUrl: String(data.updateUrl || ''),
    };

    const current = getCurrentAppVersion();

    // Below minimum required version
    if (compareSemver(current, config.minVersion) < 0) {
      return {
        status: config.forceUpdate ? 'force_update' : 'soft_update',
        config,
      };
    }

    // Below latest (soft nudge only)
    if (compareSemver(current, config.latestVersion) < 0) {
      return { status: 'soft_update', config };
    }

    return { status: 'ok' };
  } catch {
    // Network error, missing document, or malformed data — never block the user
    return { status: 'ok' };
  }
}
