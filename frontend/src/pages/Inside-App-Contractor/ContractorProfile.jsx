import { peek } from "../../api/requestCache";
import { useCacheRevision } from "../../hooks/useCacheRevision";
import Toast from "../../components/Toast";
import StatCard from "../../components/StatCard";

import { useState, useEffect, useCallback } from "react";
import {
  User,
  Phone,
  MapPin,
  Calendar,
  Pencil,
  ShieldCheck,
  Wrench,
  CheckSquare,
  ClipboardList,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { prepareProfilePicture } from "../../utils/profilePicture";
import { SignInEmail } from "../Inside-App-User/Settings";
import { getMyProfile, updateMyProfile } from "../../api/users";
import { updateAvailability } from "../../api/contractor";
import { useContractorProjects } from "../../hooks/useContractorProjects";
import "./ContractorProfile.css";

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" }) : "—";

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="cp-info-row">
      <Icon size={15} className="cp-info-icon" />
      <span className="cp-info-label">{label}</span>
      <span className="cp-info-value">{value || "—"}</span>
    </div>
  );
}

export default function ContractorProfile() {
  const version = useCacheRevision("users");
  const cached = peek("/users/me")?.data;
  const [profile,  setProfile]  = useState(cached ?? null);
  const [loading,  setLoading]  = useState(!cached);
  const [error,    setError]    = useState(null);

  // Optimistic toggle state — initialised once profile loads
  const [available, setAvailable] = useState(cached?.is_available !== false);
  const [toggling,  setToggling]  = useState(false);
  const [toastMsg,  setToastMsg]  = useState(null);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const { projects } = useContractorProjects();

  // ── Derived stats ──────────────────────────────────────────────────────────
  const totalProjects     = projects.length;
  const activeProjects    = projects.filter(p => p.status?.toUpperCase() === "IN_PROGRESS").length;
  const completedProjects = projects.filter(p => p.status?.toUpperCase() === "COMPLETED").length;

  // ── Load profile ───────────────────────────────────────────────────────────
  const loadProfile = useCallback(async () => {

    setError(null);
    const res = await getMyProfile();
    setLoading(false);
    if (res.success) {
      setProfile(res.data);
      // NULL from API → treat as available
      setAvailable(res.data.is_available !== false);
    } else {
      setError(res.error ?? "Could not load profile.");
    }
  }, []);

  useEffect(() => { loadProfile(); }, [loadProfile, version]);

  // ── Show a transient toast ─────────────────────────────────────────────────
  const showToast = useCallback((message, type) => {
    setToastMsg({ id: crypto.randomUUID(), message, type });
  }, []);

  // ── Toggle availability ────────────────────────────────────────────────────
  const handleToggle = useCallback(async () => {
    if (toggling) return;
    const next = !available;
    setAvailable(next);     // optimistic
    setToggling(true);
    const res = await updateAvailability(next);
    setToggling(false);
    if (res?.success || res?.data?.is_available !== undefined) {
      showToast(next ? "You are now available for new projects." : "You are now marked as busy.", "success");
    } else {
      setAvailable(!next);  // rollback
      showToast("Failed to update availability. Please try again.", "error");
    }
  }, [available, toggling, showToast]);

  async function saveChanges(payload) {
    const result = await updateMyProfile(payload);
    if (!result.success) throw new Error(result.error || "Could not save your profile.");
    setProfile(result.data);
  }

  async function saveContact(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    for (const field of Object.keys(values)) values[field] = values[field].trim() || null;
    setSaving(true);
    try {
      await saveChanges(values);
      setEditing(false);
      showToast("Contact information saved.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function changePhoto(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      await saveChanges({ profile_picture_url: await prepareProfilePicture(file) });
      showToast("Profile picture updated.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setUploading(false);
    }
  }

  // ── Location string ────────────────────────────────────────────────────────
  const locationStr = profile
    ? [profile.street, profile.barangay, profile.city, profile.country]
        .filter(Boolean)
        .join(", ") || "—"
    : "—";

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="cp-page" role="status" aria-label="Loading profile">
        <div className="cp-skeleton-block" />
        <div className="cp-skeleton-block short" />
        <div className="cp-skeleton-block" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="cp-page">
        <div className="cp-error-state">
          <AlertCircle size={22} />
          <span>{error}</span>
          <button className="cp-retry-btn" onClick={loadProfile}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cp-page">
      {/* ── Transient toast ──────────────────────────────────────────────── */}
      {toastMsg && (
        <div className="cp-toast">
          <Toast key={toastMsg.id} id={toastMsg.id} type={toastMsg.type} duration={3000}
            onDismiss={id => setToastMsg(current => current?.id === id ? null : current)}>
            {toastMsg.message}
          </Toast>
        </div>
      )}

      {/* ── Profile hero card ─────────────────────────────────────────────── */}
      <div className="cp-hero-card">
        <label className="cp-avatar" title="Change profile photo">
          {profile?.profile_picture_url ? (
            <img src={profile.profile_picture_url} alt={profile.full_name} />
          ) : (
            <div className="cp-avatar-fallback">
              <User size={32} />
            </div>
          )}
          <span className="cp-avatar-pencil"><Pencil size={13} aria-hidden="true" /></span>
          <input type="file" aria-label="Change profile photo" accept="image/jpeg,image/png"
            onChange={changePhoto} disabled={uploading} aria-busy={uploading} />
        </label>

        <div className="cp-hero-info">
          <h1 className="cp-name">{profile?.full_name || "Contractor"}</h1>
          <div className="cp-role-badge">
            <ShieldCheck size={12} />
            <span>Contractor</span>
          </div>
          <p className="cp-member-since">
            Member since {fmtDate(profile?.created_at)}
          </p>
        </div>

        {/* ── Availability toggle ───────────────────────────────────────── */}
        <div className="cp-availability-block">
          <div className="cp-avail-label-row">
            <span className="cp-avail-label">Availability</span>
            <span className={`cp-avail-chip ${available ? "avail-on" : "avail-off"}`}>
              {available ? "Available" : "Busy"}
            </span>
          </div>
          <p className="cp-avail-hint">
            {available
              ? "Admins can assign you to new projects."
              : "You will not appear in the available-contractors list."}
          </p>
          <button
            className={`cp-toggle-btn ${available ? "on" : "off"}`}
            onClick={handleToggle}
            disabled={toggling}
            aria-label={available ? "Mark as busy" : "Mark as available"}
          >
            <span className="cp-toggle-knob" />
          </button>
        </div>
      </div>

      {/* ── Stats strip ───────────────────────────────────────────────────── */}
      <div className="cp-stats-strip">
        <StatCard icon={ClipboardList} label="Total Assigned"  value={totalProjects}     accent="primary" />
        <StatCard icon={Wrench}        label="In Progress"     value={activeProjects}     accent="warning" />
        <StatCard icon={CheckSquare}   label="Completed"       value={completedProjects}  accent="success" />
      </div>

      {/* ── Contact & location info ────────────────────────────────────────── */}
      <div className="cp-section-card">
        <h2 className="cp-section-title">Contact Information</h2>
        <SignInEmail email={profile?.email} showToast={showToast} />
        {editing ? <form className="cp-contact-form" onSubmit={saveContact}>
          {[
            ["contact_number", "Contact number", 20],
            ["street", "Street", 200],
            ["barangay", "Barangay", 100],
            ["city", "City", 100],
          ].map(([name, label, maxLength]) => (
            <label key={name}>{label}
              <input name={name} type={name === "contact_number" ? "tel" : "text"}
                maxLength={maxLength} defaultValue={profile?.[name] || ""} disabled={saving} />
            </label>
          ))}
          <div>
            <button type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button>
            <button type="button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form> : <>
        <div className="cp-info-list">
          <InfoRow icon={Phone}    label="Contact Number" value={profile?.contact_number} />
          <InfoRow icon={MapPin}   label="Location"       value={locationStr} />
          <InfoRow icon={Calendar} label="Member Since"   value={fmtDate(profile?.created_at)} />
        </div>
          <button className="cp-edit-contact" aria-label="Edit contact information" onClick={() => setEditing(true)}>Edit</button>
        </>}
      </div>

      {/* ── Account status ────────────────────────────────────────────────── */}
      <div className="cp-section-card">
        <h2 className="cp-section-title">Account Status</h2>
        <div className="cp-status-chips">
          <span className={`cp-status-chip ${profile?.is_active ? "chip-success" : "chip-danger"}`}>
            {profile?.is_active ? "Active" : "Inactive"}
          </span>
          <span className={`cp-status-chip ${profile?.is_verified ? "chip-success" : "chip-warning"}`}>
            {profile?.is_verified ? "Verified" : "Unverified"}
          </span>
          <span className={`cp-status-chip ${available ? "chip-success" : "chip-warning"}`}>
            {available ? "Available" : "Busy"}
          </span>
        </div>
      </div>
    </div>
  );
}
