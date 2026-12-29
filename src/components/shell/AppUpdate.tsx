"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { IconClose, IconDownload, IconExternal } from "@/components/icons";
import { ANDROID_APP_ON_PLAY, ANDROID_APP_URL, ANDROID_APP_VERSION } from "@/lib/client/app-links";
import { isUpdateDismissed, rememberUpdateDismissed, updateStatus, type UpdateStatus } from "@/lib/client/app-update";
import { appVersionIn } from "@/lib/client/native";

const subscribeNever = () => () => {};

/** The installed Android app and whether a newer one is published; null in a browser. */
export function useAppUpdate(): { installed: string; status: UpdateStatus } | null {
  // Read without an effect: the server snapshot keeps hydration stable.
  const installed = useSyncExternalStore(subscribeNever, () => appVersionIn(navigator.userAgent), () => null);
  return installed ? { installed, status: updateStatus(installed, ANDROID_APP_VERSION) } : null;
}

/** Fetches the APK (the app saves it to Downloads) or opens Google Play. */
export function UpdateLink({ started, onStart }: { started: boolean; onStart: () => void }) {
  return ANDROID_APP_ON_PLAY ? (
    <a className="btn btn-sm flex-none" href={ANDROID_APP_URL} onClick={onStart}><IconExternal />Update</a>
  ) : (
    <a className="btn btn-sm flex-none" href={ANDROID_APP_URL} onClick={onStart} download><IconDownload />{started ? "Download Again" : "Update"}</a>
  );
}

/** What is left to do after tapping Update: the page can't see whether the install happened. */
export function UpdateSteps() {
  return ANDROID_APP_ON_PLAY
    ? <>Tap Update in Google Play to finish.</>
    : <>When the download finishes, open the newest pocket-cards file in Downloads to install it. If a share sheet opens instead, save the file to your phone first.</>;
}

/** Quiet, dismissible "update available" line above the page content. Shows only in an outdated app. */
export function UpdateNotice({ show }: { show: boolean }) {
  const app = useAppUpdate();
  return app?.status === "outdated" ? <Notice show={show} /> : null;
}

/** Rendered on the client only (see UpdateNotice), so it may read storage while mounting. */
function Notice({ show }: { show: boolean }) {
  const [dismissed, setDismissed] = useState(() => isUpdateDismissed(ANDROID_APP_VERSION));
  const [started, setStarted] = useState(false);

  const dismiss = () => {
    rememberUpdateDismissed(ANDROID_APP_VERSION);
    setDismissed(true);
  };

  if (!show) return null;
  return (
    <AnimatePresence initial={false}>
      {!dismissed && (
        <motion.section
          aria-label="App update"
          className="no-print"
          exit={{ opacity: 0, height: 0, overflow: "hidden" }}
          transition={{ type: "spring", bounce: 0, duration: 0.35 }}
        >
          <div className="panel mb-5 flex flex-wrap items-center gap-x-3 gap-y-2.5 py-2.5 pl-4 pr-2.5">
            <p className="min-w-[150px] flex-1 text-[13.5px] leading-snug" aria-live="polite">
              {started ? <UpdateSteps /> : "A new version of the app is available."}
            </p>
            <div className="ml-auto flex flex-none items-center gap-2.5">
              <UpdateLink started={started} onStart={() => setStarted(true)} />
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={dismiss} aria-label="Dismiss update notice"><IconClose /></button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
