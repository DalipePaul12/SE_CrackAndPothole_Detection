import { useRef, useState } from "react";
import { ClipboardList, LayoutDashboard, MapPin, Bell, Ellipsis } from "lucide-react";
import { useDarkMode } from "../hooks/useDarkMode";
import ReportDialog from "../components/ReportDialog";
import SeverityBadge from "../components/SeverityBadge";
import { SkeletonTableRow } from "../components/SkeletonRow";
import { RepairFeedback } from "../components/RepairTracking";
import ReportProgressTracker from "../components/ReportProgressTracker";
import NotificationSummary from "../components/NotificationSummary";
import Toast from "../components/Toast";
import StatCard from "../components/StatCard";
import "./SystemSample.css";

const states = ["Ready", "Loading", "Empty", "Error"];
const statuses = ["Pending", "Verified", "In progress", "Resolved", "Declined"];
const statusTokens = ["pending", "verified", "progress", "resolved", "declined"];
const navigation = [["Dashboard", LayoutDashboard], ["Projects", ClipboardList], ["Map", MapPin], ["Alerts", Bell], ["More", Ellipsis]];
const colors = ["bg", "bg-secondary", "card", "text", "subtext", "text-muted", "primary", "success", "warning", "danger", "info"];
const messages = { success: "Sample saved.", error: "Sample could not be saved.", info: "Sample ready for review." };

export default function SystemSample() {
  const { isDark, toggle } = useDarkMode();
  const [state, setState] = useState("Ready");
  const [dialog, setDialog] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [section, setSection] = useState("Dashboard");
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  function notify(type) {
    const item = { id: ++nextId.current, type };
    setToasts(items => [...items, item]);
  }
  function selectTab(event, index) {
    const next = { ArrowRight: (index + 1) % states.length, ArrowLeft: (index + 3) % states.length, Home: 0, End: states.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setState(states[next]);
    document.getElementById("tab-" + states[next]).focus();
  }
  return <main className="system-sample">
    <header className="sample-heading"><div><h1>Design system</h1><p>Snap2Fix / Malabon City</p></div>
      <button aria-pressed={isDark} onClick={toggle}>Dark theme</button></header>
    <section><h2>Theme tokens</h2><ul className="sample-swatches">{colors.map(color =>
      <li key={color}><i style={{ background: "var(--" + color + ")" }} />{color}</li>)}</ul></section>
    <section><h2>Report review</h2>
      <div className="sample-tools"><StatCard icon={ClipboardList} label="Example statuses" value={statuses.length} accent="primary" />
      <button className="sample-primary" onClick={() => setDialog("Report details")}>Open report dialog</button></div>
      <div role="tablist" aria-label="Report list state" className="sample-tabs">{states.map((name, index) =>
        <button id={"tab-" + name} key={name} role="tab" aria-selected={state === name} aria-controls="report-panel"
          tabIndex={state === name ? 0 : -1} onKeyDown={event => selectTab(event, index)} onClick={() => setState(name)}>{name}</button>)}</div>
      <div role="tabpanel" tabIndex={0} id="report-panel" aria-labelledby={"tab-" + state}>
        {state === "Ready" && <table><caption>Report status and severity examples</caption><thead><tr><th>Status</th><th>Severity</th></tr></thead>
          <tbody>{statuses.map((status, i) => <tr key={status}><td data-label="Status"><span className="sample-status" style={{color: "var(--status-" + statusTokens[i] + ")"}}>{status}</span></td>
            <td data-label="Severity"><SeverityBadge severity={["low", "moderate", "high", "critical", "non_critical"][i]} showDamage={false} /></td></tr>)}</tbody></table>}
        {state === "Loading" && <div role="status">Loading reports<SkeletonTableRow cols={[1, 1]} /></div>}
        {state === "Empty" && <><ReportProgressTracker reports={[]} /><NotificationSummary reports={[]} /></>}
        {state === "Error" && <RepairFeedback view={{error: "Sample reports could not load.", refresh: () => setState("Ready")}} />}
      </div></section>
    <section><h2>Notifications</h2><div className="sample-tools">{Object.keys(messages).map(type =>
      <button key={type} onClick={() => notify(type)}>Show {type}</button>)}</div></section>
    <section><h2>Contractor navigation</h2><nav className="sample-nav" aria-label="Contractor preview">{navigation.map(item => {
      const [name, Icon] = item;
      return <button key={name} aria-pressed={section === name} onClick={() => name === "More" ? setDialog("More destinations") : setSection(name)}><Icon aria-hidden="true" size={19}/>{name}</button>;})}</nav>
      <p role="status">Selected destination: {section}</p></section>
    <aside className="sample-toasts" aria-label="Notifications">{toasts.map(({id, type}) =>
      <Toast key={id} id={id} type={type} onDismiss={key => setToasts(items => items.filter(item => item.id !== key))}>{messages[type]}</Toast>)}</aside>
    {dialog && <ReportDialog panel label={dialog} onClose={() => setDialog("")}>
      {dialog === "More destinations" ? <div className="sample-tools">{["Completed", "My profile"].map(name =>
        <button key={name} onClick={() => {setSection(name); setDialog("");}}>{name}</button>)}</div> :
        <form onSubmit={event => {event.preventDefault(); setConfirm(true);}}>
          <label>Street<input placeholder="Street name" /></label>
          <label>Damage type<select><option>Pothole</option><option>Crack</option></select></label>
          <label>Review notes<textarea rows={6} /></label>
          <button className="sample-primary">Review confirmation</button>
        </form>}
      {confirm && <ReportDialog panel label="Confirm review" onClose={() => setConfirm(false)}>
        <p>Save this review in the sample?</p><button onClick={() => {setConfirm(false); setDialog(""); notify("success");}}>Confirm review</button>
      </ReportDialog>}
    </ReportDialog>}
  </main>;
}
