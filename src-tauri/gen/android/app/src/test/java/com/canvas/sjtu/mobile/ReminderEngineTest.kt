package com.canvas.sjtu.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReminderEngineTest {
    private val baseDue="2026-10-01T15:59:00Z"

    @Test fun studentOverrideWinsOverBaseAndSection() {
        val overrides=listOf(
            CanvasOverrideDate("10",true,"2026-10-03T15:59:00Z",emptyList(),7),
            CanvasOverrideDate("11",true,"2026-10-05T15:59:00Z",listOf("42"),null),
        )
        val dates=listOf(CanvasAllDate("1",true,true,baseDue))
        assertEquals(canvasDueMillis("2026-10-05T15:59:00Z"),effectiveCanvasDueAt(baseDue,overrides,dates,"42",setOf(7L)))
    }

    @Test fun sectionOverrideUsesMatchingAllDate() {
        val overrides=listOf(CanvasOverrideDate("10",false,null,emptyList(),7))
        val dates=listOf(
            CanvasAllDate("1",true,true,baseDue),
            CanvasAllDate("10",false,true,"2026-10-04T15:59:00Z"),
        )
        assertEquals(canvasDueMillis("2026-10-04T15:59:00Z"),effectiveCanvasDueAt(baseDue,overrides,dates,"42",setOf(7L)))
    }

    @Test fun unknownSectionReturnsNullInsteadOfGuessingBase() {
        val overrides=listOf(CanvasOverrideDate("10",true,"2026-10-04T15:59:00Z",emptyList(),7))
        val dates=listOf(CanvasAllDate("1",true,true,baseDue))
        assertNull(effectiveCanvasDueAt(baseDue,overrides,dates,"42",null))
        assertEquals(canvasDueMillis(baseDue),effectiveCanvasDueAt(baseDue,overrides,dates,"42",setOf(99L)))
    }

    @Test fun explicitNullOverrideClearsDeadline() {
        val overrides=listOf(CanvasOverrideDate("11",true,null,listOf("42"),null))
        assertEquals(NO_DEADLINE_MS,effectiveCanvasDueAt(baseDue,overrides,emptyList(),"42",null))
    }

    @Test fun studentOverrideIn2027OverridesBase2026() {
        val overrides=listOf(CanvasOverrideDate("20",true,"2027-01-10T15:59:59Z",listOf("42"),null))
        val dates=listOf(CanvasAllDate("1",true,true,baseDue))
        assertEquals(canvasDueMillis("2027-01-10T15:59:59Z"),effectiveCanvasDueAt(baseDue,overrides,dates,"42",setOf(7L)))
    }

    @Test fun usesBaseDueWhenNoOverrideMatches() {
        val dates=listOf(CanvasAllDate("1",true,true,baseDue))
        assertEquals(canvasDueMillis(baseDue),effectiveCanvasDueAt(baseDue,emptyList(),dates,"42",setOf(7L)))
        val otherSection=listOf(CanvasOverrideDate("20",true,"2026-10-05T15:59:00Z",emptyList(),99))
        assertEquals(canvasDueMillis(baseDue),effectiveCanvasDueAt(baseDue,otherSection,dates,"42",setOf(7L)))
    }

    @Test fun dueMoreThan30DaysBeforeCreatedReturnsNull() {
        val createdAt="2026-12-01T12:23:31Z"
        val wrongDue="2026-01-10T15:59:59Z"
        assertNull(effectiveCanvasDueAt(wrongDue,emptyList(),listOf(CanvasAllDate("1",true,true,wrongDue)),"42",setOf(7L),createdAt))
    }

    @Test fun deadlineUncertainOrNoDeadlineIsSkippedByReminders() {
        assertTrue(isRemindableDue(1_800_000_000_000L,false))
        assertFalse(isRemindableDue(1_800_000_000_000L,true))
        assertFalse(isRemindableDue(NO_DEADLINE_MS,false))
        assertFalse(isRemindableDue(0L,false))
    }

    @Test fun workerPreservesLocalCustomDueForUnsubmittedAssignment() {
        val customDue=1_799_769_599_000L
        val customMap=mapOf("7:442823" to customDue)

        val unsubmitted=resolveWorkerDue("7:442823",NO_DEADLINE_MS,true,submitted=false,customDueMap=customMap)
        assertEquals(customDue,unsubmitted.first)
        assertEquals(customDue,unsubmitted.second)
        assertFalse(unsubmitted.third)

        val submitted=resolveWorkerDue("7:442823",NO_DEADLINE_MS,true,submitted=true,customDueMap=customMap)
        assertEquals(NO_DEADLINE_MS,submitted.first)
        assertNull(submitted.second)
        assertTrue(submitted.third)

        val untouched=resolveWorkerDue("7:999",1_800_000_000_000L,false,submitted=false,customDueMap=customMap)
        assertEquals(1_800_000_000_000L,untouched.first)
        assertNull(untouched.second)
        assertFalse(untouched.third)
    }
}
