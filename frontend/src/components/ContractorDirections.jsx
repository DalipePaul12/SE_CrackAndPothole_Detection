import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft, ArrowUp, Car, ChevronUp, CircleDot, CornerUpLeft, CornerUpRight,
  EllipsisVertical, FileText, Footprints, Layers, ListOrdered, LocateFixed, MapPin, Navigation,
  Minus, PencilLine, Plus, Route, Satellite, Undo2, X,
} from "lucide-react";
import { formatDistance, formatDuration, GPS_MAX_ACCURACY } from "../utils/routeProgress";
import { resolveMediaUrl } from "../utils/mediaUrl";
import { submissionMedia } from "./ReportEvidence";
import "./ContractorDirections.css";

function Maneuver({ text, size = 24 }) {
  const Icon = /u-turn/i.test(text) ? Undo2 : /\bleft\b/i.test(text) ? CornerUpLeft
    : /\bright\b/i.test(text) ? CornerUpRight : /arriv|destination/i.test(text) ? MapPin : ArrowUp;
  return <Icon size={size} strokeWidth={2.5} aria-hidden="true" />;
}

function RouteSteps({ route }) {
  if (!route.steps.length) return <p>Turn details are unavailable for this route.</p>;
  return (
    <ol className="drive-steps">
      {route.steps.map(({ index, text }, i) => {
        const end = route.steps[i + 1]?.index ?? route.points.length - 1;
        const length = route.meters[end] - route.meters[index];
        return (
          <li key={`${index}-${i}`}>
            <Maneuver text={text} size={20} />
            <span>{text}</span>
            {length > 0 && <small>{formatDistance(length)}</small>}
          </li>
        );
      })}
    </ol>
  );
}

function Attribution({ vectorMap }) {
  return (
    <small className="drive-attribution">
      <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>
      {vectorMap && <>
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a>
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>
      </>}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
    </small>
  );
}

function MapControls({ camera, navigating, vectorMap }) {
  const compassLabel = camera.northUp ? "Switch to heading-up" : "Switch to north-up";
  const tiltLabel = camera.tilted ? "Switch to 2D" : "Switch to 3D";
  return (
    <div className="drive-controls" role="group" aria-label="Map controls">
      {navigating && vectorMap && <>
        <button type="button" aria-label={compassLabel} title={compassLabel} onClick={camera.toggleNorth}>
          <svg className="drive-compass" width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="#e53b43" d="M16 1 23 16H9Z" />
            <path fill="currentColor" d="M16 31 9 16H23Z" />
            <circle cx="16" cy="16" r="2" fill="var(--drive-paper)" />
          </svg>
        </button>
        <button type="button" aria-label={tiltLabel} title={tiltLabel} onClick={camera.togglePitch}>
          {camera.tilted ? "2D" : "3D"}
        </button>
      </>}
      <div className="drive-zoom">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => camera.zoomBy(1)}><Plus /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => camera.zoomBy(-1)}><Minus /></button>
      </div>
      <button type="button" className="drive-center" aria-label="Recenter" title="Recenter"
        onClick={navigating ? camera.recenter : camera.overview}><LocateFixed /></button>
    </div>
  );
}

export default function ContractorDirections({
  report, projectId, mode, route, navigating, turn, fraction, updatedAt, nearby, distance, walking, onTravelMode,
  gpsAvailable, gpsLost, accuracy, estimatedHeading, loading, offline, message, routeError,
  onStart, onEnd, onPick, onLocate, onRetry, camera, vectorMap, wants3D, failed3D, onToggleMap, children,
}) {
  const [panel, setPanel] = useState(null);
  const manual = mode === "pick" || mode === "preview";
  const arrived = mode === "arrived";
  const weak = accuracy > GPS_MAX_ACCURACY;
  const approximate = !arrived && (weak || gpsLost || route?.coarse);
  const travel = walking ? "Walking" : "Driving";
  const TravelIcon = walking ? Footprints : Car;
  const address = report?.exact_address || report?.street_name || report?.barangay || "Report pin";
  const damage = report?.ai_damage_type || report?.damage_type || "Road damage";
  const photo = nearby && submissionMedia(report).find(item => item.media_type !== "video" && item.file_url);
  const detailsUrl = `/contractorpanel/projects/${projectId}`;
  const duration = route && formatDuration(route.duration * fraction);
  const remaining = route && formatDistance(route.distance * fraction);
  const arrival = route && new Date(updatedAt + route.duration * fraction * 1000)
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  function overviewStatus() {
    if (message) return message;
    if (!report) return "Loading report location…";
    if (mode === "pick") return "Tap the map to choose your starting point.";
    if (loading) return `Calculating ${travel.toLowerCase()} route…`;
    if (mode === "preview") return "Manual preview · Use your location to start.";
    if (!gpsAvailable) return window.isSecureContext ? "GPS is unavailable in this browser." : "GPS requires HTTPS.";
    if (gpsLost) return "Reconnecting to GPS. Check location services or edit the starting point for a preview.";
    if (weak) return `Approximate location (±${accuracy} m). Waiting for a stronger GPS signal.`;
    if (accuracy == null) return "Finding your location…";
    return null;
  }

  const status = !navigating && overviewStatus();
  const action = (callback) => () => {
    setPanel(null);
    callback();
  };
  const closePanel = () => setPanel(null);
  const guidance = arrived ? "At the report" : nearby ? formatDistance(distance) + " to pin"
    : gpsLost ? "GPS lost" : weak ? `GPS ±${accuracy} m` : loading ? "Updating route…" : routeError ? "Route unavailable"
    : turn && formatDistance(turn.distance);
  const instruction = nearby ? address : routeError ? "Live turns paused" : approximate && !loading
    ? `Use Steps for now. Live turns resume at ±${GPS_MAX_ACCURACY} m or better.`
    : turn?.text || "Checking your route";

  return (
    <>
      {navigating ? (
        <header className="report-route-top drive-header drive-guidance">
          {turn ? <Maneuver text={turn.text} size={42} /> : nearby ? <MapPin size={36} /> : <Satellite size={34} />}
          <div aria-live="polite">
            <strong>{guidance}</strong>
            <span>{instruction}</span>
          </div>
          {children}
        </header>
      ) : (
        <header className="report-route-top drive-header drive-overview">
          <button type="button" aria-label="Back to map" onClick={onEnd}><ArrowLeft /></button>
          <div className="drive-endpoints">
            <button type="button" onClick={action(onPick)} disabled={!report || mode === "pick"} aria-label="Edit starting point">
              <CircleDot size={17} />
              <span>{manual ? mode === "pick" ? "Choose starting point" : "Selected point" : "Your location"}</span>
              <PencilLine size={16} />
            </button>
            <div><MapPin size={18} /><strong title={address}>{report ? address : "Report location"}</strong></div>
          </div>
          <div className="drive-modes" role="group" aria-label="Travel mode">
            <button type="button" aria-pressed={!walking} onClick={action(() => onTravelMode("drive"))}>
              <Car size={20} />Driving
            </button>
            <button type="button" aria-pressed={walking} onClick={action(() => onTravelMode("walk"))}>
              <Footprints size={20} />Walking
            </button>
          </div>
        </header>
      )}

      <div className="report-route-bottom drive-dock" onKeyDown={event => {
        if (event.key === "Escape") closePanel();
      }}>
        {route && !panel && !arrived && <>
          <MapControls camera={camera} navigating={navigating} vectorMap={vectorMap} />
          {estimatedHeading && <small className="drive-estimate"><Navigation size={14} />Estimated direction</small>}
        </>}
        <Attribution vectorMap={vectorMap} />
        <div className="drive-sheet">
          {panel && route && (
            <div className="drive-panel">
              <div className="drive-panel-heading">
                <strong>{panel === "steps" ? `${travel} steps` : "Trip options"}</strong>
                <button type="button" onClick={closePanel} aria-label="Close panel"><X size={20} /></button>
              </div>
              {panel === "steps" ? <RouteSteps route={route} /> : (
                <div className="drive-options">
                  <button type="button" onClick={action(camera.overview)}><Route />Route overview</button>
                  <button type="button" onClick={() => setPanel("steps")}><ListOrdered />{travel} steps</button>
                  {!arrived && <button type="button" onClick={action(() => onTravelMode(walking ? "drive" : "walk"))}>
                    {walking ? <Car /> : <Footprints />}Switch to {walking ? "driving" : "walking"}
                  </button>}
                  <button type="button" onClick={action(vectorMap ? camera.togglePitch : onToggleMap)}>
                    <Layers />{vectorMap ? (camera.tilted ? "Switch to 2D" : "Switch to 3D")
                      : wants3D ? "Switch to 2D" : failed3D ? "Retry 3D" : "Switch to 3D"}
                  </button>
                  <Link to={detailsUrl}><FileText />Report details</Link>
                </div>
              )}
            </div>
          )}
          {offline && <p role="status">Offline · Map updates may be unavailable.</p>}
          {routeError && (
            <p role="alert">{routeError}
              {onRetry && !loading && <button type="button" onClick={onRetry}>Retry route</button>}
            </p>
          )}
          {navigating ? (
            <>
              {nearby && <Link className="drive-nearby" to={detailsUrl}>
                {photo && <img src={resolveMediaUrl(photo.file_url)} alt="Reported road damage" />}
                <span>Report #{report.id} · {damage}<small>GPS ±{accuracy} m</small></span>
                <strong>View report</strong>
              </Link>}
              <div className="drive-trip">
                <button type="button" aria-label="End directions" title="End directions" onClick={onEnd}><X size={28} /></button>
                <div>
                  <strong>{!arrived && <TravelIcon size={21} aria-label={travel} />}{arrived ? "Arrived" : duration}</strong>
                  <span>{arrived ? address : `${remaining} · ${arrival}`}</span>
                </div>
                {approximate && !panel && <button type="button" className="drive-open-steps"
                  onClick={() => setPanel("steps")}>Steps</button>}
                <button type="button" aria-label="Trip options" aria-expanded={Boolean(panel)}
                  onClick={() => setPanel(panel ? null : "options")}><EllipsisVertical /></button>
              </div>
            </>
          ) : (
            <>
              {route && <div className="drive-summary">
                <strong>{duration} <span>({remaining})</span></strong>
                <span>Arrive {arrival}</span>
              </div>}
              {report && <div className="drive-report">Report #{report.id} · <span>{damage}</span></div>}
              {status && <p role="status" className="drive-status">
                {weak && <Satellite size={17} />}{status}
              </p>}
              {!report && message && <button type="button" onClick={() => window.location.reload()}>Retry</button>}
              {report && <div className="drive-actions">
                {mode === "overview" ? (
                  <button type="button" className="drive-primary" disabled={!onStart}
                    onClick={onStart ? action(onStart) : undefined}><Navigation size={19} fill="currentColor" />Start</button>
                ) : gpsAvailable && (
                  <button type="button" className="drive-primary" onClick={action(onLocate)}>
                    <LocateFixed size={18} />{mode === "ready" && message ? "Try again" : "Use my location"}
                  </button>
                )}
                {route ? (
                  <button type="button" aria-expanded={panel === "steps"}
                    onClick={() => setPanel(panel ? null : "steps")}>
                    {panel ? <ChevronUp /> : <ListOrdered size={20} />}{panel ? "Hide steps" : "Steps"}
                  </button>
                ) : mode === "ready" && (
                  <button type="button" onClick={action(onPick)}>Choose starting point</button>
                )}
              </div>}
            </>
          )}
        </div>
      </div>
    </>
  );
}
