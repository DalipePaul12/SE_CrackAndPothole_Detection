import { useCallback, useEffect, useRef, useState } from "react";
import { Circle, CircleMarker, Marker, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { divIcon, DomEvent } from "leaflet";
import { useLocation, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { getContractorProject } from "../api/contractor";
import { getReport } from "../api/reports";
import { getReportPin } from "../utils/reportPin";
import { directionFailure } from "../utils/directionErrors";
import {
  canStartNavigation, compassBearing, completedPath, formatDistance, formatDuration, GPS_MAX_ACCURACY,
  headingChanged, locateOnRoute, movementBearing, nextTurn, prepareRoute,
} from "../utils/routeProgress";
import ReportNavigation3D from "./ReportNavigation3D";
import ContractorDirections from "./ContractorDirections";
import NavigationVoice from "./NavigationVoice";
import { useDirectionsCamera } from "./useDirectionsCamera";
import "./ReportDirectionsLayer.css";

const REROUTE_DELAY = 30_000;
const GPS_FIX_TIMEOUT = 15_000;
const reportPin = divIcon({ className: "drive-pin", iconSize: [30, 36], iconAnchor: [15, 36] });
const locationDot = divIcon({ className: "drive-dot", iconSize: [20, 20] });

function lastKnownCourse(course) {
  return course && !course.estimated ? { ...course, estimated: true } : course;
}

export default function ReportDirectionsLayer({ contractor = false, theme, onReport }) {
  const map = useMap();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const targetId = params.get("directions");
  const navigating = Boolean(targetId && /^\d+$/.test(targetId));
  useEffect(() => {
    if (navigating) return;
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, navigating]);
  if (!navigating) return null;

  const end = () => setParams((current) => {
    const next = new URLSearchParams(current);
    next.delete("directions");
    return next;
  }, { replace: true });

  return <RouteGuidance key={location.key} contractor={contractor} theme={theme} targetId={targetId}
    autoStart={location.state?.startDirections === true} end={end} onReport={onReport} />;
}

function RouteGuidance({ contractor, theme, targetId, autoStart, end, onReport }) {
  const map = useMap();
  const gpsAvailable = window.isSecureContext && Boolean(navigator.geolocation);
  const [destination, setDestination] = useState(null);
  const [report, setReport] = useState(null);
  const [travelMode, setTravelMode] = useState("drive");
  const walking = travelMode === "walk";
  const [gpsLost, setGpsLost] = useState(false);
  const [approximate, setApproximate] = useState(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [mode, setMode] = useState(!gpsAvailable ? "ready" : contractor ? "overview" : autoStart ? "live" : "ready");
  const [visible, setVisible] = useState(!document.hidden);
  const [position, setPosition] = useState(null);
  const [course, setCourse] = useState(null);
  const [compass, setCompass] = useState(null);
  const [route, setRoute] = useState(null);
  const [progress, setProgress] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState(null);
  const routeError = failure?.message;
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [wants3D, setWants3D] = useState(true);
  const [ready3D, setReady3D] = useState(false);
  const [failed3D, setFailed3D] = useState(false);
  const camera3DRef = useRef(null);
  const wants3DRef = useRef(true);
  const stopGpsRef = useRef(null);
  const originRef = useRef(null);
  const courseOrigin = useRef(null);
  const requestRef = useRef({ revision: 0, lastAttempt: null, pending: false });
  const routeRef = useRef(null);
  const progressRef = useRef(0);
  const offRouteRef = useRef(0);
  const reroutePausedRef = useRef(false);
  const controlsRef = useRef(null);
  const weak = gpsLost || gpsAccuracy > GPS_MAX_ACCURACY;
  const navigating = mode === "live" || mode === "arrived";
  const workerPosition = mode === "preview" ? null : position ?? approximate;
  const heading = compass ?? course?.bearing ?? (contractor && route ? route.initialBearing : 0);
  const tracking = mode === "live" && !route?.preview && (contractor || !weak);
  const canGuide = tracking && !route?.coarse && !weak;
  const distance = position && destination ? map.distance(position, destination) : Infinity;
  const nearby = contractor && (canGuide || mode === "arrived") && distance <= (walking ? 35 : 100);
  const camera = useDirectionsCamera({
    map, controlsRef, route, destination, position: workerPosition, heading, tracking, contractor,
    arrived: contractor && mode === "arrived",
  });

  const startNavigation = async () => {
    camera.start();
    setMode("live");
    // iOS requires the permission request to originate from the Start tap.
    try {
      await window.DeviceOrientationEvent?.requestPermission?.(true);
    } catch {
      // GPS course or an explicitly marked estimate still works without a compass.
    }
  };

  useEffect(() => {
    if (!contractor || !tracking || !visible) return;
    let previous = null;
    let pending = null;
    let timer;
    const rotate = (event) => {
      const bearing = compassBearing(event, window.screen.orientation?.angle ?? window.orientation ?? 0);
      if (bearing == null) return;
      pending = bearing;
      if (timer || !headingChanged(previous, pending)) return;
      // Coalesce fast sensor streams without dropping the last turn.
      timer = setTimeout(() => {
        timer = null;
        if (!headingChanged(previous, pending)) return;
        previous = pending;
        setCompass(pending);
      }, 80);
    };
    window.addEventListener("deviceorientationabsolute", rotate);
    window.addEventListener("deviceorientation", rotate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("deviceorientationabsolute", rotate);
      window.removeEventListener("deviceorientation", rotate);
    };
  }, [contractor, tracking, visible]);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const invalidate = useCallback(() => {
    requestRef.current.revision++;
    requestRef.current.pending = false;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPin() {
      const result = await (contractor ? getContractorProject(targetId) : getReport(targetId));
      if (cancelled) return;
      if (!result.success) {
        setMessage("The report location could not be opened.");
        return;
      }
      const target = contractor ? result.data?.report : result.data;
      const pin = getReportPin(target ?? {});
      if (!pin) {
        setMessage("No map pin saved.");
        return;
      }
      setReport(target);
      setDestination(pin);
      map.setView(pin, map.getZoom(), { animate: false });
    }
    loadPin();
    return () => { cancelled = true; invalidate(); };
  }, [contractor, invalidate, map, targetId]);

  useEffect(() => {
    const changed = () => {
      if (document.hidden) {
        stopGpsRef.current?.();
        setCompass(null);
        setCourse(lastKnownCourse);
        courseOrigin.current = null;
        if (contractor) setGpsLost(true);
        if (requestRef.current.pending && (!routeRef.current || routeRef.current.preview || routeRef.current.coarse)) {
          requestRef.current.lastAttempt = null;
          setFailure({ message: "Route calculation paused. Try again to continue.", retryable: true });
        }
        offRouteRef.current = 0;
        invalidate();
        setLoading(false);
      }
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, [contractor, invalidate]);

  useEffect(() => {
    const controls = controlsRef.current;
    DomEvent.disableClickPropagation(controls);
    DomEvent.disableScrollPropagation(controls);
    return () => DomEvent.off(controls);
  }, []);

  const requestRoute = useCallback(async (origin, preview = false, coarse = false, profile = travelMode) => {
    const request = requestRef.current;
    if (request.pending || document.hidden) return;
    if (routeRef.current?.preview === preview && routeRef.current.coarse === coarse && Date.now() - request.lastAttempt < REROUTE_DELAY) {
      setFailure({ message: "Wait a moment before retrying the route.", retryable: true });
      return;
    }
    request.pending = true;
    request.coarse = coarse;
    request.lastAttempt = Date.now();
    const revision = ++request.revision;
    setLoading(true);
    setMessage("");
    setFailure(null);
    const path = contractor ? "projects" : "reports";
    const result = await api.post(`/directions/${path}/${targetId}`, {
      latitude: origin[0], longitude: origin[1],
      ...(contractor && { mode: profile }),
    });
    if (revision !== request.revision) return;
    request.pending = false;
    setLoading(false);
    if (!result.success) {
      const problem = directionFailure(result);
      reroutePausedRef.current = result.status === 429 || !problem.retryable;
      setFailure(problem);
      return;
    }

    if (!Array.isArray(result.data?.points) || result.data.points.length < 2) {
      setFailure({ message: "Directions are temporarily unavailable.", retryable: true });
      return;
    }
    if ((result.data.mode ?? "drive") !== profile) {
      setFailure({ message: "The routing service did not return the selected travel mode.", retryable: true });
      return;
    }
    const next = prepareRoute({ ...result.data, origin, preview, coarse });
    setUpdatedAt(Date.now());
    reroutePausedRef.current = false;
    routeRef.current = next;
    progressRef.current = 0;
    offRouteRef.current = 0;
    setProgress(0);
    setRoute(next);
  }, [contractor, targetId, travelMode]);

  useEffect(() => {
    if ((mode !== "live" && mode !== "overview") || !visible || !destination || !gpsAvailable) return;
    let active = true;
    let acquired = Boolean(originRef.current);
    let watch;
    let timer;
    const deadline = performance.now() + GPS_FIX_TIMEOUT;
    const stop = () => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      if (stopGpsRef.current === stop) stopGpsRef.current = null;
    };
    const fail = (text) => {
      stop();
      invalidate();
      setLoading(false);
      setMessage(text);
      setMode("ready");
    };
    const expire = () => {
      if (!active || acquired) return;
      fail("We couldn’t get an accurate location. Try again or choose a starting point.");
    };

    stopGpsRef.current = stop;
    if (!contractor && !acquired) timer = setTimeout(expire, GPS_FIX_TIMEOUT);
    watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (!active || document.hidden) return;
      if (!contractor && !acquired && performance.now() >= deadline) {
        expire();
        return;
      }
      if (!Number.isFinite(coords.accuracy) || coords.accuracy < 0) return;
      setGpsLost(false);
      const hasCourse = Number.isFinite(coords.heading) && coords.heading >= 0 && coords.heading < 360 && coords.speed !== 0;
      if (hasCourse) setCourse({ bearing: coords.heading });
      else setCourse(lastKnownCourse);
      if (coords.accuracy > GPS_MAX_ACCURACY) {
        courseOrigin.current = null;
        offRouteRef.current = 0;
        setGpsAccuracy(Math.ceil(coords.accuracy));
        if (contractor && !acquired) {
          const point = [coords.latitude, coords.longitude];
          setApproximate(point);
          if (requestRef.current.lastAttempt == null) {
            map.fitBounds([point, destination], { padding: [36, 96], maxZoom: 17, animate: false });
            requestRoute(point, false, true);
          }
        }
        return;
      }
      if (!acquired) {
        acquired = true;
        clearTimeout(timer);
      }
      const fix = [coords.latitude, coords.longitude];
      setUpdatedAt(Date.now());
      setApproximate(null);
      setGpsAccuracy(Math.ceil(coords.accuracy));
      const previous = originRef.current;
      // Walking fixes may only be a metre apart. Accumulate movement before estimating a course.
      if (hasCourse || coords.speed === 0 || !courseOrigin.current) {
        courseOrigin.current = fix;
      } else if (map.distance(courseOrigin.current, fix) >= 3) {
        setCourse({ bearing: movementBearing(courseOrigin.current, fix), estimated: true });
        courseOrigin.current = fix;
      }
      originRef.current = fix;
      setPosition(fix);
      const arrived = contractor
        ? map.distance(fix, destination) <= 20 && coords.accuracy <= 20
        : map.distance(fix, destination) <= Math.max(15, coords.accuracy) && coords.accuracy <= 25;
      if (mode === "live" && arrived) {
        stop();
        invalidate();
        setLoading(false);
        setFailure(null);
        setMessage("You are near the report pin.");
        setMode("arrived");
        return;
      }

      const { lastAttempt } = requestRef.current;
      const activeRoute = routeRef.current;
      if (requestRef.current.coarse) {
        // A precise fix supersedes even an in-flight approximate route.
        if (reroutePausedRef.current) return;
        invalidate();
        requestRoute(fix);
        return;
      }
      if (!activeRoute || activeRoute.preview || activeRoute.coarse) {
        if (!previous) map.fitBounds([fix, destination], { padding: [36, 96], maxZoom: 17, animate: false });
        if (lastAttempt == null) requestRoute(fix);
        return;
      }
      // An overview can follow GPS updates without consuming the route or announcing turns.
      if (mode === "overview") {
        if (map.distance(fix, activeRoute.origin) > GPS_MAX_ACCURACY && !reroutePausedRef.current &&
            Date.now() - lastAttempt >= REROUTE_DELAY) requestRoute(fix);
        return;
      }
      const { offset, traveled } = locateOnRoute(activeRoute, fix, progressRef.current);
      if (offset > Math.max(walking ? 20 : 40, coords.accuracy)) {
        offRouteRef.current++;
        if (!reroutePausedRef.current && offRouteRef.current >= 2 && Date.now() - lastAttempt >= REROUTE_DELAY) {
          requestRoute(fix);
        }
      } else {
        offRouteRef.current = 0;
        progressRef.current = traveled;
        setProgress(traveled);
      }
    }, ({ code }) => {
      if (!active || document.hidden) return;
      if (code === 1) {
        fail("Allow location access in your browser and device settings, or choose a starting point for a preview.");
      } else if (contractor) {
        offRouteRef.current = 0;
        setCourse(lastKnownCourse);
        courseOrigin.current = null;
        setGpsLost(true);
      } else if (acquired) {
        fail("GPS is unavailable. Choose a starting point on the map or try GPS again.");
      }
    }, { enableHighAccuracy: true, timeout: GPS_FIX_TIMEOUT, maximumAge: 5_000 });
    if (!active) navigator.geolocation.clearWatch(watch);
    return stop;
  }, [contractor, destination, gpsAvailable, invalidate, map, mode, requestRoute, visible, walking]);

  const resetRoute = (nextMode, keepOrigin = false) => {
    stopGpsRef.current?.();
    invalidate();
    requestRef.current.lastAttempt = null;
    requestRef.current.coarse = false;
    const keepPreview = !contractor && nextMode === "live" && routeRef.current?.preview;
    if (!keepPreview) {
      camera.switchTo();
      camera3DRef.current = null;
      setReady3D(false);
      routeRef.current = null;
      setRoute(null);
    }
    progressRef.current = 0;
    offRouteRef.current = 0;
    reroutePausedRef.current = false;
    setCompass(null);
    setCourse(null);
    courseOrigin.current = null;
    if (!keepOrigin) {
      originRef.current = null;
      setPosition(null);
      setApproximate(null);
      setGpsLost(false);
      setGpsAccuracy(null);
    }
    setProgress(0);
    setLoading(false);
    setMessage("");
    setFailure(null);
    setMode(nextMode);
  };

  useMapEvents({
    dragstart: camera.pause,
    click: ({ latlng }) => {
      if (mode !== "pick") return;
      const origin = [latlng.lat, latlng.lng];
      originRef.current = origin;
      setPosition(origin);
      setMode("preview");
      requestRoute(origin, true);
    },
  });

  const fraction = route ? Math.max(0, 1 - progress / (route.meters.at(-1) || 1)) : 0;
  const rerouting = loading && mode === "live" && route && !route.preview && !route.coarse;
  const turn = route && canGuide && !rerouting && !routeError && !nearby ? nextTurn(route, progress) : null;
  const retryOrigin = position ?? approximate;
  const canRetry = failure?.retryable && retryOrigin && !offline && !loading;
  const canStart = visible && retryOrigin && canStartNavigation({
    mode, route, accuracy: gpsAccuracy, gpsLost, loading, routeError,
  });
  const preview = route?.preview || mode === "preview" || route?.coarse;
  const retryRoute = () => requestRoute(retryOrigin, mode === "preview", Boolean(approximate));
  const changeTravelMode = (profile) => {
    if (profile === travelMode) return;
    setTravelMode(profile);
    resetRoute(navigating ? "overview" : mode, true);
    if (retryOrigin) requestRoute(retryOrigin, mode === "preview", Boolean(approximate), profile);
  };
  const manualOrigin = route?.preview ? route.origin : mode === "preview" ? position : null;
  const accuracy = workerPosition && !route?.preview && (!weak || approximate) ? gpsAccuracy : null;
  const show2D = () => {
    wants3DRef.current = false;
    camera.switchTo();
    setWants3D(false);
  };
  const show3D = () => {
    wants3DRef.current = true;
    if (camera3DRef.current) camera.switchTo(camera3DRef.current);
    setFailed3D(false);
    setWants3D(true);
  };
  const endDirections = () => {
    stopGpsRef.current?.();
    invalidate();
    end();
  };
  return (
    <>
      {contractor && route && <Polyline positions={route.points} interactive={false}
        pathOptions={{ color: "#124898", weight: 10, opacity: 0.92 }} />}
      {route && <Polyline positions={route.points} className="report-route-line"
        pathOptions={{ color: contractor ? "#3190ff" : "#2877e6", weight: 6 }} interactive={false}>
        {contractor && !navigating && route.distance >= 100 && (
          <Tooltip permanent className="drive-duration" offset={[10, 0]} opacity={1}>
            {formatDuration(route.duration)}
          </Tooltip>
        )}
      </Polyline>}
      {route && progress > 0 && <Polyline positions={completedPath(route, progress)}
        pathOptions={{ color: "#94a3b8", weight: 6 }} interactive={false} />}
      {accuracy ? (
        <Circle center={workerPosition} radius={accuracy} interactive={false}
          pathOptions={{ color: "#2877e6", weight: 1, fillOpacity: 0.1 }} />
      ) : null}
      {destination && (contractor ? (
        <Marker position={destination} icon={reportPin} title="Report pin"
          eventHandlers={{ click: () => onReport(report), keydown: ({ originalEvent }) => {
            if (originalEvent.key === "Enter" || originalEvent.key === " ") onReport(report);
          } }} />
      ) : (
        <CircleMarker center={destination} radius={10} className="report-route-pin"
          pathOptions={{ color: "#fff", weight: 3, fillColor: "#d6414f", fillOpacity: 1 }}>
          <Tooltip>Report pin</Tooltip>
        </CircleMarker>
      ))}
      {manualOrigin && (
        <CircleMarker center={manualOrigin} radius={7} pathOptions={{ color: "#2877e6", weight: 3, fillColor: "#fff", fillOpacity: 1 }}>
          <Tooltip>Starting point</Tooltip>
        </CircleMarker>
      )}
      {workerPosition && contractor ? (
        <Marker position={workerPosition} interactive={false} title="Your location" icon={tracking ? divIcon({
          className: "drive-arrow", iconSize: [42, 42],
          html: `<span style="transform:rotate(${heading}deg)"></span>`,
        }) : locationDot} />
      ) : workerPosition && (
        <CircleMarker center={workerPosition} radius={8} className="report-route-location"
          pathOptions={{ color: "#fff", weight: 3, fillColor: "#2877e6", fillOpacity: 1 }}>
          <Tooltip>Your location</Tooltip>
        </CircleMarker>
      )}
      {route && (wants3D || ready3D) && (
        <ReportNavigation3D route={route} remaining={fraction} destination={destination} position={workerPosition} heading={heading}
          theme={theme} navigating={navigating} tracking={tracking} accuracy={accuracy}
          ready={ready3D && wants3D} camera={camera} onReport={() => onReport(report)}
          onReady={(next) => {
            camera3DRef.current = next;
            if (wants3DRef.current) camera.switchTo(next);
            setReady3D(true);
          }}
          onFailure={() => {
            show2D();
            camera3DRef.current = null;
            setReady3D(false);
            setFailed3D(true);
          }} />
      )}
      <section className={`report-route-overlay${route ? " report-route-overlay--active" : ""}`}
        ref={controlsRef} aria-label={walking ? "Walking directions" : "Driving directions"}>
        {contractor ? (
          <ContractorDirections
            report={report} projectId={targetId} mode={mode} route={route} navigating={navigating} turn={turn}
            walking={walking} onTravelMode={changeTravelMode}
            fraction={fraction} updatedAt={updatedAt} nearby={nearby} distance={distance}
            gpsAvailable={gpsAvailable} gpsLost={gpsLost} accuracy={gpsAccuracy}
            estimatedHeading={tracking && compass == null && (!course || course.estimated)}
            loading={loading} offline={offline} message={message} routeError={routeError}
            onStart={canStart ? startNavigation : null}
            onEnd={endDirections} onPick={() => resetRoute("pick")} onLocate={() => resetRoute("overview")}
            onRetry={canRetry ? retryRoute : null} camera={camera}
            vectorMap={ready3D && wants3D} wants3D={wants3D} failed3D={failed3D} onToggleMap={wants3D ? show2D : show3D}
          >
            {navigating && <NavigationVoice route={route} turn={turn} nearby={nearby} arrived={mode === "arrived"}
              rerouting={rerouting} active={visible && (canGuide || mode === "arrived")} />}
          </ContractorDirections>
        ) : (
          <>
            <div className="report-route-card report-route-top">
              <div className="report-route-heading">
                <strong>{preview ? "Route preview" : "Driving directions"}</strong>
                {!route && <button type="button" onClick={endDirections}>End directions</button>}
              </div>
              {!destination && !message && <p role="status">Loading report location…</p>}
              {!destination && message && <button type="button" onClick={() => window.location.reload()}>Retry</button>}
              {offline && <p role="status">Offline. New routes and map tiles may be unavailable.</p>}
              {turn && (
                <p className="report-route-turn">
                  <strong>{formatDistance(turn.distance)}</strong><span>{turn.text}</span>
                </p>
              )}
              {destination && !route && (mode === "ready" || (mode === "live" && !position)) && (
                <p>Snap2Fix sends the starting point and report pin to Geoapify to calculate the route.</p>
              )}
              {destination && !gpsAvailable && (
                <p role="status">{window.isSecureContext ? "GPS is unavailable in this browser." : "GPS requires a secure connection (HTTPS)."} Choose a starting point on the map.</p>
              )}
              {mode === "pick" && <p>Tap the map to choose your starting point.</p>}
              {destination && mode === "live" && !message && gpsLost && (
                <p role="status">GPS unavailable. Reconnecting automatically…</p>
              )}
              {destination && mode === "live" && !position && !message && !gpsLost && (
                <p role="status">{gpsAccuracy == null ? "Finding your location…" :
                  `Waiting for a more accurate GPS position (±${gpsAccuracy} m reported; ${GPS_MAX_ACCURACY} m required).`}</p>
              )}
              {weak && !gpsLost && position && mode === "live" && (
                <p role="status">Weak GPS (±{gpsAccuracy} m). Showing your last reliable position. Waiting for a better signal…</p>
              )}
              {loading && <p role="status">{rerouting ? "Recalculating route…" : "Calculating driving route…"}</p>}
              {message && <p role="status">{message}</p>}
              {mode === "ready" && !position && gpsAccuracy != null && (
                <p>Last reported accuracy: ±{gpsAccuracy} m. Live guidance requires {GPS_MAX_ACCURACY} m or better.</p>
              )}
              {routeError && <p role="alert">Routing failed. {routeError}</p>}
              {failed3D && !wants3D && <p role="status">3D unavailable. Continuing in 2D.</p>}
              {preview && route && (
                <details>
                  <summary>Driving steps</summary>
                  <ol>{route.steps.map(({ index, text }, i) => <li key={`${index}-${i}`}>{text}</li>)}</ol>
                </details>
              )}
              {destination && !route && (
                <div className="report-route-actions">
                  {mode === "ready" && gpsAvailable && (
                    <button type="button" onClick={() => resetRoute("live")}>
                      {message ? "Try again" : "Use my location"}
                    </button>
                  )}
                  {mode !== "pick" && mode !== "arrived" && (
                    <button type="button" onClick={() => resetRoute("pick")}>Choose starting point</button>
                  )}
                  {canRetry && (
                    <button type="button" onClick={retryRoute}>Retry route</button>
                  )}
                </div>
              )}
            </div>
            {route && (
              <div className="report-route-card report-route-bottom">
                {mode !== "arrived" && (
                  <p className="report-route-summary">
                    <strong>{Math.max(1, Math.ceil(route.duration * fraction / 60))} min estimated</strong>
                    <span>{formatDistance(route.distance * fraction)} remaining</span>
                  </p>
                )}
                <div className="report-route-actions">
                  {route.preview && mode !== "live" && gpsAvailable && (
                    <button type="button" onClick={() => resetRoute("live")}>Start live guidance</button>
                  )}
                  {!route.preview && mode === "ready" && (
                    <>
                      <button type="button" onClick={() => resetRoute("live")}>Try again</button>
                      <button type="button" onClick={() => resetRoute("pick")}>Choose starting point</button>
                    </>
                  )}
                  {position && canGuide && (
                    <button type="button" onClick={camera.recenter}>Recenter</button>
                  )}
                  <button type="button" onClick={camera.overview}>Route overview</button>
                  {wants3D ? (
                    <button type="button" onClick={show2D}>{ready3D ? "2D" : "Use 2D"}</button>
                  ) : (
                    <button type="button" onClick={show3D}>
                      {failed3D ? "Retry 3D" : "3D"}
                    </button>
                  )}
                  {canRetry && (
                    <button type="button" onClick={retryRoute}>Retry route</button>
                  )}
                  <button type="button" onClick={endDirections}>End directions</button>
                </div>
                <small>Powered by <a href="https://www.geoapify.com/">Geoapify</a> · Map data © OpenStreetMap contributors</small>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
