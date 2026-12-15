import assert from "node:assert/strict";
import test from "node:test";
import {
  canStartNavigation, compassBearing, completedPath, formatDuration, headingChanged,
  locateOnRoute, nextTurn, prepareRoute, voiceCue,
} from "../src/utils/routeProgress.js";

const route = prepareRoute({
  points: [[14.65, 120.96], [14.66, 120.96], [14.66, 120.97]],
  steps: [{ index: 1, text: "Turn right" }],
});

test("absolute Android and iOS compass readings point along the top of the screen", () => {
  assert.equal(compassBearing({ absolute: true, alpha: 270 }), 90);
  assert.equal(compassBearing({ absolute: true, alpha: 90 }, 90), 0);
  assert.equal(compassBearing({ webkitCompassHeading: 90, webkitCompassAccuracy: 5 }, -90), 0);
  assert.equal(compassBearing({ webkitCompassHeading: 0 }), 0);
  assert.equal(compassBearing({ webkitCompassHeading: 340 }, 90), 70);
});

test("invalid and relative compass readings cannot override GPS", () => {
  for (const reading of [
    { alpha: 170, absolute: false }, { alpha: null, absolute: true }, { alpha: NaN, absolute: true },
    { webkitCompassHeading: 32, webkitCompassAccuracy: -1 }, { webkitCompassHeading: 20, webkitCompassAccuracy: 60 },
  ]) assert.equal(compassBearing(reading), null);
});

test("ignore compass jitter across north without losing real turns", () => {
  assert.equal(headingChanged(null, 0), true);
  assert.equal(headingChanged(359, 1), false);
  assert.equal(headingChanged(1, 359), false);
  assert.equal(headingChanged(359, 4), true);
  assert.equal(headingChanged(90, 270), true);
});

test("Start opens an approximate route while GPS improves, but rejects manual and missing routes", () => {
  const overview = { mode: "overview", route, accuracy: 50 };
  const coarse = { ...route, coarse: true };
  assert.equal(canStartNavigation({ ...overview, accuracy: 198, route: coarse }), true);
  assert.equal(canStartNavigation({ ...overview, accuracy: 51 }), true);
  assert.equal(canStartNavigation(overview), true);
  for (const change of [
    { accuracy: -1 }, { accuracy: null }, { gpsLost: true }, { loading: true },
    { route: null }, { route: { ...route, preview: true } }, { routeError: "Failed" }, { mode: "pick" },
  ]) {
    assert.equal(canStartNavigation({ ...overview, ...change }), false, JSON.stringify(change));
  }
});

test("walking uses shorter cue distances and longer trips show hours", () => {
  const cue = distance => voiceCue({ index: 1, text: "Turn left", distance }, "walk");
  assert.equal(cue(101), null);
  assert.notEqual(cue(100).key, cue(40).key);
  assert.equal(cue(12).text, "Turn left");
  assert.equal(formatDuration(4227.92), "1 hr 11 min");
  assert.equal(formatDuration(3600), "1 hr");
  assert.equal(formatDuration(473.299), "8 min");
});

test("voice cues change only at maneuver thresholds and never declare arrival from road geometry", () => {
  const cue = distance => voiceCue({ index: 1, text: "Turn right", distance });
  assert.equal(cue(301), null);
  assert.equal(cue(300).key, cue(101).key);
  assert.notEqual(cue(101).key, cue(100).key);
  assert.equal(cue(100).key, cue(26).key);
  assert.equal(cue(25).text, "Turn right");
  assert.equal(voiceCue({ index: 2, text: "Arrive at destination", distance: 20 }), null);
  assert.equal(voiceCue(nextTurn(route, route.meters.at(-1))), null);
});

test("GPS movement dims only the traveled part of a segment", () => {
  const { traveled } = locateOnRoute(route, [14.655, 120.96], 0);
  const path = completedPath(route, traveled);
  assert.equal(path.length, 2);
  assert.ok(Math.abs(path[1][0] - 14.655) < 1e-8);
  assert.equal(nextTurn(route, traveled).text, "Turn right");
  assert.deepEqual(completedPath(route, route.meters.at(-1)), route.points);
});

test("a missed turn is off route and GPS drift cannot undo progress", () => {
  const missed = locateOnRoute(route, [14.661, 120.96], route.meters[1]);
  assert.ok(missed.offset > 40);
  const drift = locateOnRoute(route, [14.6599, 120.96], missed.traveled);
  assert.equal(drift.traveled, missed.traveled);
});
