// Run: node assets/tests/raid-resets.test.cjs
// Tests the actual raid reset data and functions from naxx-countdowns.js.
// No network calls, packages, or changes to the server database.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "naxx-countdowns.js"), "utf8");
const scheduleSource = source.match(/^  var schedule = \{[\s\S]*?^  \};/m);
const resetSource = source.match(/^  function nextRaidReset\(raid, now\) \{[\s\S]*?^  \}/m);
const remainingSource = source.match(/^  function raidRemainingText\(date, now\) \{[\s\S]*?^  \}/m);
assert.ok(scheduleSource && resetSource && remainingSource,
  "Expected data/functions are missing from the published countdown source");

const moduleText = [
  scheduleSource[0], "function pad(number){return String(number).padStart(2,'0');}",
  resetSource[0], remainingSource[0],
  "({raids:schedule.raids,nextRaidReset,raidRemainingText})"
].join("\n");
const { raids, nextRaidReset, raidRemainingText } = vm.runInNewContext(moduleText, {});
assert.equal(raids.length, 7, "Exactly seven Vanilla raid rows");

const byMap = (id) => {
  const raid = raids.find(r => r.mapId === id);
  assert.ok(raid, "Missing map " + id);
  return raid;
};
const days = 86400000;
const ts = epoch => new Date(epoch * 1000);
const nextEpoch = (map, now) => nextRaidReset(byMap(map), now).getTime() / 1000;

for (const map of [409,469,531,533]) {
  assert.equal(byMap(map).periodDays, 7, "7-day DBC cadence map " + map);
  assert.equal(byMap(map).resetAt, 1792123200, "Friday anchor map " + map);
}
for (const map of [309,509]) {
  assert.equal(byMap(map).periodDays, 3, "3-day DBC cadence map " + map);
  assert.equal(byMap(map).resetAt, 1791864000, "Tuesday anchor map " + map);
}
const classicOnyxia = byMap(249);
assert.equal(classicOnyxia.mode, "40", "The Vanilla encounter must display 40-player");
assert.equal(classicOnyxia.difficulty, 2, "IP uses difficulty 2 as the classic Onyxia wrapper");
assert.equal(classicOnyxia.resetAt, 1796702400, "First owner-observed SQL reset");
assert.equal(classicOnyxia.periodDays, 7,
  "Two observed scheduled resets are exactly one week apart");
assert.equal(1797307200-classicOnyxia.resetAt,7*86400,
  "Second owner-observed SQL reset is exactly seven days later");
assert.equal(byMap(533).mode, "10/25");

// Unix reset anchors do not depend on browser timezone.
assert.equal(ts(1792123200).toISOString(), "2026-10-16T04:00:00.000Z");
assert.equal(ts(1791864000).toISOString(), "2026-10-13T04:00:00.000Z");
assert.equal(ts(1796702400).toISOString(), "2026-12-08T04:00:00.000Z",
  "First confirmed SQL local 05:00 is Unix 04:00 UTC");
assert.equal(ts(1797307200).toISOString(), "2026-12-15T04:00:00.000Z",
  "Second confirmed SQL local 05:00 is Unix 04:00 UTC");

const beforeTuesday = new Date("2026-10-12T12:00:00.000Z");
assert.equal(nextEpoch(309,beforeTuesday),1791864000);
assert.equal(nextEpoch(509,beforeTuesday),1791864000);
assert.equal(nextEpoch(409,beforeTuesday),1792123200);
assert.equal(nextEpoch(249,new Date("2026-12-06T14:12:00Z")),1796702400);
assert.equal(nextEpoch(249,new Date("2026-12-08T03:59:59.999Z")),1796702400);
assert.equal(nextEpoch(249,ts(1796702400)),1797307200,
  "At the first confirmed reset, roll to the second owner-observed reset");
assert.equal(nextEpoch(249,new Date("2026-12-08T11:23:00Z")),1797307200,
  "On 8 December after 05:00 local, countdown must show 15 December");
assert.equal(nextEpoch(249,new Date("2026-12-15T03:59:59.999Z")),1797307200);
assert.equal(nextEpoch(249,ts(1797307200)),1797307200+7*86400,
  "Weekly interval continues; installed DBC recurrence is still to be verified");

// Exact reset boundary immediately advances to the following reset.
assert.equal(nextEpoch(309,ts(1791864000)),1791864000+3*86400);
assert.equal(nextEpoch(409,ts(1792123200)),1792123200+7*86400);

// Millisecond before the reset must still point to the current reset.
assert.equal(nextEpoch(309,new Date(1791864000*1000-1)),1791864000);
assert.equal(nextEpoch(409,new Date(1792123200*1000-1)),1792123200);

// Independent 3-day and 7-day rollover across multiple later cycles.
assert.equal(nextEpoch(309,new Date(1791864000*1000+10*days)),1791864000+12*86400);
assert.equal(nextEpoch(409,new Date(1792123200*1000+15*days)),1792123200+21*86400);
assert.equal(nextEpoch(249,ts(1796702400+15*86400)),1796702400+21*86400,
  "Vanilla Onyxia follows its observed weekly phase, not the Wrath Friday phase");

// Verify the owner-observed 05:00 local time is preserved in winter.
const onyxiaFormatterSrc = source.match(/^  var onyxiaServerFormatter = new Intl\.DateTimeFormat\([\s\S]*?^  \}\);/m);
const resetLabelSrc = source.match(/^  function raidResetLabel\(raid, date\) \{[\s\S]*?^  \}/m);
assert.ok(onyxiaFormatterSrc && resetLabelSrc, "Require separate Onyxia winter-time formatter");
const {raidResetLabel} = vm.runInNewContext([
  "var labelFormatter={format:()=> 'OTHER-RAID-UNCHANGED'};",
  onyxiaFormatterSrc[0],resetLabelSrc[0],
  "({raidResetLabel})"
].join("\n"),{Intl});
const onyLabel=raidResetLabel(classicOnyxia,ts(1797307200));
assert.match(onyLabel,/Tuesday,? 15 December 2026/);
assert.match(onyLabel,/05:00/, "Do not show 06:00 during December winter time");
assert.equal(raidResetLabel(byMap(409),ts(1797307200)), "OTHER-RAID-UNCHANGED",
  "Do not modify other raid label formatting");

// Leading zeroes are hidden as reset approaches; seconds stay visible.
const now = new Date("2026-10-12T04:00:00.000Z");
assert.equal(raidRemainingText(new Date(now.getTime()+86400000),now),"1d 0h 0m 00s");
assert.equal(raidRemainingText(new Date(now.getTime()+3600000),now),"1h 0m 00s");
assert.equal(raidRemainingText(new Date(now.getTime()+60000),now),"1m 00s");
assert.equal(raidRemainingText(new Date(now.getTime()+1000),now),"1s");
assert.equal(raidRemainingText(new Date(now.getTime()+10000),now),"10s");

console.log("PASS: all seven raid map IDs, Classic Onyxia difficulty 2 and confirmed next reset.");
console.log("PASS: owner-observed 8-to-15 December weekly Onyxia recurrence and boundary rollover.");
console.log("PASS: SQL anchor timestamps, server timezone, independent rollover and boundaries.");
console.log("PASS: dynamically hidden leading zero units for raid countdowns.");
