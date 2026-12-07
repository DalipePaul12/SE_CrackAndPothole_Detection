import { useAuthContext } from "../pages/Contexts/AuthContext";
import "./DashboardGreeting.css";

export default function DashboardGreeting({ role }) {
  const { user } = useAuthContext();
  if (!user) return null;

  const firstName = user.full_name?.trim().split(/\s+/)[0];
  const message = `Hi ${role}${firstName ? ` ${firstName}` : ""}!`;
  return (
    <p className="dashboard-greeting">
      <span className="sr-only">{message}</span>
      <span aria-hidden="true" key={message}>
        {Array.from(message, (letter, index) => (
          <span className="greeting-letter" key={index} style={{ animationDelay: `${index * 42}ms` }}>
            {letter}
          </span>
        ))}
      </span>
    </p>
  );
}
