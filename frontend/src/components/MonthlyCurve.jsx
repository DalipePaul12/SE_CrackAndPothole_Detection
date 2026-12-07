import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function MonthlyCurve({ data, name }) {
  return (
    <ResponsiveContainer width="100%" height={180}>
      <LineChart data={data} accessibilityLayer margin={{ top: 8, right: 16, left: -20, bottom: 0 }}>
        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Line type="monotone" dataKey="count" name={name} stroke="#155318" strokeWidth={2.5} dot={{ r: 4 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
