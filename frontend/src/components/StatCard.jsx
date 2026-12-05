export default function StatCard({ icon, label, value, accent }) {
  const Icon = icon;
  return (
    <div className={`cp-stat-card cp-stat-${accent}`}>
      <div className="cp-stat-icon"><Icon size={18} /></div>
      <div className="cp-stat-body">
        <span className="cp-stat-value">{value}</span>
        <span className="cp-stat-label">{label}</span>
      </div>
    </div>
  );
}
