# GSCO CRM Android 1.4.5 (versionCode 12)

## Phone notices while the application is closed (owner 2026-12-26)
`PhoneNotices` reads `GET /api/crm/phone-notices`: one feed whose titles and sentences the server writes, so a later kind of notice needs no new application. It is read on every resume, with the representative's running tracking service, and by the same background job as the complaint alerts (`AlertCheckJob`, about every 15 minutes, network needed, inside the work window). Each notice has its own `id` (it holds the day): it alerts once, stays until opened or dismissed, and is taken down when the server no longer lists it; signing out removes them all. The channel is of its own, so a member can silence these notices alone in the phone's settings. The rules are pure (`PhoneNoticeRules`, JVM check `PhoneNoticeRulesCheck`, run by `tests/security-native-phone-notices.py`); a site without the route (404) leaves the phone as it is.

## 1.4.5: phone alerts for waiting service requests
`ServiceAlerts` polls `GET /api/crm/service-queue-alerts` (owner's section 10) on every resume and, for a representative whose tracking service runs, every ten minutes inside the 06:00–18:00 Riyadh window: one notification per request that waits for the member (approval, assignment, delegation or first contact), renewed when the request is handed over again, removed when it is opened on the web, leaves the feed, or the session ends. Tapping opens `/?service_request=<id>`. Pure rules in `ServiceAlertRules`, strict feed shape in `ServiceAlertFeed`, fixed-origin transport in `ServiceAlertsApi`; a muted `service-requests` channel counts in readiness. Details: `source/docs/ANDROID-SERVICE-ALERTS-1.4.5.md`. Tests: `ServiceAlertRulesCheck` (JVM) and `tests/security-native-service-alerts.py`.

## Toward 1.4.5: unit tests for the four previously uncovered classes
`RouteResumeReceiver` now delegates its decision to the pure `ResumeRules` (JVM check `ResumeRulesCheck`), and `NativeUpdater` parses manifests through the pure `UpdateManifest` (native-source test `tests/security-native-update-manifest.py`); the receiver wiring and its manifest filter are covered by `tests/security-native-resume-receiver.py`. `CameraCaptureProvider` and `UpdateApkProvider` are executed unchanged against an isolated Android boundary (`tests/security-native-content-providers.py`). No behaviour changes; details and the mutation list are in `docs/ANDROID-UNIT-TESTS-1.4.5.md`. The JVM runner now reports 10 suites (1297 assertions).

## 1.4.4: nearby-project reminder rules

Only the proximity reminder policy and its notification change; the tracking window (06:00–18:00 Asia/Riyadh, no Friday), the accuracy rule (a fix with accuracy above 75 m is ignored; entry and exit are accuracy-aware), the own-projects-only catalog served by the web release, the server re-check before each reminder, and the tap-opens-the-project behaviour are unchanged.

| Rule | 1.4.3 | 1.4.4 |
| --- | --- | --- |
| Enter the circle (`ENTER_METRES`) | 300 m | 500 m |
| Leave the circle (`EXIT_METRES`) | 500 m | 800 m |
| Reminder frequency | once per project per day | on every new entry after a certain exit |
| Reminders per day (`MAX_PER_DAY`) | 10 | 30 |
| Debounce / gap between any two reminders | 15 s / 120 s | unchanged |
| Notification | title `مشروع مفتوح قريب منك`, text = project name | title unchanged, text `أنت على بعد 420 م من مشروع <name>` (rounded metres to the project, at the moment of the reminder), followed by ` ولديه متابعة اليوم` when the catalog row has `followupDue: true` |

A "new entry" is a confirmed fix inside 500 m (two fixes at least 15 s apart, accuracy-adjusted) after a **certain exit**: a fix whose distance minus its accuracy is at least 800 m. Staying inside, moving between 500 m and 800 m, a fix too inaccurate to prove an exit, a GPS gap, and a process restart while still inside never repeat the reminder; the per-project marker is persisted with the existing account-scoped rate-limit record, and cleared (and persisted) on a certain exit. When the 120 s gap since the previous reminder has not passed yet, the reminder of a new entry fires as soon as it has, if the person is still inside. A new Android day starts fresh. A new reminder replaces one of the same project that is still showing and alerts again (`setOnlyAlertOnce(false)`).

**`followupDue`** (web release 2.13.18 r3): every catalog row may carry the optional boolean `followupDue` (the representative has a follow-up on the project that is due today or overdue, mirroring the workspace «متابعات اليوم» rule). `ProjectProximity.accept` reads it with `ProximityRules.followupDue(Object)`: only a JSON boolean `true` counts; an absent field, `null`, a string (`"true"`), a number or an object is `false`. The flag is reminder text only: it does not add, remove or reorder candidates, change the 500 m entry, the 800 m exit, the cooldown or the daily cap, and the title and the distance text are unchanged. It is the catalog fetched immediately before the reminder that decides the text. An older server that does not send the field simply never appends the suffix.

Verification: `ProximityRulesCheck` grows from 106 to 262 JVM checks (constants, geometry, entry/exit/hysteresis, repeated entries, restart persistence, accuracy and gap cases, cooldown and daily cap, message text and rounding, the `followupDue` text and parser). The source-contract tests that compile the real `ProjectProximity` against Android stand-ins now run 439 (`security-native-proximity-pending`, which also reads the posted notification text for every `followupDue` shape) and 125 (`security-proximity-auth-recovery`) checks; their stand-ins gained `SharedPreferences.Editor.apply()`, and the daily-cap fixture follows `MAX_PER_DAY`. Mutations of the rules (no re-arm on exit, 300 m entry, 500 m exit, cap 10, no cooldown, truncated metres, re-arm on a GPS gap, 5 s debounce) each fail the check, and so do seven mutations of the follow-up text (suffix without its leading space, always appended, string or number accepted as true, flag not parsed, flag ignored in the notification, a typo in the suffix). These are JVM checks of the policy; notification delivery, the 15 s location cadence and background behaviour still require a physical phone.


## Required permission setup (1.4.3)

The current native bridge reports a fresh, read-only readiness snapshot for precise location, background location, device location services, app and route/proximity notification channels, and the existing saved tracking consent. Web release 2.13.11 uses this snapshot for a representative-only Android setup gate. Business forms remain mounted while blocked, and saved offline records retain their usual synchronization path. Desktop/browser and management accounts are outside this native gate.

Permission dialogs open only after an explicit setup action. Granted permissions and saved consent are reused; resuming or polling only rereads their actual state. Android may revoke permissions or restart the process following a precision change, so a permanent one-time grant cannot be promised. Camera, microphone and battery exemptions are not prerequisites for this gate. Existing 06:00–18:00 Riyadh tracking hours excluding Friday remain unchanged.

Publish the verified, originally signed 1.4.3/code10 APK through the existing publisher before deploying the web gate. Old APKs must retain an available update path; a download or installer launch is never treated as a completed installation. Runtime permission dialogs, installation in place, WebView drafts after an OS process restart, and real background GPS behavior still require a physical-device acceptance test.

Native Android 8+ container for `https://crm.yourrest.org`, targeting API 35. The reviewed 2.13.7 server already supports its tracking and updater endpoints: publish this APK before web 2.13.11. This updates the existing GSCO Android app in place using package `org.yourrest.crm` and the original GSCO signing identity. It contains no reference CRM data or signing material.

## 1.4.1: retain pending route data after authentication loss

This release includes the audited SYNC-02 fix for both continuous and legacy route trackers. An HTTP 401 or 403 pauses collection and preserves unsynchronized points, their original capture IDs, and their account ownership. A retry must pass the existing same-account authorization check; a different account cannot upload another representative's pending points. Delayed service callbacks cannot restart collection after authorization loss. The updater does not clear sessions, permissions, or local storage.

The original GSCO signing certificate is required. Publish the verified APK first, then atomically announce versionCode 10 through the existing update catalog. Pure JVM checks exercise the tracker code with isolated Android, storage, and HTTP boundaries; installation, real SQLite persistence, GPS, and WebView session continuity still require a physical phone.

## In-app updates

**1.4.6 (code 13):** `PackageManager.getPackageArchiveInfo` is asked for `GET_SIGNING_CERTIFICATES | GET_SIGNATURES` from API 28 and the legacy `signatures` array is the fallback, because Android 9 and 10 (the users' Huawei tablets) only collect an archive's certificates through the legacy flag; the refusal dialog now names the concrete reason (`UpdateRules.failureReason`). See `docs/ANDROID-UPDATER-1.4.6-AR.md`.

The updated web interface is the one-time bootstrap for Android versions that do not yet implement updating. Those versions still load the same website and see the server's nonblocking release notice after their next normal page load. `GSCOCRM-Android/1` is retained solely as a container/capability marker: **1 is not an installed version**. An unknown installed version is labelled unknown rather than assumed outdated. Neither the native updater nor the web notice reloads an active form.

From Android 1.3.0 onward, actual package information comes from Android `PackageManager`. `window.__gscoUpdate` exposes promise methods `getAppVersion()`, `getUpdateState()`, `checkForUpdate()`, `requestUpdate()`, `cancelUpdate()` and `deferUpdate(versionCode)`. Each delegates through the existing origin-checked, nonce-gated native bridge. `getAppVersion()` returns `{packageName,versionName,versionCode,updateProtocol:1}`. Update-state changes emit `gsco:update-state` with `{status,installed,release,progress,bytesDownloaded,error,deferredUntil}`. The updater never returns authentication material.

Automatic checks run at open/resume no more than once per six hours, or after fifteen minutes following a failed check. They only emit state for the nonblocking web notice. They never open a dialog, launch an installer or refresh the page. Later defers the same release for 24 hours; a higher version is not hidden by the previous deferral. An explicit Update Now always fetches fresh metadata, ignoring that automatic cooldown, before deciding what to download. This prevents a newly announced server release from being missed because of stale native metadata.

The public manifest is `https://crm.yourrest.org/downloads/android-release.json`, with schema version 1 and fields `packageName`, `versionName`, `versionCode`, `apkUrl`, `sizeBytes`, `sha256`, `certificateSha256`, `releaseNotes` and `publishedAt`. APK URLs must have exactly the same HTTPS origin and the immutable path `/downloads/gsco-crm-android-v<versionName>-<versionCode>.apk`. Redirects, query strings, fragments, encoded/traversing paths, changed package and changed signing identity are rejected. The expected GSCO certificate is `1d49b33c2c3039c1c7f3849d91a7890e81616211df9a4958dc470584acc1ff50`. Metadata and APK requests do not forward WebView cookies or tokens.

User-initiated downloads show progress and allow cancellation/retry. The stream is bounded to its declared byte count, capped at 128 MiB, checks SHA-256 and checks free space before writing. Interrupted partial files are deleted; process-lost partials are cleaned on the next launch. A corrupt cached update is discarded and can be downloaded again. Before installation, Android parses and verifies the APK signing data through `getPackageArchiveInfo` with signature flags; package name, embedded version, file size, SHA-256, pinned certificate and the installed app's actual current signer must all agree. Multiple/different signers are rejected. The file is exposed only through a nonexported, read-only URI-granted provider in an updater-only directory.

Android's per-source install permission and normal installer confirmation are required. Declining either preserves a retry path. Closing a pending verification cancels its installer launch, and finishing a download in the background does not open an installer over another app. Installation success is confirmed only by the next actual installed package version, never by a download, button click or installer result code. The updater writes only its dedicated preferences and APK directory: it does not clear cookies, browser storage, authentication, permissions, route databases or pending points. Android replacing the same signed package retains those stores; hardware verification remains required.

There is no silent installation, closed-app update push notification, APK auto-download or promise to bypass Android install policy. The web bootstrap may use the external browser for the first APK upgrade because earlier containers lack this native updater.

### Physical-device acceptance still required

1. On a signed 1.2.2/code5 phone, save test data and queue valid working-hour route points offline. Open the new website normally and verify the unknown-version notice, preserved form values and legacy download route.
2. Install 1.3.0/code6 over that same package without uninstalling or clearing data. Confirm real reported version 6, no update-available notice for code6, same account/session, microphone/location permissions, records and unchanged pending point IDs; reconnect and verify their normal acknowledgement.
3. On a test server/account publish a higher version with the original certificate. Confirm notice/summary, Later, no modal during an unfinished form, immediate explicit refresh despite a recent automatic check, and visible download progress.
4. Disconnect Wi-Fi during download, cancel, retry, simulate low space and reject unknown-source permission. Verify no false success and a working retry. Approve permission, decline the Android installer, retry and accept. Only reopening with the new actual version may show success.
5. Attempt wrong-size/hash/package/signer APKs and cross-origin redirects. The updater must reject them before an installer opens. Test a killed process mid-download and while the installer is open, then reopen.

The JVM checks execute the actual release validator and streaming code, including identity/signature-set/hash mismatch, redirects by URL policy, defer/cooldown, cancellation, truncation, overrun, failed writes, failed reads and a succeeding retry. They do **not** simulate Android's package parser, permission screens, installer, activity restoration, OEM limits or hardware session persistence.

## Project camera capture

Version1.2.2 honors the web photo field's capture hint. `Take photo` delegates to the installed camera application through `ACTION_IMAGE_CAPTURE`, with `EXTRA_OUTPUT` and URI-granted `ClipData` for a full-resolution JPEG. Existing images use the document picker; project image fields filter to images, while ERP/quotation file inputs retain their document formats.

A nonexported provider exposes only registered random JPEG files in a dedicated private cache directory. It validates the exact content authority/path and canonical filename, never exposes arbitrary app files, and disables further writes and revokes camera grants when capture returns. No CAMERA permission or broad storage/photo access is added. The original microphone fix remains included.

A successful camera can return `RESULT_OK` with a null result Intent; the app reads only its designated output file and ignores thumbnails or arbitrary returned URIs. Empty/invalid captures and cancellation return no new image and preserve the web form. The existing web upload byte/pixel/format limits remain in force. Large camera images may be rejected by that validation rather than silently resized.

A chooser request has a unique code and originating document token. Navigation, logout and activity destruction cancel pending requests and clean private images; stale results cannot resolve a new chooser. Permission dialogs and file selection cannot overlap. Successful images remain available for WebView to read while the document is alive. Process death does not promise restoration of an in-progress camera or unsaved web form; reopen and retake if interrupted.

The OSS build expands the provider's applicationId authority exactly as Gradle does. Verify the packaged authority equals `org.yourrest.crm.camera`, provider is nonexported with URI grants, and no broad camera/storage permissions are added. Signing identity is unchanged.

Physical-device acceptance: capture and accept a picture, cancel and retry, choose existing images, confirm the preview and save/reopen the project; repeat with camera absence, back/navigation and app interruption. Also test microphone permission and dictation. These are not replaced by local JVM/build checks.

## Microphone permission fix

Version1.2.1 declares `RECORD_AUDIO` and handles WebView audio permission requests. The previous Android package lacked both, so the host denied voice input before recognition could begin. This fixes a confirmed native blocker; the screenshot alone does not establish the state of the phone's speech provider.

Microphone permission is requested when the CRM voice control starts dictation, not at launch or as part of location setup. The host grants only `RESOURCE_AUDIO_CAPTURE`, and only for the trusted HTTPS GSCO origin while its current page is foreground. Camera, mixed/unknown resources and other origins are denied. Android11+ speech-service discovery is declared through the `android.speech.RecognitionService` query.

Pending requests are bound to the current document generation. The requesting Android permission overlay may pause the activity; approval is deferred until resume. Navigation, cancellation, stopping and destruction invalidate pending requests. The old system-dialog slot remains reserved until its callback, preventing a late approval from authorizing a new request. Microphone and location setup do not open overlapping permission prompts.

The existing web dictation lifecycle remains unchanged: hidden page, pagehide, form submit, unmount, manual edits and changing fields cancel recognition and preserve visible text. The native permission controller manages pending permission; it does not revoke an already-granted WebView capture object. There is no microphone foreground service, audio-file recorder or background dictation feature. Device speech recognition may require an installed provider and network connection.

Physical-device acceptance remains: update the existing signed APK in place, open a voice field, allow microphone access, dictate Arabic/English, stop and verify text appears once; repeat with denial, a different field, app backgrounding, navigation and revoked permission. No physical microphone was available during build verification.

## Representative daily schedule

The authenticated representative activates tracking through the visible setup button. `prepare({continuous:true})` explains that location, movement and stops are collected **only from 06:00 inclusive until 18:00 exclusive, every day except Friday, in Asia/Riyadh**, even with the screen locked or another app open. The phone's timezone does not change these hours. It requests precise location and notifications, then separately explains Android's **Allow all the time** location permission. That permission supports background operation; it does not authorize collection outside the stated schedule. Existing explicit consent remains valid for this narrower schedule. Earlier visit-only consent does not enroll a representative automatically.

`enroll({memberId})` verifies the signed-in server member, representative role, authorization scope and device before persisting enrollment. No selected customer is required. Enrollment is also possible outside working hours: the visible foreground service waits, all GPS/network listeners are removed, and state reports `enrolled:true`, `tracking:false`, `scheduleWaiting:true`. At 18:00 provider listeners are removed, and Thursday evening waits until Saturday 06:00; both callback time and the original fix timestamp are independently checked, so a delayed callback cannot store an off-hours location. Native legacy visit/day mode observes the same schedule.

The service schedules the next opening/closing boundary with a main-thread timer and one **inexact** RTC wake alarm. The alarm only rechecks an already-running service; it never starts a foreground service from the background. It requests no exact-alarm permission. A 30-second heartbeat also rechecks the current Saudi time and permissions. The visible notification explains whether recording or waiting for 06:00. If Android delays the alarm while sleeping, opening may be delayed; callbacks remain blocked outside the allowed window regardless of timer delivery. These mechanisms do not guarantee an exact wake time on every device.

The native receiver also supports `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, clock changes and timezone changes, only with stored enrollment, explicit consent and current precise/background-location and notification permissions. These restart paths respect Android's foreground-service restrictions. The service verifies the current authenticated server session before collecting on a restart or morning reopening. If authorization cannot be checked because internet is unavailable, collection waits and retries during the allowed window. Pending valid points can still synchronize after 18:00 or on Friday; synchronization does not activate GPS. When the app becomes visible, existing authorized enrollment resumes automatically without a daily Start tap. An interrupted service that is absent at an inexact boundary is not illegally restarted: the next workday boundary remains scheduled and the status requests reopening the app.

A separate persisted `JobScheduler` job retries the private outbox when a network is available, with a 15-minute requested periodic interval (Android may delay it). It verifies the current account and grants, uses bounded HTTPS calls and stops additional batches when Android cancels the job. It never requests location, starts the collector, creates an empty current day or invents points. Enrollment installs the job; logout removes it. Authentication or permission loss and explicit user stops block job execution. Background upload also works after ordinary collector process death.

Android can suspend or stop an app, remove permissions, restrict battery use, or shut down the device. System Force stop is respected. On supported versions the next process checks `ApplicationExitInfo.REASON_USER_REQUESTED` and blocks automatic restart after an explicit stop until the user reactivates enrollment. There are no accessibility services, device-owner mechanisms, exact-alarm restart loops or force-stop bypasses. Logout disables enrollment and its scheduled wake, removes location listeners, and clears the old account's private location data before confirming completion.

## Collection and storage

During the allowed window, GPS and network updates are requested every 15 seconds with a zero-distance threshold for representative tracking. Android controls the actual cadence. Each valid callback is saved directly in private SQLite before upload, retaining its real timestamp, accuracy, UUID and customer binding. Network failure after collection starts does not leave accepted fixes only in memory.

Data is partitioned by Riyadh date with stable begin keys, a 12,000-point cap and a 48-hour replay limit. Begin times are no earlier than 06:00. Points and gap events upload chronologically in batches of at most 50. Only acknowledged sent IDs for the matching day, member and device are removed. Both outboxes remove existing queued points and gaps captured outside 06:00–18:00 or on Friday before any upload; those samples from older 24-hour versions are deliberately discarded. Valid in-window samples retain their capture times and can upload later, including overnight.

Authentication/scope failures disable collection and clear the old account's private data. Other rejected/conflicting data remains for review. Benign same-account conflicts receive at most three status-verified retries. The next Saudi day never inherits a prior day's customer binding or fabricates movement, arrival or departure. Reports show missing evidence as gaps, and scheduled overnight waiting does not invent a route.

Legacy visit-mode outbox data is filtered to the same schedule and migrated only after verifying the same representative. IDs/dates stay unchanged; valid data is copied durably before acknowledgment/removal from the old outbox. Non-representative accounts are never automatically enrolled.

## Web bridge and navigation

The user agent contains `GSCOCRM-Android/1`. The website must suppress its browser collector as soon as this marker is present. A trusted main-page load injects `window.__gscoNative.request(method,payload)` and emits `gsco:native-ready`; state changes emit `gsco:native-state` with the state as `detail`.

Methods:

- `prepare({continuous?:boolean})`: informed consent and Android permission setup only.
- `enroll({memberId})`: verify and activate/resume representative scheduled mode.
- `start({memberId,stopId})`: bind the selected authenticated customer; scheduled collection remains active between visits during 06:00–18:00.
- `status({})`, `flush({})`, `logout({})`.
- `stop({})`: legacy day mode only; rejects while continuous enrollment is active.
- `directions({memberId,stopId,latitude,longitude})`: requires a trusted foreground page, running tracking, the bound member and stop, and exact coordinates from the server's customer snapshot. Generates only the fixed Google Maps HTTPS directions URL, with the coordinate separator encoded as `%2C`.

Successful requests return `{tracking,permission,pendingCount,lastFixAt,accuracy,error,dayId,date,stopId,memberId,directionsSupported,continuousSupported,scheduledTrackingSupported,workweekTrackingSupported,trackingOpen,scheduleWaiting,trackingWindow,enrolled,backgroundPermission}`. A day ID may be null while waiting outside the schedule. `scheduledTrackingSupported:true` distinguishes scheduled tracking from older all-day versions; `workweekTrackingSupported:true` identifies the Friday exclusion and is required before enrollment. `trackingWindow` includes `scheduleVersion:2`, `workdays:[0,1,2,3,4,6]` and `excludedWeekdays:[5]` (Sunday=0). The website checks capability flags before invoking continuous enrollment or directions commands. A valid background `status` or `directions` request rejects with an instruction to open the app, rather than leaving the handoff unresolved.

GSCO email OTP and remembered-browser authentication are unchanged. The API uses GSCO `users.id` directly as `memberId`, and `regionScope` is the stable `all` wire marker because GSCO has no reference-CRM territory model; the server rechecks the active user, role, session version and existing GSCO project/team permissions on every request. Every native mutation also sends its expected `memberId`, so a changed cookie cannot create a day for a different account between status and begin requests. WebView authentication stays in the cookie jar. Both Sign out and Forget this browser stop native collection and clear its private outbox; Sign out preserves the GSCO remembered-browser preference, while Forget this browser revokes it through the existing server flow. Native requests obtain current HttpOnly cookies directly through `CookieManager`; cookies never enter JavaScript or the outbox. The low-level bridge requires a per-main-navigation nonce and exact trusted HTTPS page. Mixed HTTP, file URLs, SSL bypass, third-party cookies and WebView debugging are disabled. Ordinary external navigation still requires a user gesture. File uploads use Android's document picker; browser-generated blob downloads currently instruct the user to use the browser.

## Verification and builds

The code is built against the Android 35 API classes. JVM checks cover the actual rules and scheduling helpers: 49 route rules, 138 chronological-outbox checks, 27 directions checks, 137 existing continuous-policy checks, 301 Saudi workweek scheduling checks, 112 microphone lifecycle policies, 67 camera path/callback checks, 103 update policy/streaming checks and 262 proximity-reminder rules (1,196 total). These are **not** physical phone, battery, GPS, reboot, lock-screen, Maps-launch or installer acceptance tests.

Before rollout, verify on actual representative devices: first consent and permissions; collection while locked and using Maps; stationary stops; lost GPS and internet; 17:59→18:00 closure, 05:59→06:00 opening, Thursday→Friday exclusion and Saturday resumption, sleeping-phone wake, timezone change, old off-hours outbox filtering, overnight/Friday queue upload and reconnect, collector process death with pending upload job; reboot/package update; system stop; permission removal; logout/account switching; and scoped supervisor reports. OEM battery settings may affect restart reliability.

Standard build: AGP 8.9.2, Gradle 8.13, JDK 17, SDK 35. Debug builds have `.dev` appended to the package. The alternative pinned open-source build is described in `tools/README.md`; it does not auto-accept an Android SDK license. Keep the private signing key outside the source package and use the same certificate for all APK updates. A signed APK is not evidence of store review or device testing.

Run pure Java checks with JDK 17, compiling `RouteRules.java`, `OutboxDrain.java`, `ContinuousPolicy.java` and their corresponding test classes in `app/src/test/java/org/yourrest/crm`, then run `RouteRulesCheck`, `OutboxDrainCheck`, `DirectionsCheck`, `ContinuousPolicyCheck`, and `TrackingHoursCheck`. The full source compile additionally requires an Android 35 API classpath and generated Android resources.

For all current checks, use `python3 tools/run-jvm-checks.py --jdk /path/to/jdk17 --out /path/outside/source`.

## Android platform references

Reviewed 2026-10-03 against official Android documentation:

- https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start — permitted boot/package/clock restart paths; an inexact alarm is not a background foreground-service-start exemption.
- https://developer.android.com/develop/background-work/services/fgs/service-types — location-service permission and background-location prerequisite.
- https://developer.android.com/reference/android/app/Service#START_STICKY — system sticky-service restart behavior; no app promise of uninterrupted device execution.
- https://developer.android.com/develop/background-work/services/fgs/handle-user-stopping — Task Manager Stop terminates the process while jobs/alarms may still fire; `REASON_USER_REQUESTED` must remain respected.
- https://developer.android.com/reference/android/app/job/JobScheduler — system-managed, network-constrained deferred upload.
- https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls() — user-controlled package installation permission.
- https://developer.android.com/reference/android/content/pm/PackageManager#getPackageArchiveInfo(java.lang.String,int) — APK archive information and signing flags.
- https://android.googlesource.com/platform/frameworks/base/+/4be0bf277e19be48f68bb50904ecbd9e872c751e/core/java/android/content/pm/PackageManager.java — archive parsing calls certificate collection with verification enabled (`skipVerify=false`); reviewed 2026-10-04.
