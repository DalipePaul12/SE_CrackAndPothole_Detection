// src/hooks/useContractorProjects.js
import { useState, useCallback } from "react";
import { assignedProjectsUrl, acceptProject, declineProject, completeProject } from "../api/contractor";
import { useRequest } from "./useRequest";

/**
 * Fetches contractor-assigned projects and exposes accept / decline / complete mutations.
 *
 * @param {Object}  options
 * @param {string=} options.statusFilter  Optional status_filter sent to the API.
 */
export function useContractorProjects({ statusFilter } = {}) {
  const { data, loading, error, refetch } = useRequest(assignedProjectsUrl({ status_filter: statusFilter }));
  const projects = Array.isArray(data?.results) ? data.results : Array.isArray(data) ? data : [];
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError,   setActionError]   = useState(null);

  // ── accept ─────────────────────────────────────────────────────────────────
  const accept = useCallback(async (projectId) => {
    setActionLoading(true);
    setActionError(null);
    const res = await acceptProject(projectId);
    setActionLoading(false);
    if (!res.success) {
      setActionError(res.error || "Failed to accept project.");
      return false;
    }
    return true;
  }, []);

  // ── decline ────────────────────────────────────────────────────────────────
  const decline = useCallback(async (projectId, reason) => {
    setActionLoading(true);
    setActionError(null);
    const res = await declineProject(projectId, reason);
    setActionLoading(false);
    if (!res.success) {
      setActionError(res.error || "Failed to decline project.");
      return false;
    }
    return true;
  }, []);

  // ── complete ───────────────────────────────────────────────────────────────
  const complete = useCallback(async (projectId, formData) => {
    setActionLoading(true);
    setActionError(null);
    const res = await completeProject(projectId, formData);
    setActionLoading(false);
    if (!res.success) {
      setActionError(res.error || "Failed to complete project.");
      return { success: false, error: res.error || "Failed to complete project." };
    }
    return { success: true };
  }, []);

  const clearActionError = useCallback(() => setActionError(null), []);

  return {
    projects,
    loading,
    error,
    refetch,
    accept,
    decline,
    complete,
    actionLoading,
    actionError,
    clearActionError,
  };
}
