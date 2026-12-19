package org.yourrest.crm;

import java.time.Instant;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;

/** Pure continuous-location rules; no permission prompts or automatic opt-in. */
final class ContinuousPolicy {
    private static final ZoneId RIYADH = ZoneId.of("Asia/Riyadh");

    /** Work hours use Saudi time, independent of the phone's timezone, except Friday. */
    static long workStart(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate()
                .atTime(6, 0).atZone(RIYADH).toInstant().toEpochMilli();
    }
    static long workEnd(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate()
                .atTime(18, 0).atZone(RIYADH).toInstant().toEpochMilli();
    }
    static boolean inWindow(long epochMs) {
        return isWorkday(epochMs) && epochMs >= workStart(epochMs) && epochMs < workEnd(epochMs);
    }
    static boolean isWorkday(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).getDayOfWeek() != DayOfWeek.FRIDAY;
    }
    /** Strictly future next opening/closing boundary; no zero-delay restart loop. */
    static long nextBoundary(long epochMs) {
        if (isWorkday(epochMs) && epochMs < workStart(epochMs)) return workStart(epochMs);
        if (inWindow(epochMs)) return workEnd(epochMs);
        LocalDate next = Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate().plusDays(1);
        while (next.getDayOfWeek() == DayOfWeek.FRIDAY) next = next.plusDays(1);
        return next.atTime(6, 0).atZone(RIYADH).toInstant().toEpochMilli();
    }

    /** Stored enrollment never overrides the user's stop, consent, or current OS grants. */
    static boolean canResume(boolean enrolled, boolean consented, boolean precise,
                             boolean background, boolean notifications, boolean userStopped) {
        return enrolled && consented && precise && background && notifications && !userStopped;
    }

    static String date(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate().toString();
    }

    /** Inclusive beginning of the captured sample's Saudi calendar day. */
    static long dayStart(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate()
                .atStartOfDay(RIYADH).toInstant().toEpochMilli();
    }

    /** Exclusive boundary: a fix exactly at this instant belongs to the next day. */
    static long dayEnd(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(RIYADH).toLocalDate().plusDays(1)
                .atStartOfDay(RIYADH).toInstant().toEpochMilli();
    }

    /** Dates are canonical yyyy-MM-dd strings; drain earlier captured dates before opening today. */
    static boolean canCreateCurrentDay(String earliestQueuedDate, String today) {
        return earliestQueuedDate == null || earliestQueuedDate.compareTo(today) >= 0;
    }

    /** Never reopen an interval before enrollment or before the previous interval ended. */
    static long startTime(long midnight, long enrolledServerAt, long priorEndedAt) {
        return Math.max(midnight, Math.max(enrolledServerAt, priorEndedAt));
    }

    /** A previous day's selected visit must never acquire a later day's background points. */
    static String stopIdAt(String stopId, long selectedAt, long capturedAt) {
        if (!RouteRules.identifier(stopId) || selectedAt <= 0 || capturedAt < selectedAt
                || !date(selectedAt).equals(date(capturedAt))) return null;
        return stopId;
    }

    /** Reuse the audited fix boundary; queued upload time must not replace callback time. */
    static boolean validFix(double latitude, double longitude, float accuracy,
                            long capturedAt, long callbackAt, long lastCapturedAt) {
        return inWindow(capturedAt) && inWindow(callbackAt) && RouteRules.validFix(latitude, longitude, accuracy,
                capturedAt, callbackAt, lastCapturedAt);
    }

    private ContinuousPolicy() { }
}
