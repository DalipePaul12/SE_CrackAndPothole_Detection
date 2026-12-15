import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { voiceCue } from "../utils/routeProgress";

export default function NavigationVoice({ route, turn, nearby, arrived, rerouting, active }) {
  const speech = window.speechSynthesis;
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const last = useRef({ route: null, key: null });
  const speak = useCallback((text) => {
    speech.cancel();
    const prompt = new SpeechSynthesisUtterance(text);
    prompt.lang = "en-US";
    prompt.onerror = ({ error }) => {
      if (error !== "canceled" && error !== "interrupted") setBlocked(true);
    };
    speech.speak(prompt);
  }, [speech]);

  const cue = arrived ? { key: "arrival", text: "You have reached the report pin." }
    : nearby ? { key: "nearby", text: "You are approaching the reported road damage." }
    : rerouting ? { key: "reroute", text: "Recalculating route." } : voiceCue(turn, route?.mode);
  const key = cue?.key;
  const text = cue?.text;

  useEffect(() => {
    if (!speech || !window.SpeechSynthesisUtterance) return;
    if (last.current.route !== route) {
      speech.cancel();
      last.current = { route, key: null };
    }
    if (!active || muted || blocked || !key) {
      speech.cancel();
      return;
    }
    if (last.current.key === key) return;
    last.current.key = key;
    speak(text);
  }, [active, blocked, key, muted, route, speak, speech, text]);

  useEffect(() => () => speech?.cancel(), [speech]);
  if (!speech || !window.SpeechSynthesisUtterance) return null;
  const silent = muted || blocked;
  return (
    <button type="button" aria-label={silent ? "Enable audio" : "Mute directions"} onClick={() => {
      if (silent) {
        setBlocked(false);
        setMuted(false);
        last.current = { route, key };
        speak(active && text ? text : "Voice guidance enabled.");
      } else setMuted(true);
    }}>
      {silent ? <VolumeX size={20} /> : <Volume2 size={20} />}
      {blocked && " Enable audio"}
    </button>
  );
}
