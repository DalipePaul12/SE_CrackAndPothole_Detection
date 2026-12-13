import { useState } from 'react';
import { generateReportSummary } from '../api/reports.js';

export function useReportSummary(reportId) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const { success, data, error: apiError } = await generateReportSummary(reportId);
      if (!success || !data?.ai_summary) throw new Error(apiError || 'Could not generate a summary. Please try again.');
      setSummary(data.ai_summary);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  return { summary, loading, error, fetchSummary };
}
