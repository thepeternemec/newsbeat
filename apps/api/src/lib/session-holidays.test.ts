import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionMinute } from "./early-prices.js";
import { newYorkDate, NYSE_CLOSURES_2027 } from "./session-holidays.js";

/** 15:00 UTC is 10:00 in New York in winter and 11:00 in summer: inside the session. */
const at = (iso: string) => Date.parse(iso);

test("the ten scheduled 2027 closures are not a session, whatever the clock says", () => {
  assert.equal(NYSE_CLOSURES_2027.size, 10);
  for (const date of NYSE_CLOSURES_2027) {
    assert.equal(newYorkDate(at(`${date}T15:00:00Z`)), date);
    assert.equal(sessionMinute(at(`${date}T15:00:00Z`)), -1, date);
  }
});

test("the open days around them keep their session minute", () => {
  // the issue's table, both sides of the New Year and the Independence Day closures
  assert.equal(sessionMinute(at("2027-01-01T15:00:00Z")), -1);
  assert.equal(sessionMinute(at("2027-01-04T15:00:00Z")), 30);
  assert.equal(sessionMinute(at("2027-07-05T14:00:00Z")), -1);
  assert.equal(sessionMinute(at("2027-07-06T14:00:00Z")), 30);

  // the day before an observed closure is an ordinary trading day, at 10:00 local
  assert.equal(sessionMinute(at("2027-06-17T14:00:00Z")), 30);
  assert.equal(sessionMinute(at("2027-12-23T15:00:00Z")), 30);
});

test("regular hours, weekends and other years are unchanged", () => {
  // before the open, after the close, and the weekend check that was already there
  assert.equal(sessionMinute(at("2027-01-04T13:00:00Z")), -1);
  assert.equal(sessionMinute(at("2027-01-04T21:30:00Z")), -1);
  assert.equal(sessionMinute(at("2027-01-09T15:00:00Z")), -1);
  // a 2027 list says nothing about 2028: July 4 2028 is a Tuesday the exchange trades
  assert.equal(sessionMinute(at("2028-07-04T15:00:00Z")), 90);
});
