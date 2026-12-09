import { ANDROID_PACKAGE } from "@/lib/client/app-links";

/**
 * Digital Asset Links: tells Android that the Pocket Cards app may open this site's shared
 * card links (https://<site>/c/...). ANDROID_CERT_SHA256 holds the SHA-256 fingerprints of the
 * certificates the app is signed with, comma separated. Unset, it is the release key in
 * this repo's build. Once the app is on Google Play, set it to Play Console's "App signing
 * key certificate" fingerprint, followed by the release key if the APK is still offered here.
 */
/** The release key the APK offered on this site is signed with (android/README.md). Public, not a secret. */
const RELEASE_KEY = "62:19:B2:C8:CB:4D:87:83:CE:EB:AA:5F:B7:4A:C4:08:BD:82:3A:EB:F9:81:92:02:53:85:AA:6C:69:55:D7:5E";

export async function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256?.trim() || RELEASE_KEY)
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = fingerprints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: fingerprints } }]
    : [];
  return Response.json(body, { headers: { "cache-control": "public, max-age=3600" } });
}
