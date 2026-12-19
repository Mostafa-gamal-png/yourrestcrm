package org.yourrest.crm;

/** Permission prompt and navigation races; no Android microphone/device claim. */
public final class MicrophonePermissionCheck {
    private static final String CRM = "https://crm.yourrest.org/";
    private static final String AUDIO = MicrophonePermission.AUDIO_CAPTURE;
    private static int checks;
    private static void check(boolean condition) { checks++; if (!condition) throw new AssertionError("Microphone check " + checks); }
    private static final class FakeRequest implements MicrophonePermission.Request {
        String origin = CRM;
        String[] resources = { AUDIO };
        int grants, denials;
        public Object identity() { return this; }
        public String origin() { return origin; }
        public String[] resources() { return resources; }
        public void grantAudio() { grants++; }
        public void deny() { denials++; }
        void untouched() { check(grants == 0 && denials == 0); }
        void granted() { check(grants == 1 && denials == 0); }
        void denied() { check(grants == 0 && denials == 1); }
    }
    private static MicrophonePermission foreground() {
        MicrophonePermission policy = new MicrophonePermission();
        policy.resume(CRM, false);
        return policy;
    }
    public static void main(String[] args) {
        // Existing system permission does not bypass the WebView origin/resource boundary.
        MicrophonePermission policy = foreground();
        FakeRequest request = new FakeRequest();
        check(!policy.request(request, CRM, true)); request.granted();
        String[] origins = { "http://crm.yourrest.org", "https://crm.yourrest.org.evil.test", "https://evil.test", "https://user@crm.yourrest.org", "https://crm.yourrest.org:444", "https://crm.other-company.example", "file:///private", null };
        for (String origin : origins) {
            request = new FakeRequest(); request.origin = origin;
            check(!policy.request(request, CRM, true)); request.denied();
            request = new FakeRequest();
            check(!policy.request(request, origin, true)); request.denied();
        }
        String[][] invalidResources = { null, {}, {"android.webkit.resource.VIDEO_CAPTURE"}, {AUDIO, "android.webkit.resource.VIDEO_CAPTURE"}, {AUDIO, "future.permission"}, {AUDIO, AUDIO}, {null} };
        for (String[] resources : invalidResources) {
            request = new FakeRequest(); request.resources = resources;
            check(!policy.request(request, CRM, true)); request.denied();
        }
        request = new FakeRequest(); request.origin = "https://crm.yourrest.org:443";
        check(!policy.request(request, CRM + "projects", true)); request.granted();

        // First use: the system dialog can pause Activity; an early callback must wait for onResume.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); check(policy.waitingForAndroid());
        policy.pause(); request.untouched();
        policy.permissionResult(CRM, true); request.untouched(); check(!policy.waitingForAndroid());
        policy.resume(CRM, true); request.granted();
        policy.permissionResult(CRM, true); policy.resume(CRM, true); request.granted();

        // Reverse callback ordering is also valid: onResume may precede the permission result.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.pause(); policy.resume(CRM, true); request.untouched();
        policy.permissionResult(CRM, true); request.granted();

        // Denial/cancelled OS sheet resolves exactly once; a later retry gets its own dialog.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.permissionResult(CRM, false); request.denied();
        FakeRequest retry = new FakeRequest(); check(policy.request(retry, CRM, false));
        policy.permissionResult(CRM, true); retry.granted(); request.denied();

        // A cancelled WebView request must never be granted, even if Android approves afterwards.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.cancel(request); request.untouched();
        retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.denied();
        check(policy.waitingForAndroid()); policy.permissionResult(CRM, true); request.untouched();
        retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.granted();

        // A second concurrent request is denied, and its cancellation cannot cancel the first.
        policy = foreground(); request = new FakeRequest(); retry = new FakeRequest();
        check(policy.request(request, CRM, false)); check(!policy.request(retry, CRM, false)); retry.denied();
        policy.cancel(retry); policy.permissionResult(CRM, true); request.granted();

        // Navigation within the same origin still invalidates the old document's pending request.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.navigate(); request.denied();
        retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.denied();
        policy.permissionResult(CRM, true); request.denied();
        retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.granted();

        // Backgrounding beyond the permission overlay cancels; returning cannot revive it.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.pause(); policy.stop(); request.denied();
        policy.permissionResult(CRM, true); policy.resume(CRM, true); request.denied();
        policy.pause(); retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.denied();

        // Approval deferred during the prompt is lost on any later navigation or background event.
        for (int event = 0; event < 3; event++) {
            policy = foreground(); request = new FakeRequest();
            check(policy.request(request, CRM, false)); policy.pause(); policy.permissionResult(CRM, true);
            if (event == 0) policy.navigate(); else if (event == 1) policy.stop(); else policy.pause();
            policy.resume(CRM, true); request.denied();
        }

        // Revalidate both origins/resources and actual system permission immediately before grant.
        for (int changed = 0; changed < 4; changed++) {
            policy = foreground(); request = new FakeRequest();
            check(policy.request(request, CRM, false)); policy.pause(); policy.permissionResult(CRM, true);
            if (changed == 0) request.origin = "https://evil.test";
            if (changed == 1) request.resources = new String[] {AUDIO, "future.permission"};
            policy.resume(changed == 2 ? "https://evil.test" : CRM, changed != 3); request.denied();
        }
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.permissionResult("https://evil.test", true); request.denied();

        // Activity recreation cannot hand a stale permission to the next WebView.
        policy = foreground(); request = new FakeRequest();
        check(policy.request(request, CRM, false)); policy.destroy(); request.denied();
        policy.permissionResult(CRM, true); policy.resume(CRM, true); request.denied();
        retry = new FakeRequest(); check(!policy.request(retry, CRM, true)); retry.denied();
        policy = new MicrophonePermission(); request = new FakeRequest();
        check(!policy.request(request, CRM, true)); request.denied();
        System.out.println("Microphone permission lifecycle: " + checks + " checks passed (device recording not tested)");
    }
}
