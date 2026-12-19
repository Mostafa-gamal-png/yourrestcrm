package org.yourrest.crm;

import java.util.Locale;
import java.util.LinkedHashSet;

/** Main-thread chooser ownership. A late Android result must never resolve a newer document's input. */
final class FileChooserSession<T> {
    interface Reply<T> { void complete(T value); }
    private Reply<T> reply;
    private String document;
    private int request = -1, sequence = 2000;
    private boolean destroyed;

    static boolean capturesImage(boolean capture, String[] accepted) {
        if (!capture) return false;
        String[] images = imageTypes(accepted);
        if (images == null) return false;
        for (String type : images) if (type.equals("image/*") || type.equals("image/jpeg")) return true;
        return false;
    }
    static String[] imageTypes(String[] accepted) {
        if (accepted == null) return null;
        LinkedHashSet<String> images = new LinkedHashSet<>();
        for (String values : accepted) {
            if (values == null) continue;
            for (String value : values.split(",")) {
                String type = value.trim().toLowerCase(Locale.ROOT);
                if (type.isEmpty()) continue;
                if (type.equals(".jpg") || type.equals(".jpeg") || type.equals("image/jpg")) type = "image/jpeg";
                if (!type.matches("image/(\\*|[a-z0-9.+-]+)")) return null;
                images.add(type);
            }
        }
        return images.isEmpty() ? null : images.toArray(new String[0]);
    }
    int begin(Reply<T> next, String topUrl, String documentKey, boolean blocked) {
        if (destroyed || active() || blocked || !RouteRules.trusted(topUrl) || documentKey == null || documentKey.isEmpty() || sequence >= 65534) {
            next.complete(null);
            return -1;
        }
        reply = next; document = documentKey; request = ++sequence;
        return request;
    }
    boolean active() { return reply != null; }
    int sequence() { return sequence; }
    void restoreSequence(int prior) { if (!active() && prior >= sequence && prior < 65535) sequence = prior; }
    boolean owns(int value) { return active() && request == value; }
    boolean matches(int value, String topUrl, String documentKey) {
        return owns(value) && RouteRules.trusted(topUrl) && document.equals(documentKey);
    }
    void finish(int value, String topUrl, String documentKey, T selected) {
        if (!owns(value)) return;
        boolean valid = matches(value, topUrl, documentKey);
        Reply<T> current = reply;
        reply = null; document = null; request = -1;
        current.complete(valid ? selected : null);
    }
    void cancel() {
        Reply<T> current = reply;
        reply = null; document = null; request = -1;
        if (current != null) current.complete(null);
    }
    void destroy() { destroyed = true; cancel(); }
}
