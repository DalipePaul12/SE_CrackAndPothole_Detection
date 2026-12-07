import { LoadingSkeleton } from "../../components/SkeletonRow";
import RefreshButton from "../../components/RefreshButton";
import { peek } from "../../api/requestCache";
import { useCacheRevision } from "../../hooks/useCacheRevision";
import { getReportsUrl } from "../../api/reports";
import Toast, { ToastStack } from "../../components/Toast";
import ReportDialog from "../../components/ReportDialog";
import ReportEvidence, { hasSubmissionEvidence, hasSubmissionPhotos, submissionMedia } from "../../components/ReportEvidence";
import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminManageRequests.css";
import { getReports, updateReport } from "../../api/reports";
import { REPORT_STATUS } from "../../constants/reportStatus";
import { resolveMediaUrl } from "../../utils/mediaUrl";
import { sendNotification } from "../../api/notifications";
import {
  Check, X, Mail, Camera, Video, MapPin, CheckCircle, XCircle,
  User, AlertTriangle, Calendar, Clock, ChevronDown, Navigation,
  FileText, Image, MessageSquare, Activity, Shield, Send, Download,
  
} from "lucide-react";

const BASE_URL = import.meta.env.VITE_API_URL || "";

const damageType = (r) => r.ai_damage_type ?? r.damage_type ?? "—";
const severity   = (r) => r.ai_severity    ?? r.severity    ?? "—";
const location   = (r) => r.location_address ?? r.barangay  ?? "—";
const streetName = (r) => r.street_name ?? r.exact_address ?? "—";
const barangayName = (r) => r.barangay ?? "—";
const dateStr    = (r) =>
  r.created_at ? new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
const timeStr    = (r) =>
  r.created_at ? new Date(r.created_at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "—";
const mediaUrl = (r) => resolveMediaUrl(submissionMedia(r)[0]?.file_url);
const mediaCount = (r) => submissionMedia(r).length;
const aiConfidence = (r) => r.ai_confidence ?? r.confidence ?? null;

const PAGE_SIZE = 25;

export default function AdminManageRequests() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ type: "All", severity: "All" });
  const [error,   setError]   = useState(null);
  const [page,    setPage]    = useState(1);
  const version = useCacheRevision("reports");
  const initial = peek(getReportsUrl({ status: "pending", page, page_size: PAGE_SIZE }))?.data;
  const [reports, setReports] = useState(initial?.results ?? []);
  const [total,   setTotal]   = useState(initial?.total ?? 0);
  const [loading, setLoading] = useState(!initial);

  const [selectedReport, setSelected] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [declineDialog, setDeclineDialog] = useState(null);
  const [messageDialog, setMessageDialog] = useState(null);
  const [actionLoading, setActionLoading] = useState(new Set());
  const [toast,         setToast]         = useState(null);
  const [checked,        setChecked]       = useState(new Set()); // bulk selection
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkDeclineOpen, setBulkDeclineOpen] = useState(false);
  const [bulkLoading,    setBulkLoading]   = useState(false);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const showToast = (msg, type = "success") => {
    setToast({ id: crypto.randomUUID(), msg, type });
  };

  // Server always filters to status=pending — no client-side status filter needed.
  const fetchPending = useCallback(async (pageNum = 1) => {
    setLoading(!peek(getReportsUrl({ status: "pending", page: pageNum, page_size: PAGE_SIZE })));
    setError(null);
    const res = await getReports({ status: "pending", page: pageNum, page_size: PAGE_SIZE });
    if (!res.success) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setReports(res.data?.results ?? []);
    setTotal(res.data?.total ?? 0);
    setLoading(false);
  }, []);

  useEffect(() => { fetchPending(page); }, [fetchPending, page, version]);

  // type/severity are presentation filters within the current page only.
  const filtered = reports.filter((r) => {
    const dt  = damageType(r).toLowerCase();
    const sev = severity(r).toLowerCase();
    return (
      (filters.type     === "All" || dt  === filters.type.toLowerCase()) &&
      (filters.severity === "All" || sev === filters.severity)
    );
  });

  const handleConfirm = async (id) => {
    setActionLoading(prev => new Set(prev).add(id + "-confirm"));
    const res = await updateReport(id, { status: REPORT_STATUS.VERIFIED });
    if (res.success) {
      setReports(prev => prev.filter(r => r.id !== id));
      if (selectedReport?.id === id) setSelected(null);
      showToast("Report confirmed and moved to In Progress");
    } else {
      showToast(res.error || "Failed to confirm report.", "error");
    }
    setActionLoading(prev => { const n = new Set(prev); n.delete(id + "-confirm"); return n; });
    setConfirmDialog(null);
  };

  const handleDecline = async (id, reason) => {
    setActionLoading(prev => new Set(prev).add(id + "-decline"));
    const res = await updateReport(id, {
      status:         REPORT_STATUS.DECLINED,
      decline_reason: reason.trim(),
    });
    if (res.success) {
      setReports(prev => prev.filter(r => r.id !== id));
      if (selectedReport?.id === id) setSelected(null);
      showToast("Report declined successfully.");
    } else {
      showToast(res.error || "Failed to decline report.", "error");
    }
    setActionLoading(prev => { const n = new Set(prev); n.delete(id + "-decline"); return n; });
    setDeclineDialog(null);
  };

  const handleSendMessage = async (report, subject, body) => {
    try {
      const result = await sendNotification({
        user_id:   report.owner?.id,
        report_id: report.id,
        title:     subject,
        message:   body,
        type:      "info",
      });
      if (!result.success) throw new Error(result.error);
      showToast(`Message sent to ${report.owner?.full_name ?? "reporter"}`);
    } catch {
      showToast("Failed to send message.", "error");
    }
    if (selectedReport?.id === report.id) setSelected(null);
    setMessageDialog(null);
  };

  const toggleCheck = (id) =>
    setChecked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const checkAll = () => setChecked(
    filtered.length > 0 && filtered.every(r => checked.has(r.id))
      ? new Set()
      : new Set(filtered.map(r => r.id))
  );

  const handleBulkConfirm = async () => {
    setBulkLoading(true);
    const ids = [...checked];
    await Promise.all(ids.map(id => updateReport(id, { status: REPORT_STATUS.VERIFIED })));
    setReports(prev => prev.filter(r => !checked.has(r.id)));
    setChecked(new Set());
    setBulkConfirmOpen(false);
    setBulkLoading(false);
    showToast(`${ids.length} report${ids.length !== 1 ? "s" : ""} confirmed`);
  };

  const handleBulkDecline = async (reason) => {
    setBulkLoading(true);
    const ids = [...checked];
    await Promise.all(ids.map(id => updateReport(id, {
      status:         REPORT_STATUS.DECLINED,
      decline_reason: reason.trim(),
    })));
    setReports(prev => prev.filter(r => !checked.has(r.id)));
    setChecked(new Set());
    setBulkDeclineOpen(false);
    setBulkLoading(false);
    showToast(`${ids.length} report${ids.length !== 1 ? "s" : ""} declined`);
  };

  return (
    <>
      {toast && (
        <ToastStack className="amr-toast">
          <Toast key={toast.id} id={toast.id} type={toast.type} duration={3500}
            onDismiss={id => setToast(current => current?.id === id ? null : current)}>{toast.msg}</Toast>
        </ToastStack>
      )}

      {checked.size > 0 && (
        <RequestsBulkBar
          count={checked.size}
          onConfirm={() => setBulkConfirmOpen(true)}
          onDecline={() => setBulkDeclineOpen(true)}
          onClear={() => setChecked(new Set())}
        />
      )}

      <div className="admin-manage-container">
        <div className="admin-filters-container">
          <h2>Manage Requests</h2>
          <RefreshButton />
          <div className="admin-filters-row">
            <div className="admin-filter-group">
              <label>Damage Type</label>
              <div className="admin-filter-buttons">
                {["All", "Crack", "Pothole"].map((t) => (
                  <button
                    key={t}
                    className={filters.type === t ? "active" : ""}
                    onClick={() => setFilters({ ...filters, type: t })}
                  >{t}</button>
                ))}
              </div>
            </div>

            <div className="admin-filter-group">
              <label>Severity</label>
              <div className="admin-custom-select">
                <select
                  value={filters.severity}
                  onChange={(e) => setFilters({ ...filters, severity: e.target.value })}
                >
                  <option value="All">All Severity</option>
                  <option value="non_critical">Non-Critical</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {error && <div className="admin-error-banner">{error}</div>}

        <div className="submissions-table-container">
          <table className="submissions-table">
            <thead>
              <tr>
                <th className="amr-cb-col">
                  <input
                    type="checkbox"
                    className="amr-cb"
                    checked={filtered.length > 0 && filtered.every(r => checked.has(r.id))}
                    onChange={checkAll}
                  />
                </th>
                <th>Report</th>
                <th>Type</th>
                <th>Date</th>
                <th>Severity</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6}><LoadingSkeleton label="Loading requests" columns={6} /></td></tr>
              ) : filtered.length > 0 ? (
                filtered.map((r) => {

                  const thumb = mediaUrl(r, BASE_URL);
                  return (
                    <tr
                      key={r.id}
                      className={`amr-clickable-row${checked.has(r.id) ? " amr-row-checked" : ""}`}
                      tabIndex={0}
                      onClick={(event) => { event.currentTarget.focus(); setSelected(r); }}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && event.key === "Enter") setSelected(r);
                      }}
                    >
                      <td className="amr-cb-col" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="amr-cb"
                          checked={checked.has(r.id)}
                          onChange={() => toggleCheck(r.id)}
                        />
                      </td>
                      <td>
                        <div className="report-cell">
                          {hasSubmissionEvidence(r) ? <ReportEvidence report={r} compact /> : thumb && (
                            <img className="report-thumb" src={thumb} alt="report" loading="lazy" />
                          )}
                          {!thumb && (
                            <div className="report-thumb report-thumb--empty"><Camera size={24} /></div>
                          )}
                          <div>
                            <strong>Report#{String(r.id).padStart(3, "0")}</strong>
                            <div className="report-location" title={location(r)}>
                              {location(r)}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>{damageType(r)}</td>

                      <td>{dateStr(r)}</td>

                      <td>
                        <span className={`severity ${severity(r).toLowerCase()}`}>
                          {severity(r)}
                        </span>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="admin-action-buttons">
                          <button
                            className="admin-confirm-btn"
                            disabled={actionLoading.has(r.id + "-confirm") || actionLoading.has(r.id + "-decline")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDialog({
                                id:   r.id,
                                name: `Report#${String(r.id).padStart(3, "0")}`,
                              });
                            }}
                          ><Check size={13} /> Confirm</button>
                          <button
                            className="admin-decline-btn"
                            disabled={actionLoading.has(r.id + "-confirm") || actionLoading.has(r.id + "-decline")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeclineDialog({
                                id:   r.id,
                                name: `Report#${String(r.id).padStart(3, "0")}`,
                              });
                            }}
                          ><X size={13} /> Decline</button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr><td colSpan="6" className="no-data">No pending requests</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ── Pagination controls ── */}
        <div className="amr-pagination">
          <button
            className="amr-page-btn"
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1 || loading}
          >
            ← Previous
          </button>
          <span className="amr-page-info">
            Page {page} of {totalPages} · {total} pending
          </span>
          <button
            className="amr-page-btn"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages || loading}
          >
            Next →
          </button>
        </div>
      </div>

      {selectedReport && (
        <RequestModal
          report={selectedReport}
          base={BASE_URL}
          navigate={navigate}  
          onClose={() => setSelected(null)}
          onConfirm={(r) => {
            setConfirmDialog({ id: r.id, name: `Report#${String(r.id).padStart(3, "0")}` });
          }}
          onDecline={(r) => {
            setDeclineDialog({ id: r.id, name: `Report#${String(r.id).padStart(3, "0")}` });
          }}
          onMessage={setMessageDialog}
          actionLoading={
            actionLoading.has(selectedReport?.id + "-confirm") ||
            actionLoading.has(selectedReport?.id + "-decline")
          }
        />
      )}

      {confirmDialog && (
        <ConfirmActionDialog
          title="Confirm Report"
          message={`Are you sure you want to confirm ${confirmDialog.name}? It will be moved to In Progress.`}
          confirmLabel="Yes, Confirm"
          confirmClass="amr-dialog-confirm"
          onConfirm={() => handleConfirm(confirmDialog.id)}
          onCancel={() => setConfirmDialog(null)}
          loading={actionLoading.has(confirmDialog.id + "-confirm")}
        />
      )}

      {declineDialog && (
        <DeclineDialog
          name={declineDialog.name}
          onDecline={(reason) => handleDecline(declineDialog.id, reason)}
          onCancel={() => setDeclineDialog(null)}
          loading={actionLoading.has(declineDialog.id + "-decline")}
        />
      )}

      {messageDialog && (
        <MessageDialog
          report={messageDialog}
          onSend={handleSendMessage}
          onCancel={() => setMessageDialog(null)}
        />
      )}

      {bulkConfirmOpen && (
        <ConfirmActionDialog
          title={`Confirm ${checked.size} Report${checked.size !== 1 ? "s" : ""}`}
          message={`Are you sure you want to confirm all ${checked.size} selected report${checked.size !== 1 ? "s" : ""}? They will be moved to In Progress.`}
          confirmLabel="Yes, Confirm All"
          confirmClass="amr-dialog-confirm"
          onConfirm={handleBulkConfirm}
          onCancel={() => setBulkConfirmOpen(false)}
          loading={bulkLoading}
        />
      )}

      {bulkDeclineOpen && (
        <BulkDeclineDialog
          count={checked.size}
          onDecline={handleBulkDecline}
          onCancel={() => setBulkDeclineOpen(false)}
          loading={bulkLoading}
        />
      )}
    </>
  );
}

function RequestsBulkBar({ count, onConfirm, onDecline, onClear }) {
  return (
    <div className="bulk-bar">
      <span className="bulk-count">{count} selected</span>
      <button className="bulk-btn b-complete" onClick={onConfirm}><Check size={13} /> Confirm All</button>
      <button className="bulk-btn b-reject"   onClick={onDecline}><X size={13} /> Decline All</button>
      <button className="bulk-btn b-clear"    onClick={onClear}><X size={13} /> Clear</button>
    </div>
  );
}

function BulkDeclineDialog({ count, onDecline, onCancel, loading }) {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= 5;
  return (
    <ReportDialog label={"Decline selected reports"} onEscape={loading ? null : onCancel}>
    <div className="amr-dialog-overlay" onClick={loading ? undefined : onCancel}>
      <div className="amr-dialog" onClick={e => e.stopPropagation()}>
        <div className="amr-dialog-icon amr-dialog-icon--decline"><XCircle size={28} /></div>
        <h3 className="amr-dialog-title">Decline {count} Report{count !== 1 ? "s" : ""}</h3>
        <p className="amr-dialog-msg">
          Provide a reason that will be applied to all {count} selected report{count !== 1 ? "s" : ""}.
        </p>
        <textarea
          className="amr-dialog-textarea"
          placeholder="Enter decline reason (min 5 characters)…"
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={4}
        />
        <div className="amr-dialog-actions">
          <button className="amr-dialog-cancel"  onClick={onCancel}  disabled={loading}>Cancel</button>
          <button className="amr-dialog-decline" onClick={() => onDecline(reason)} disabled={!valid || loading}>
            {loading ? "Declining…" : `Decline ${count} Report${count !== 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}

function RequestModal({ report: r, base, navigate, onClose, onConfirm, onDecline, onMessage, actionLoading }) {
  const [activeTab, setActiveTab] = useState("details");
  const [mediaIndex, setMediaIndex] = useState(0);

  useEffect(() => { setMediaIndex(0); }, [r.id]);

  const loc     = r.location_address ?? r.barangay ?? "—";
  const dtype   = r.ai_damage_type   ?? r.damage_type ?? "—";
  const sev     = r.ai_severity      ?? r.severity    ?? "—";
  const conf    = aiConfidence(r);
  const mCount  = mediaCount(r);
  const currentAtt = submissionMedia(r)[mediaIndex];
  const mType   = currentAtt?.media_type;
  const fullUrl = resolveMediaUrl(currentAtt?.file_url);
  const status  = r.status ?? REPORT_STATUS.PENDING;
  const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);

  const tabs = [
    { id: "details", label: "Details", icon: FileText },
    { id: "media",   label: "Media",   icon: Image, badge: mCount > 0 ? mCount : null },
    { id: "notes",   label: "Notes",   icon: MessageSquare },
    { id: "actions", label: "Actions", icon: Shield, badge: 2 },
    { id: "updates", label: "Updates", icon: Activity },
  ];

  return (
    <ReportDialog label={`Report #${r.id}`} onClose={onClose}>
    <div className="modal-overlay amr-detail-overlay" onClick={onClose}>
      <div className="modal-content amr-detail-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" aria-label="Close report" onClick={onClose}><X size={20} /></button>

        <div className="amr-modal-header">
          <div className="amr-modal-id">
            <span className="amr-id-code">RPT-{String(r.id).padStart(5, "0")}</span>
            <span className={`amr-status-badge st-${status.toLowerCase()}`}>{statusLabel}</span>
            {conf !== null && (
              <span className="amr-ai-badge">AI {Math.round(conf * 100)}%</span>
            )}
          </div>
        </div>

        <div className="amr-modal-tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              className={`amr-tab ${activeTab === tab.id ? "active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <tab.icon size={16} />
              {tab.label}
              {tab.badge && <span className="amr-tab-badge">{tab.badge}</span>}
            </button>
          ))}
        </div>

        <div className="amr-modal-body">
          {activeTab === "details" && (
            <div className="amr-detail-grid">
              <div className="amr-info-card">
                <div className="amr-card-header">
                  <User size={16} />
                  <span>REPORTER</span>
                </div>
                <div className="amr-card-body">
                  <div className="amr-info-row">
                    <span className="amr-info-label">Name</span>
                    <span className="amr-info-value">{r.owner?.full_name ?? "Anonymous"}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Contact</span>
                    <span className="amr-info-value">{r.owner?.phone ?? "—"}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Email</span>
                    <span className="amr-info-value">{r.owner?.email ?? "—"}</span>
                  </div>
                </div>
              </div>

              <div className="amr-info-card">
                <div className="amr-card-header">
                  <AlertTriangle size={16} />
                  <span>DAMAGE INFO</span>
                </div>
                <div className="amr-card-body">
                  <div className="amr-info-row">
                    <span className="amr-info-label">Type</span>
                    <span className="amr-info-value">{dtype}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Severity</span>
                    <span className={`amr-info-value severity ${sev.toLowerCase()}`}>{sev}</span>
                  </div>
                  {conf !== null && (
                    <div className="amr-info-row">
                      <span className="amr-info-label">AI Confidence</span>
                      <span className="amr-info-value amr-confidence">{Math.round(conf * 100)}%</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="amr-info-card">
                <div className="amr-card-header">
                  <MapPin size={16} />
                  <span>LOCATION</span>
                </div>
                <div className="amr-card-body">
                  <div className="amr-info-row">
                    <span className="amr-info-label">Address</span>
                    <span className="amr-info-value">{loc}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Street</span>
                    <span className="amr-info-value">{streetName(r)}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Barangay</span>
                    <span className="amr-info-value">{barangayName(r)}</span>
                  </div>
                </div>
              </div>

              <div className="amr-info-card">
                <div className="amr-card-header">
                  <Calendar size={16} />
                  <span>TIMELINE</span>
                </div>
                <div className="amr-card-body">
                  <div className="amr-info-row">
                    <span className="amr-info-label">Submitted</span>
                    <span className="amr-info-value">{dateStr(r)}</span>
                  </div>
                  <div className="amr-info-row">
                    <span className="amr-info-label">Updated</span>
                    <span className="amr-info-value">{r.updated_at ? dateStr({ created_at: r.updated_at }) : dateStr(r)}</span>
                  </div>
                </div>
              </div>

              <div className="amr-full-width amr-map-btn-wrap">
                <button
                  className="amr-map-btn"
                  onClick={() =>
                    navigate("/adminpanel/map", { state: { focusReport: { id: r.id, lat: r.latitude, lng: r.longitude } } })
                  }
                >
                  <Navigation size={16} />
                  View on Map
                </button>
              </div>
            </div>
          )}

          {activeTab === "media" && (
            <div className="amr-media-tab">
              <div style={{ position: "relative", width: "100%", display: "flex", justifyContent: "center" }}>
                {hasSubmissionEvidence(r) ? <ReportEvidence report={r} showProof /> : fullUrl ? (
                  mType === "video" ? (
                    <video key={mediaIndex} src={fullUrl} controls className="amr-media-main" />
                  ) : (
                    <img key={mediaIndex} src={fullUrl} alt="Report" className="amr-media-main" />
                  )
                ) : (
                  <div className="amr-media-empty">
                    <Camera size={48} />
                    <p>No media attached</p>
                  </div>
                )}
                {mCount > 1 && !hasSubmissionPhotos(r) && (
                  <>
                    <button type="button" aria-label="Previous media"
                      onClick={() => setMediaIndex((i) => (i - 1 + mCount) % mCount)}
                      style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", width: 34, height: 34, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: "1.1rem", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
                    >‹</button>
                    <button type="button" aria-label="Next media"
                      onClick={() => setMediaIndex((i) => (i + 1) % mCount)}
                      style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 34, height: 34, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: "1.1rem", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
                    >›</button>
                  </>
                )}
              </div>
              {mCount > 1 && !hasSubmissionPhotos(r) && (
                <>
                  <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "4px 0 0", textAlign: "center" }}>{mediaIndex + 1} / {mCount}</p>
                  <div className="amr-media-thumbs">
                    {submissionMedia(r).map((att, i) => (
                      <div
                        key={i}
                        className="amr-media-thumb"
                        onClick={() => setMediaIndex(i)}
                        style={{ cursor: "pointer", border: i === mediaIndex ? "2px solid var(--primary)" : "2px solid var(--border)" }}
                      >
                        {att.media_type === "video" ? (
                          <Video size={20} />
                        ) : (
                          <img src={resolveMediaUrl(att.file_url)} alt="" />
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {r.frame_detections?.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <p style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--subtext)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>
                    Detection Frames ({r.frame_detections.length})
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: 8 }}>
                    {r.frame_detections.map((fd) => (
                      <div
                        key={fd.id}
                        style={{ borderRadius: 8, overflow: "hidden", position: "relative" }}
                      >
                        {fd.image_url && (
                          <img src={resolveMediaUrl(fd.image_url)} alt={fd.damage_type} style={{ width: "100%", aspectRatio: "4/3", objectFit: "cover", display: "block" }} />
                        )}
                        <span style={{ position: "absolute", bottom: 2, left: 2, fontSize: "0.6rem", fontWeight: 700, background: "rgba(0,0,0,0.6)", color: "#fff", padding: "1px 5px", borderRadius: 6 }}>
                          {fd.damage_type} {Math.round(fd.confidence * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "notes" && (
            <div className="amr-notes-tab">
              <div className="amr-note-card">
                <p className="amr-note-text">{r.description ?? "No additional notes provided."}</p>
                <span className="amr-note-meta">{dateStr(r)} · {timeStr(r)}</span>
              </div>
            </div>
          )}

          {activeTab === "actions" && (
            <div className="amr-actions-tab">
              <div className="amr-action-card">
                <div className="amr-action-header">
                  <CheckCircle size={20} className="amr-action-icon confirm" />
                  <div>
                    <h4>Confirm Report</h4>
                    <p>Verify and move this report to In Progress</p>
                  </div>
                </div>
                <button
                  className="amr-action-btn confirm"
                  disabled={!!actionLoading}
                  onClick={() => onConfirm(r)}
                >
                  <Check size={16} /> Confirm
                </button>
              </div>

              <div className="amr-action-card">
                <div className="amr-action-header">
                  <XCircle size={20} className="amr-action-icon decline" />
                  <div>
                    <h4>Decline Report</h4>
                    <p>Reject this report with a reason</p>
                  </div>
                </div>
                <button
                  className="amr-action-btn decline"
                  disabled={!!actionLoading}
                  onClick={() => onDecline(r)}
                >
                  <X size={16} /> Decline
                </button>
              </div>

              <div className="amr-action-card">
                <div className="amr-action-header">
                  <Mail size={20} className="amr-action-icon message" />
                  <div>
                    <h4>Send Message</h4>
                    <p>Contact the reporter directly</p>
                  </div>
                </div>
                <button
                  className="amr-action-btn message"
                  onClick={() => onMessage(r)}
                >
                  <Send size={16} /> Message
                </button>
              </div>
            </div>
          )}

          {activeTab === "updates" && (
            <div className="amr-updates-tab">
              <div className="amr-update-item">
                <div className="amr-update-dot" />
                <div className="amr-update-content">
                  <p>Report submitted</p>
                  <span>{dateStr(r)} · {timeStr(r)}</span>
                </div>
              </div>
              {r.assigned_to && (
                <div className="amr-update-item">
                  <div className="amr-update-dot assigned" />
                  <div className="amr-update-content">
                    <p>Assigned to {r.assigned_to}</p>
                    <span>{dateStr(r)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}

function ConfirmActionDialog({ title, message, confirmLabel, confirmClass, onConfirm, onCancel, loading }) {
  return (
    <ReportDialog label={title} onEscape={loading ? null : onCancel}>
    <div className="amr-dialog-overlay" onClick={loading ? undefined : onCancel}>
      <div className="amr-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="amr-dialog-icon amr-dialog-icon--confirm"><CheckCircle size={28} /></div>
        <h3 className="amr-dialog-title">{title}</h3>
        <p className="amr-dialog-msg">{message}</p>
        <div className="amr-dialog-actions">
          <button className="amr-dialog-cancel" onClick={onCancel} disabled={loading}>Cancel</button>
          <button className={confirmClass} onClick={onConfirm} disabled={loading}>
            {loading ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}

function DeclineDialog({ name, onDecline, onCancel, loading }) {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= 5;

  return (
    <ReportDialog label={`Decline ${name}`} onEscape={loading ? null : onCancel}>
    <div className="amr-dialog-overlay" onClick={loading ? undefined : onCancel}>
      <div className="amr-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="amr-dialog-icon amr-dialog-icon--decline"><XCircle size={28} /></div>
        <h3 className="amr-dialog-title">Decline {name}</h3>
        <p className="amr-dialog-msg">Please provide a reason for declining this report.</p>
        <textarea
          className="amr-dialog-textarea"
          placeholder="Enter reason (min 5 characters)…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
        />
        <div className="amr-dialog-actions">
          <button className="amr-dialog-cancel" onClick={onCancel} disabled={loading}>Cancel</button>
          <button
            className="amr-dialog-decline"
            onClick={() => onDecline(reason)}
            disabled={!valid || loading}
          >
            {loading ? "Declining…" : "Decline Report"}
          </button>
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}

function MessageDialog({ report, onSend, onCancel }) {
  const [subject, setSubject] = useState(
    `Regarding Report#${String(report.id).padStart(3, "0")}`
  );
  const [body, setBody] = useState("");
  const valid = body.trim().length >= 10;
  const name  = report.owner?.full_name ?? "the reporter";

  return (
    <ReportDialog label={`Message ${name}`} onClose={onCancel}>
    <div className="amr-dialog-overlay" onClick={onCancel}>
      <div className="amr-dialog amr-dialog--wide" onClick={(e) => e.stopPropagation()}>
        <div className="amr-dialog-icon amr-dialog-icon--message"><Mail size={28} /></div>
        <h3 className="amr-dialog-title">Message {name}</h3>
        <p className="amr-dialog-msg">
          Send a message to <strong>{name}</strong>
          {report.owner?.phone ? ` (${report.owner.phone})` : ""} about this report.
        </p>

        <label className="amr-dialog-label">Subject</label>
        <input
          className="amr-dialog-input"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />

        <label className="amr-dialog-label">Message</label>
        <textarea
          className="amr-dialog-textarea"
          placeholder="Write your message here (min 10 characters)…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
        />

        <div className="amr-dialog-actions">
          <button className="amr-dialog-cancel" onClick={onCancel}>Cancel</button>
          <button
            className="amr-dialog-send"
            onClick={() => onSend(report, subject, body)}
            disabled={!valid}
          >Send Message <Mail size={16} /></button>
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}
