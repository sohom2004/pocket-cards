/**
 * Where "get the Android app" points. Set NEXT_PUBLIC_ANDROID_APP_URL to the Play Store listing
 * once the app is published; until then the signed APK served by this site is offered.
 */
export const ANDROID_PACKAGE = "com.pocketcards.app";
export const ANDROID_APK_PATH = "/downloads/pocket-cards.apk";
/**
 * The newest published app version: installed apps older than this offer the update.
 * Raise it together with the APK and versionName (release steps in android/README.md).
 */
export const ANDROID_APP_VERSION = "1.0.1";
export const ANDROID_APP_URL = process.env.NEXT_PUBLIC_ANDROID_APP_URL?.trim() || ANDROID_APK_PATH;
/** True when the link goes to Google Play (label it as such), false for the direct APK. */
export const ANDROID_APP_ON_PLAY = /^https:\/\/play\.google\.com\//.test(ANDROID_APP_URL);
