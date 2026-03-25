// TypeScript augmentation: Expo's TS resolver may not pick up the RN conditional
// types from Firebase, but the function exists at runtime on React Native.

import 'firebase/auth';

declare module 'firebase/auth' {
	export function getReactNativePersistence(storage: any): any;
}
