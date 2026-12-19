package org.yourrest.crm;

import java.util.TimeZone;

/** Actual collection and boundary policy, independent of Android/GPS/network mocks. */
public final class TrackingHoursCheck {
    private static int checks;
    private static void check(boolean condition) { checks++; if (!condition) throw new AssertionError("Tracking hours check " + checks); }
    private static long at(String value) { return RouteRules.millis(value); }
    public static void main(String[] args) {
        // Two complete weeks: Saudi Friday is excluded; Saturday/Thursday remain workdays.
        long first = at("2026-09-28T03:00:00.000Z");
        for (int day = 0; day < 14; day++) {
            long opening = first + day * 86400000L, closing = opening + 43200000L;
            boolean friday = day % 7 == 4;
            long nextOpening = opening + (day % 7 == 3 ? 2 : 1) * 86400000L;
            check(!ContinuousPolicy.inWindow(opening - 1));
            check(ContinuousPolicy.inWindow(opening) == !friday);
            check(ContinuousPolicy.inWindow(opening + 1) == !friday);
            check(ContinuousPolicy.inWindow(closing - 1) == !friday);
            check(!ContinuousPolicy.inWindow(closing));
            check(!ContinuousPolicy.inWindow(closing + 1));
            check(ContinuousPolicy.nextBoundary(opening - 1) == (friday ? nextOpening : opening));
            check(ContinuousPolicy.nextBoundary(opening) == (friday ? nextOpening : closing));
            check(ContinuousPolicy.nextBoundary(closing - 1) == (friday ? nextOpening : closing));
            check(ContinuousPolicy.nextBoundary(closing) == nextOpening);
            check(ContinuousPolicy.nextBoundary(closing + 1) == nextOpening);
            // Neither delayed off-hour callbacks nor just-before-opening cached fixes may enter storage.
            check(!ContinuousPolicy.validFix(26.43, 50.03, 10, opening - 1, opening, opening - 2));
            check(ContinuousPolicy.validFix(26.43, 50.03, 10, opening, opening, opening - 1) == !friday);
            check(ContinuousPolicy.validFix(26.43, 50.03, 10, closing - 1, closing - 1, closing - 2) == !friday);
            check(!ContinuousPolicy.validFix(26.43, 50.03, 10, closing - 1, closing, closing - 2));
            check(!ContinuousPolicy.validFix(26.43, 50.03, 10, closing, closing, closing - 1));
        }
        // A device timezone setting, daylight saving, leap year and year rollover do not shift Saudi hours.
        TimeZone original = TimeZone.getDefault();
        try {
            for (String zone : new String[] { "UTC", "Asia/Riyadh", "America/New_York", "Pacific/Auckland" }) {
                TimeZone.setDefault(TimeZone.getTimeZone(zone));
                for (String date : new String[] { "2026-03-08", "2026-11-01", "2028-02-29", "2026-12-31" }) {
                    long opening = at(date + "T03:00:00.000Z"), closing = at(date + "T15:00:00.000Z");
                    check(ContinuousPolicy.workStart(opening - 1) == opening);
                    check(ContinuousPolicy.workEnd(opening) == closing);
                    check(ContinuousPolicy.nextBoundary(closing) == opening + (date.equals("2026-12-31") ? 2 : 1) * 86400000L);
                    check(ContinuousPolicy.nextBoundary(opening) > opening);
                }
            }
        } finally { TimeZone.setDefault(original); }
        // Enrollment and replay begin no earlier than 06:00; today's outbox delay never moves capture time.
        long opening = first, noon = opening + 21600000L;
        check(ContinuousPolicy.startTime(opening, opening - 86400000L, 0) == opening);
        check(ContinuousPolicy.startTime(opening, noon, 0) == noon);
        check(ContinuousPolicy.startTime(opening, opening - 1, noon) == noon);
        check(ContinuousPolicy.inWindow(noon)); // May upload after 18:00, based on capturedAt.
        check(!ContinuousPolicy.inWindow(opening + 43200000L)); // Old 24h queue entries must be removed.
        // Saudi Friday starts while the UTC calendar still says Thursday. Phone time is irrelevant.
        check(ContinuousPolicy.isWorkday(at("2026-10-01T20:59:59.999Z")));
        check(!ContinuousPolicy.isWorkday(at("2026-10-01T21:00:00.000Z")));
        check(!ContinuousPolicy.isWorkday(at("2026-10-02T20:59:59.999Z")));
        check(ContinuousPolicy.isWorkday(at("2026-10-02T21:00:00.000Z")));
        check(ContinuousPolicy.nextBoundary(at("2026-10-01T15:00:00.000Z")) == at("2026-10-03T03:00:00.000Z"));
        check(ContinuousPolicy.nextBoundary(at("2026-10-01T21:00:00.000Z")) == at("2026-10-03T03:00:00.000Z"));
        // Queued Thursday evidence can upload on Friday: capture eligibility is distinct from now.
        check(ContinuousPolicy.inWindow(at("2026-10-01T14:59:59.000Z")));
        check(!ContinuousPolicy.inWindow(at("2026-10-02T08:00:00.000Z")));
        System.out.println("Native 06–18 Saudi policy excluding Friday: " + checks + " checks passed (no physical device verification)");
    }
}
