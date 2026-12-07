import { LoadingSkeleton } from "../../components/SkeletonRow";
import RefreshButton from "../../components/RefreshButton";
import { peek } from "../../api/requestCache";
import { useCacheRevision } from "../../hooks/useCacheRevision";
import { getReportsUrl } from "../../api/reports";
import ReportDialog from "../../components/ReportDialog";
import ReportEvidence, { hasSubmissionPhotos, submissionMedia } from "../../components/ReportEvidence";
import React, { useEffect, useState, useCallback } from "react";
import "./AdminStreetReports.css";
import { getReports } from "../../api/reports";
import { ChevronRight, MapPin, X } from "lucide-react";
import { REPORT_STATUS } from "../../constants/reportStatus";
import { resolveMediaUrl } from "../../utils/mediaUrl";
function isCoordinateString(str) {
  if (!str) return false;
  return /^-?\d{1,3}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(str.trim());
}

function groupByLocation(reports) {
  const map = {};
  reports.forEach((r) => {
    const street = r.street_name || r.location_address || "Unnamed Street";
    const brgy = r.barangay || "Unknown Barangay";
    const key = `${street} | ${brgy}`;
    if (!map[key]) map[key] = { street, brgy, reports: [] };
    map[key].reports.push(r);
  });
  return map;
}

const STATUS_LABEL = {
  [REPORT_STATUS.PENDING]:     "Pending",
  [REPORT_STATUS.VERIFIED]:    "Verified",
  [REPORT_STATUS.IN_PROGRESS]: "In Progress",
  [REPORT_STATUS.RESOLVED]:    "Resolved",
  [REPORT_STATUS.DECLINED]:    "Declined",
};

const geoCache = {};

function AdminStreetReports() {
  const [error, setError] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const [selectedReport, setSelected] = useState(null);
  const [filters, setFilters] = useState({
    type: "All",
    severity: "All",
    status: "All",
    searchQuery: "",
  });
  const [hasMore,     setHasMore    ] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);

  const version = useCacheRevision("reports");
  const initial = peek(getReportsUrl({ page_size: 100, page: 1 }))?.data;
  const [allReports, setAllReports] = useState(initial?.results ?? []);
  const [totalCount,  setTotalCount ] = useState(initial?.total ?? 0);
  const [loading, setLoading] = useState(!initial);

  const fetchAll = useCallback(async () => {
    setLoading(!peek(getReportsUrl({ page_size: 100, page: 1 })));
    setError(null);
    const res = await getReports({ page_size: 100, page: 1 });

    if (!res.success) {
      setError(res.error);
      setLoading(false);
      return;
    }

    const total = res.data?.total ?? 0;
    let reportsData = res.data?.results ?? [];
    setAllReports(reportsData);
    setTotalCount(total);
    setCurrentPage(1);
    setHasMore(reportsData.length < total);
    setLoading(false);

    const CONCURRENCY = 5;
    const needsGeo = reportsData
      .map((r, i) => ({ r, i, addr: r.street_name || r.location_address || "" }))
      .filter(({ addr }) => isCoordinateString(addr));

    if (needsGeo.length > 0) {
      const updated = [...reportsData];

      for (let batch = 0; batch < needsGeo.length; batch += CONCURRENCY) {
        const chunk = needsGeo.slice(batch, batch + CONCURRENCY);
        await Promise.all(
          chunk.map(async ({ r, i, addr }) => {
            const [lat, lon] = addr.split(",").map((s) => s.trim());
            const key = `${lat},${lon}`;

            if (!geoCache[key]) {
              try {
                const resp = await fetch(
                  `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`
                );
                const data = await resp.json();
                const road =
                  [
                    data.address?.road,
                    data.address?.neighbourhood,
                    data.address?.suburb,
                  ].find(Boolean) || "Unnamed Road";
                geoCache[key] = data.address?.house_number
                  ? `${road} ${data.address.house_number}`
                  : road;
              } catch (e) {
                geoCache[key] = "Unknown Road";
              }
            }

            updated[i] = {
              ...r,
              street_name: geoCache[key],
              location_address: geoCache[key],
            };
          })
        );
      }


      setAllReports([...updated]);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const nextPage = currentPage + 1;
    const res = await getReports({ page_size: 100, page: nextPage });
    if (res.success) {
      const newData = res.data?.results ?? [];
      const total   = res.data?.total   ?? 0;
      setAllReports((prev) => [...prev, ...newData]);
      setCurrentPage(nextPage);
      setHasMore(nextPage * 100 < total);
    }
    setLoadingMore(false);
  }, [loadingMore, hasMore, currentPage]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll, version]);

  const damageType = (r) => r.ai_damage_type ?? r.damage_type ?? "—";
  const severity = (r) => r.ai_severity ?? r.severity ?? "—";
  const dateStr = (r) =>
    r.created_at ? new Date(r.created_at).toLocaleDateString() : "—";

  const locationGroups = groupByLocation(allReports);
  const rowData = Object.entries(locationGroups).map(([key, data]) => ({
    key,
    street: data.street,
    barangay: data.brgy,
    reports: data.reports,
    total: data.reports.length,
    potholes: data.reports.filter(
      (r) => damageType(r).toLowerCase() === "pothole"
    ).length,
    cracks: data.reports.filter(
      (r) => damageType(r).toLowerCase() === "crack"
    ).length,
    critical: data.reports.filter(
      (r) =>
        severity(r).toLowerCase().includes("critical") &&
        !severity(r).toLowerCase().includes("non")
    ).length,
    latestDate: data.reports.map((r) => r.created_at).sort().reverse()[0],
  }));

  const filteredRows = rowData.filter((row) => {
    const q = filters.searchQuery.toLowerCase();
    const matchSearch =
      !q ||
      row.street.toLowerCase().includes(q) ||
      row.barangay.toLowerCase().includes(q) ||
      row.reports.some((r) =>
        (r.exact_address || "").toLowerCase().includes(q)
      );

    const matchType =
      filters.type === "All" ||
      (filters.type === "Pothole" && row.potholes > 0) ||
      (filters.type === "Crack" && row.cracks > 0);
    const matchSeverity =
      filters.severity === "All" ||
      (filters.severity === "Critical" && row.critical > 0) ||
      (filters.severity === "Non_Critical" && row.total - row.critical > 0);
    const matchStatus =
      filters.status === "All" ||
      row.reports.some((r) => r.status === filters.status);

    return matchSearch && matchType && matchSeverity && matchStatus;
  });

  return (
    <div className="asr-container">
      <div className="asr-filters-card">
        <div className="asr-header">
          <h2>Street Intelligence Matrix</h2>
          <RefreshButton />
          <span className="asr-total-badge">
            {allReports.length} Dispatches
          </span>
        </div>

        <div className="asr-filters-row">
          <div className="admin-filter-group" style={{ flex: 1 }}>
            <label>Search Address / Landmark</label>
            <input
              type="text"
              className="admin-search-input"
              placeholder="e.g. Rizal Ave, Block 4..."
              value={filters.searchQuery}
              onChange={(e) =>
                setFilters({ ...filters, searchQuery: e.target.value })
              }
            />
          </div>

          <div className="admin-filter-group">
            <label>Damage Type</label>
            <div className="admin-filter-buttons">
              {["All", "Crack", "Pothole"].map((t) => (
                <button
                  key={t}
                  className={filters.type === t ? "active" : ""}
                  onClick={() => setFilters({ ...filters, type: t })}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="admin-filter-group">
            <label>Severity</label>
            <div className="admin-custom-select">
              <select
                value={filters.severity}
                onChange={(e) =>
                  setFilters({ ...filters, severity: e.target.value })
                }
              >
                <option value="All">All Severity</option>
                <option value="non_critical">Non_Critical</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="admin-error-banner">{error}</div>}

      <div className="asr-table-card">
        <table className="asr-table">
          <thead>
            <tr>
              <th className="col-expand"></th>
              <th>Street Segment</th>
              <th>Barangay</th>
              <th>Total Issues</th>
              <th>Damage Spread</th>
              <th>Priority</th>
              <th>Latest Update</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7}><LoadingSkeleton label="Loading street reports" columns={7} /></td></tr>
            ) : filteredRows.length > 0 ? (
              filteredRows.map((row) => (
                <React.Fragment key={row.key}>
                  <tr
                    className={`asr-street-row ${
                      expandedRow === row.key ? "expanded" : ""
                    }`}
                    onClick={() =>
                      setExpandedRow((p) => (p === row.key ? null : row.key))
                    }
                  >
                    <td className="col-expand">
                      <ChevronRight
                        size={14}
                        className={`chevron ${
                          expandedRow === row.key ? "open" : ""
                        }`}
                      />
                    </td>
                    <td className="asr-street-name">
                      {isCoordinateString(row.street) ? (
                        <span style={{ color: "#888", fontStyle: "italic" }}>
                          Translating coordinates...
                        </span>
                      ) : (
                        row.street
                      )}
                    </td>
                    <td>{row.barangay}</td>
                    <td>
                      <span className="asr-total-pill">{row.total}</span>
                    </td>
                    <td>
                      <div className="asr-type-badges">
                        {row.potholes > 0 && (
                          <span className="type-badge pothole">
                            {row.potholes} Pothole
                            {row.potholes > 1 ? "s" : ""}
                          </span>
                        )}
                        {row.cracks > 0 && (
                          <span className="type-badge crack">
                            {row.cracks} Crack{row.cracks > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {row.critical > 0 ? (
                        <span className="sev-badge critical">
                          {row.critical} Critical
                        </span>
                      ) : (
                        <span className="sev-badge non_critical">Standard</span>
                      )}
                    </td>
                    <td>
                      {row.latestDate
                        ? new Date(row.latestDate).toLocaleDateString()
                        : "—"}
                    </td>
                  </tr>

                  {expandedRow === row.key && (
                    <>
                      <tr className="asr-child-header-row">
                        <td></td>
                        <td colSpan={6}>
                          <div className="asr-child-header">
                            <span>
                              Exact damage coordinates for{" "}
                              <strong>
                                {row.street}, {row.barangay}
                              </strong>
                            </span>
                          </div>
                        </td>
                      </tr>
                      {row.reports.map((r) => {
                        const displayAddress =
                          r.exact_address ||
                          r.street_name ||
                          r.location_address ||
                          "No address provided";

                        return (
                          <tr
                            key={r.id}
                            className="asr-child-row clickable-row"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(r);
                            }}
                          >
                            <td></td>
                            <td>
                              <strong className="asr-report-id">
                                #{String(r.id).padStart(4, "0")}
                              </strong>
                              <div
                                className="asr-exact-address"
                                title={displayAddress}
                              >
                                {displayAddress}
                              </div>
                            </td>
                            <td>
                              {r.latitude && r.longitude ? (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${r.latitude},${r.longitude}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="asr-map-link"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <MapPin size={14} /> View on Map
                                </a>
                              ) : (
                                <span className="asr-no-coords">
                                  No GPS Data
                                </span>
                              )}
                            </td>
                            <td>
                              <span
                                className={`type-badge ${damageType(
                                  r
                                ).toLowerCase()}`}
                              >
                                {damageType(r)}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`admin-severity ${severity(r)
                                  .toLowerCase()
                                  .replace(/[\s_]/g, "-")}`}
                              >
                                {severity(r)}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`admin-status ${r.status
                                  ?.toLowerCase()
                                  .replace(/[\s_]/g, "-")}`}
                              >
                                {STATUS_LABEL[r.status] ?? r.status}
                              </span>
                            </td>
                            <td>{dateStr(r)}</td>
                          </tr>
                        );
                      })}
                      <tr className="asr-spacer-row">
                        <td colSpan={7}></td>
                      </tr>
                    </>
                  )}
                </React.Fragment>
              ))
            ) : (
              <tr>
                <td colSpan="7" className="admin-no-data">
                  No locations match your parameters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="asr-load-more">
          <button
            className="asr-load-more-btn"
            onClick={loadMore}
            disabled={loadingMore}
          >
            {loadingMore
              ? "Loading…"
              : `Load more — showing ${allReports.length} of ${totalCount}`}
          </button>
        </div>
      )}

      {selectedReport && (
        <StreetReportModal
          report={selectedReport}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function StreetReportModal({ report: r, onClose }) {
  const damageType = r.ai_damage_type ?? r.damage_type ?? "—";
  const severity = r.ai_severity ?? r.severity ?? "—";
  const mediaUrl = submissionMedia(r)[0]?.file_url;
  const mediaType = submissionMedia(r)[0]?.media_type;
  const fullUrl = resolveMediaUrl(mediaUrl);
  const displayAddress =
    r.exact_address || r.street_name || r.location_address || "—";

  return (
    <ReportDialog label="Street reports" onClose={onClose}>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-btn" aria-label="Close" onClick={onClose}>
          <X size={20} />
        </button>
        <h3 className="modal-title">Report Details</h3>
        <div className="modal-body">
          <div className="modal-left">
            <div className="reporter-info">
              <div className="info-row">
                <strong>Report:</strong> Report#
                {String(r.id).padStart(3, "0")}
              </div>
              <div className="info-row">
                <strong>Reporter:</strong>{" "}
                {r.owner?.full_name ?? "Anonymous"}
              </div>
              <div className="info-row">
                <strong>Contact:</strong> {r.owner?.phone ?? "—"}
              </div>
            </div>
            <div className="info-card">
              <p>
                <strong>Damage Type:</strong> {damageType}
              </p>
              <p>
                <strong>Severity:</strong> {severity}
              </p>
              <p>
                <strong>Status:</strong>{" "}
                {STATUS_LABEL[r.status] ?? r.status}
              </p>
              <p>
                <strong>Additional Info:</strong>
              </p>
              <p className="additional-info">{r.description ?? "—"}</p>
            </div>
            <div className="location-info">
              <p>
                <strong>Exact Address:</strong> {displayAddress}
              </p>
              <p>
                <strong>Barangay:</strong> {r.barangay || "—"}
              </p>
              <p>
                <strong>City/Municipality:</strong>{" "}
                {r.municipality || "Malabon"}
              </p>
              <p>
                <strong>Coordinates:</strong>{" "}
                {r.latitude ? `${r.latitude}, ${r.longitude}` : "N/A"}
              </p>
            </div>
          </div>
          <div className="modal-right">
            <div className="modal-media">
              {hasSubmissionPhotos(r) ? <ReportEvidence report={r} /> : fullUrl ? (
                mediaType === "video" ? (
                  <video
                    src={fullUrl}
                    controls
                    style={{ width: "100%", borderRadius: 8 }}
                  />
                ) : (
                  <img
                    src={fullUrl}
                    alt="Report"
                    style={{
                      width: "100%",
                      borderRadius: 8,
                      objectFit: "cover",
                    }}
                  />
                )
              ) : (
                <div className="modal-no-media">No media attached</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
    </ReportDialog>
  );
}

export default AdminStreetReports;