# Pocket Cards for Android

A small native app (Kotlin, about 160 KB) that hosts the Pocket Cards site in a WebView and
adds what a browser tab can't do:

- **Tilt:** the 3D card follows the phone. Uses the game rotation vector sensor (gyroscope +
  accelerometer), falls back to the rotation vector, then to a plain accelerometer, so it
  works on phones without a gyroscope. Sensors run only while a card is on screen and the app
  is in front.
- Android share sheet, print dialog, "Save Contact" straight into the contacts app, QR images
  saved to Downloads, the system photo picker for logos.
- Shared card links (`https://<site>/c/...`) open in the app.
- Back gesture closes an open sheet first, then goes back; the app keeps its place when
  Android kills it in the background.
- Its own screens for offline / unreachable server (reloads by itself when the connection
  returns) and for a WebView too old to run the site (below Chromium 111).

Package `com.pocketcards.app`, minimum Android 7.0 (API 24), targets Android 17 (API 37).
Permissions: internet and network state only. No analytics, ads or third-party SDKs.

How the pages talk to the app is in `src/lib/client/native.ts` (web side) and
`app/src/main/java/com/pocketcards/app/WebBridge.kt` (app side).

## Build

Needs JDK 17 or newer and the Android SDK (platform 37, build-tools 37). Put the SDK path in
`android/local.properties` (`sdk.dir=/path/to/Android/Sdk`) or set `ANDROID_HOME`.

```bash
cd android
./gradlew assembleDebug        # app-debug.apk, talks to http://localhost:3000
./gradlew assembleQa           # the optimised release code, also against localhost:3000
./gradlew assembleRelease      # signed APK for https://pocket-cards-six.vercel.app
./gradlew bundleRelease        # app-release.aab for Google Play
./gradlew testDebugUnitTest lintRelease
```

Outputs land in `app/build/outputs/`. The site address is `pocketCards.url` in
`gradle.properties`.

### Testing against your computer

```bash
npm run dev                              # in the repo root, port 3000
adb reverse tcp:3000 tcp:3000            # the phone's localhost:3000 is now your computer
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`adb shell am start -n com.pocketcards.app.debug/com.pocketcards.app.MainActivity --es tilt_sensor accel`
forces the accelerometer path (debug and qa builds only), to see what a phone without a
gyroscope gets.

### Release signing

`assembleRelease` and `bundleRelease` sign with the key described in `android/keystore.properties`
(not in git):

```properties
storeFile=/absolute/path/to/pocket-cards-release.jks
storePassword=...
keyAlias=pocketcards
keyPassword=...
```

**Keep the keystore and its password backed up somewhere safe.** An app can only be updated
by a build signed with the same key. On Google Play, enrol in Play App Signing and use this
key as the upload key.

### Releasing an update

Installed apps show an Update option as soon as the site is deployed with a higher
`ANDROID_APP_VERSION`, so ship all of these in the same push:

1. Raise `versionCode` (by 1) and `versionName` in `app/build.gradle.kts`. Use plain numbers and
   dots (`1.0.2`).
2. `./gradlew assembleRelease`, signed with the same key as before. Android refuses to install an
   update signed with a different one.
3. Re-sign the APK as described under "The APK offered on the website" and replace
   `public/downloads/pocket-cards.apk`.
4. Set `ANDROID_APP_VERSION` in `src/lib/client/app-links.ts` to the new `versionName`.
5. `npm test`: it fails when the version in the Gradle file, the site or the APK differs.

When `NEXT_PUBLIC_ANDROID_APP_URL` points to Google Play, deploy the site only once the new
version is live there; otherwise people are sent to a listing with nothing to update.

## Shared links opening in the app

The site serves `/.well-known/assetlinks.json` (see `src/app/.well-known/assetlinks.json/route.ts`)
listing the SHA-256 fingerprint of the certificate the app is signed with. By default that is
the release key above. After publishing on Google Play, set `ANDROID_CERT_SHA256` in the site's
environment to Play Console's "App signing key certificate" fingerprint (Setup > App signing).

## Google Play checklist

- Upload `app-release.aab`. Target API 37 meets the current target-level requirement.
- Privacy policy URL: `https://<site>/privacy`.
- Account deletion URL (Data safety form): `https://<site>/account/delete`. In the app it is
  Settings > Delete Account.
- Data safety: collects name, email address and user content (cards, images, notes) for app
  functionality and account management; encrypted in transit; users can request deletion;
  nothing is shared with third parties for advertising and nothing is sold. Motion sensor data
  is not collected (it never leaves the device).
- User-generated content: Terms at `https://<site>/terms`; every shared card and gallery
  design has a Report option; reports are emailed to the support address and stored.
- Content rating: no ads, no purchases. "Premium" is a free preview toggle; if it is ever
  sold, in-app purchases on Android must go through Google Play Billing.
- New personal developer accounts must run a closed test with at least 12 testers for 14 days
  before production access.

## The APK offered on the website

`public/downloads/pocket-cards.apk` is the release APK re-signed with the same key and all three
signature schemes (Gradle leaves out the oldest one because the app needs Android 7+), since some
phone makers' installers are stricter than stock Android:

```
apksigner sign --ks <keystore> --ks-key-alias <alias> --min-sdk-version 21 \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true pocket-cards.apk
```
