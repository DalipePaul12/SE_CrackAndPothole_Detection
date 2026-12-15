const METERS_PER_DEGREE = 111195;
export const GPS_MAX_ACCURACY = 50;

export function canStartNavigation({ mode, route, accuracy, gpsLost, loading, routeError }) {
  // An approximate fix can orient the map. Only reliable fixes advance live guidance.
  return mode === "overview" && Boolean(route) && !route.preview &&
    Number.isFinite(accuracy) && accuracy >= 0 &&
    !gpsLost && !loading && !routeError;
}

export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
}

export function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function relativeTo([lat, lng], [originLat, originLng]) {
  return [
    (lng - originLng) * METERS_PER_DEGREE * Math.cos(originLat * Math.PI / 180),
    (lat - originLat) * METERS_PER_DEGREE,
  ];
}

export function movementBearing(from, to) {
  const [east, north] = relativeTo(to, from);
  return (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
}

export function compassBearing(event, screenAngle = 0) {
  // Relative alpha has an arbitrary zero, so it cannot orient a street map.
  const { webkitCompassHeading, webkitCompassAccuracy, alpha, absolute } = event;
  if (Number.isFinite(webkitCompassHeading)) {
    if (webkitCompassHeading < 0 || webkitCompassHeading > 360 || webkitCompassAccuracy < 0 || webkitCompassAccuracy > 45) return null;
    return (webkitCompassHeading + screenAngle + 360) % 360;
  }
  if (!absolute || !Number.isFinite(alpha) || alpha < 0 || alpha > 360) return null;
  return (720 - alpha + screenAngle) % 360;
}

export function headingChanged(previous, next) {
  return previous == null || Math.abs((next - previous + 540) % 360 - 180) >= 3;
}

export function prepareRoute(route) {
  const meters = [0];
  for (let i = 1; i < route.points.length; i++) {
    meters.push(meters[i - 1] + Math.hypot(...relativeTo(route.points[i], route.points[i - 1])));
  }
  const first = meters.findIndex(distance => distance >= 3);
  const initialBearing = first < 0 ? 0 : movementBearing(route.points[0], route.points[first]);
  return { ...route, meters, initialBearing };
}

export function locateOnRoute(route, position, previous = 0) {
  let offset = Infinity;
  let traveled = previous;
  for (let i = 1; i < route.points.length; i++) {
    const [ax, ay] = relativeTo(route.points[i - 1], position);
    const [bx, by] = relativeTo(route.points[i], position);
    const dx = bx - ax, dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) continue;
    const fraction = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    const separation = Math.hypot(ax + fraction * dx, ay + fraction * dy);
    if (separation < offset) {
      offset = separation;
      traveled = route.meters[i - 1] + fraction * (route.meters[i] - route.meters[i - 1]);
    }
  }
  return { offset, traveled: Math.max(previous, traveled) };
}

export function completedPath({ points, meters }, traveled) {
  const next = meters.findIndex(distance => distance > traveled);
  if (next < 0) return points;
  if (next === 0) return [];
  const start = meters[next - 1];
  const fraction = (traveled - start) / (meters[next] - start);
  const tip = points[next - 1].map((value, axis) => value + fraction * (points[next][axis] - value));
  return [...points.slice(0, next), tip];
}

export function nextTurn(route, traveled) {
  const step = route.steps.find(({ index }) => route.meters[index] > traveled);
  return {
    index: step?.index,
    text: step?.text ?? "Continue to the report pin.",
    distance: Math.max(0, (step ? route.meters[step.index] : route.meters.at(-1)) - traveled),
  };
}

export function voiceCue(turn, travelMode) {
  if (!turn || turn.index == null || /arriv|destination/i.test(turn.text)) return null;
  const thresholds = travelMode === "walk" ? [12, 40, 100] : [25, 100, 300];
  const threshold = thresholds.find(limit => turn.distance <= limit);
  if (!threshold) return null;
  const prefix = threshold === thresholds[0] ? "" : `In ${Math.round(turn.distance / 10) * 10} meters, `;
  return { key: `${turn.index}-${threshold}`, text: prefix + turn.text };
}
