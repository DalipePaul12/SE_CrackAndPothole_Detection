export async function submissionSummary(firstPage, total, fetchPage, now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", year: "numeric", month: "short",
  });
  const localMonth = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", year: "numeric", month: "numeric",
  }).formatToParts(now);
  const year = Number(localMonth.find(part => part.type === "year").value);
  const monthIndex = Number(localMonth.find(part => part.type === "month").value) - 1;
  const months = new Map();
  for (let offset = 5; offset >= 0; offset--) {
    const date = new Date(Date.UTC(year, monthIndex - offset, 15));
    const key = formatter.format(date);
    months.set(key, { label: key.split(" ")[0], count: 0 });
  }

  const counts = { pending: 0, in_progress: 0, resolved: 0 };
  const seen = new Set();
  function count(rows) {
    for (const report of rows) {
      if (seen.has(report.id)) continue;
      seen.add(report.id);
      const status = report.status.toLowerCase();
      counts[status] = (counts[status] ?? 0) + 1;
      const month = months.get(formatter.format(new Date(report.created_at)));
      if (month) month.count++;
    }
  }

  if (firstPage.length === total) {
    count(firstPage);
  } else {
    const pageSize = 100;
    for (let page = 1; ; page++) {
      const result = await fetchPage({ page, page_size: pageSize });
      if (!result.success) throw new Error("Could not load submissions.");
      count(result.data.results);
      if (page * pageSize >= result.data.total) {
        if (seen.size !== result.data.total) throw new Error("Submissions changed during loading.");
        break;
      }
    }
  }
  return { ...counts, total: seen.size, months: [...months.values()] };
}
