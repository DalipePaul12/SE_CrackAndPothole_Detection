import { Navigation, X } from "lucide-react";
import { useReportSwipeDismiss } from "../hooks/useReportSwipeDismiss";
import { getReportPin } from "../utils/reportPin";
import "./MapReportPanel.css";

export default function MapReportPanel({ open, className, onClose, children }) {
  const swipeDismiss = useReportSwipeDismiss(onClose);
  return (
    <>
      {open && (
        <button type="button" className="map-report-backdrop" tabIndex={-1}
          aria-label="Dismiss report" onClick={onClose} />
      )}
      <aside className={`map-report-panel ${className}`} aria-label="Report details"
        aria-hidden={!open} {...swipeDismiss}>
        {children}
      </aside>
    </>
  );
}

export function MapReportHeader({ id, onClose }) {
  return (
    <div className="map-report-header">
      <h2>Report #{id}</h2>
      <button type="button" className="map-report-close" onClick={onClose} aria-label="Close details panel">
        <X size={20} strokeWidth={2.5} aria-hidden="true" />
      </button>
    </div>
  );
}

export function MapReportInfo({ report, assigned, admin }) {
  const pin = getReportPin(report);
  const date = report.created_at ?? report.date_reported;
  const damage = report.ai_damage_type || report.damage_type;
  const location = admin && report.location_address ? report.location_address : report.barangay;
  return (
    <>
      <div className="map-report-description">
        <h3>Description</h3>
        <p>{report.description || "No description provided."}</p>
      </div>
      <dl className="map-report-info">
        <div className="map-report-location">
          <dt><Navigation size={14} aria-hidden="true" />Location</dt>
          <dd>{location || "—"}
            {admin && report.barangay && location !== report.barangay && <span>{report.barangay}</span>}
            {pin && <span>{pin.map(value => value.toFixed(6) + "°").join(", ")}</span>}
          </dd>
        </div>
        <div>
          <dt>Damage type</dt>
          <dd>{damage ? damage.replaceAll("_", " ").replace(/\b\w/g, char => char.toUpperCase()) : "—"}</dd>
        </div>
        <div>
          <dt>{assigned ? "Date assigned" : "Date reported"}</dt>
          <dd>{date ? new Date(date).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "—"}</dd>
        </div>
        {admin && (
          <>
            <div><dt>Reporter</dt><dd>{report.owner?.full_name ?? "—"}</dd></div>
            <div><dt>ML confidence</dt><dd>{report.ai_confidence == null ? "—" : `${Math.round(report.ai_confidence * 100)}%`}</dd></div>
          </>
        )}
      </dl>
    </>
  );
}
