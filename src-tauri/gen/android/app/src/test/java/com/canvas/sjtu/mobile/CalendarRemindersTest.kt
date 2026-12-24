package com.canvas.sjtu.mobile

import org.junit.Assert.assertEquals
import org.junit.Test

class CalendarRemindersTest {
    private val now=1_790_000_000_000L

    @Test fun selectsOnlyUpcomingTimedEventsWithinEightDays() {
        val hash="abc123"
        val events=listOf(
            CalendarEventWindow("all-day",true,now+3_600_000L),
            CalendarEventWindow("past",false,now),
            CalendarEventWindow("soon",false,now+60_000L),
            CalendarEventWindow("too-far",false,now+8L*86400000+1L),
            CalendarEventWindow("edge",false,now+8L*86400000),
        )
        assertEquals(
            linkedSetOf(
                calendarReminderKey(hash,"soon",now+60_000L),
                calendarReminderKey(hash,"edge",now+8L*86400000),
            ),
            selectCalendarReminderKeys(hash,events,now),
        )
    }

    @Test fun notificationTimeUsesShanghaiZone() {
        assertEquals("23:59",calendarTimeLabel(canvasDueMillis("2026-10-01T15:59:00Z")!!))
    }
}
