package org.yourrest.crm;

/** UI-thread-only WebView audio permission state. No Android dependency, so lifecycle races are testable. */
final class MicrophonePermission {
    static final String AUDIO_CAPTURE = "android.webkit.resource.AUDIO_CAPTURE";
    interface Request {
        Object identity();
        String origin();
        String[] resources();
        void grantAudio();
        void deny();
    }
    private Request pending;
    private long generation, requestGeneration;
    private boolean foreground, destroyed, permissionDialog, approvalReady;

    private boolean eligible(Request request, String topUrl) {
        String[] resources = request.resources();
        return RouteRules.trusted(request.origin()) && RouteRules.trusted(topUrl)
                && resources != null && resources.length == 1 && AUDIO_CAPTURE.equals(resources[0]);
    }
    /** Returns true only when this request needs the Android RECORD_AUDIO dialog. */
    boolean request(Request request, String topUrl, boolean alreadyAllowed) {
        if (destroyed || !foreground || pending != null || permissionDialog || !eligible(request, topUrl)) {
            request.deny();
            return false;
        }
        pending = request;
        requestGeneration = generation;
        if (alreadyAllowed) {
            finish(topUrl, true);
            return false;
        }
        permissionDialog = true;
        return true;
    }
    /** A cancelled request must not later receive either a grant or a denial. */
    void cancel(Object identity) {
        if (pending != null && pending.identity() == identity) {
            pending = null;
            approvalReady = false;
        }
        // Keep the OS dialog reserved until its result arrives; it belongs to the old request.
    }
    boolean waitingForAndroid() { return permissionDialog; }
    void permissionResult(String topUrl, boolean allowed) {
        if (!permissionDialog) return;
        permissionDialog = false;
        if (pending == null) return;
        if (!allowed || destroyed || generation != requestGeneration || !eligible(pending, topUrl)) {
            denyPending();
            return;
        }
        approvalReady = true;
        if (foreground) finish(topUrl, true);
    }
    void resume(String topUrl, boolean allowed) {
        if (destroyed) return;
        foreground = true;
        if (approvalReady) finish(topUrl, allowed);
    }
    void pause() {
        foreground = false;
        // The Android permission overlay may pause its requesting activity. Do not cancel that dialog.
        if (!permissionDialog) denyPending();
    }
    void stop() {
        foreground = false;
        denyPending();
    }
    void navigate() {
        generation++;
        denyPending();
    }
    void destroy() {
        destroyed = true;
        foreground = false;
        navigate();
    }
    private void finish(String topUrl, boolean allowed) {
        Request request = pending;
        pending = null;
        approvalReady = false;
        if (request == null) return;
        if (allowed && foreground && !destroyed && generation == requestGeneration && eligible(request, topUrl)) request.grantAudio();
        else request.deny();
    }
    private void denyPending() {
        Request request = pending;
        pending = null;
        approvalReady = false;
        if (request != null) request.deny();
    }
}
