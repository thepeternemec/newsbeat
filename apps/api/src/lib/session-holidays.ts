/**
 * The days US equities do not trade, as NYSE Group schedules them.
 *
 * Source: https://www.nyse.com/markets/hours-calendars — the 2027 column of the
 * NYSE Group holiday calendar. Only the ten full-day closures are listed: the
 * exchange still trades on an early-close day, so those are not here.
 *
 * The dates are New York calendar dates, the day the exchange observes, not the
 * UTC date of the timestamp that asks.
 */
export const NYSE_CLOSURES_2027: ReadonlySet<string> = new Set([
  "2027-01-01", // New Year's Day
  "2027-01-18", // Martin Luther King, Jr. Day
  "2027-02-15", // Washington's Birthday
  "2027-03-26", // Good Friday
  "2027-05-31", // Memorial Day
  "2027-06-18", // Juneteenth National Independence Day, observed
  "2027-07-05", // Independence Day, observed
  "2027-09-06", // Labor Day
  "2027-11-25", // Thanksgiving Day
  "2027-12-24", // Christmas Day, observed
]);

const NEW_YORK_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The year, month and day it is in New York, as `2027-01-01`. */
export function newYorkDate(now: number): string {
  const parts = NEW_YORK_DATE.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Whether the exchange is closed all day on the New York date of this moment. */
export function closedForHoliday(now: number): boolean {
  return NYSE_CLOSURES_2027.has(newYorkDate(now));
}
