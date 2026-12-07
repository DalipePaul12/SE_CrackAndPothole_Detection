import { useRequest } from "./useRequest";
import { useState } from "react";
import {
  updateMyProfile,
  changePassword,
} from "../api/users";

export function useUser() {
  const { data: profile, loading } = useRequest("/users/me");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const update = async (data) => {
    try {
      setSaving(true);
      setError(null);

      const res = await updateMyProfile(data);

      if (!res?.success) {
        throw new Error(res?.error || "Update failed");
      }

      return res.data;
    } catch (err) {
      setError(err.message || "Update failed");
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const updatePassword = async (current_password, new_password) => {
    try {
      setError(null);

      const res = await changePassword(current_password, new_password);

      if (!res?.success) {
        throw new Error(res?.error || "Password update failed");
      }

      return true;
    } catch (err) {
      setError(err.message || "Password update failed");
      return false;
    }
  };

  return {
    profile,
    loading,
    error,
    saving,
    update,
    updatePassword,
  };
}