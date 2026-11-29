"""Print the supported Snap2Fix token pairings and fail on insufficient contrast."""
import re
from pathlib import Path

css = (Path(__file__).resolve().parents[1] / "src/styles/tokens.css").read_text(encoding="utf-8")
light, dark = css.split("body.dark {")
pattern = r"--([\w-]+):\s*([^;]+);"
day = dict(re.findall(pattern, light))
night = {**day, **dict(re.findall(pattern, dark))}


def color(tokens, name, base="card"):
    value = tokens[name]
    if value.startswith("var("):
        return color(tokens, value[6:-1], base)
    if value.startswith("rgba("):
        r, g, b, alpha = map(float, value[5:-1].split(","))
        return [channel * alpha + under * (1-alpha)
                for channel, under in zip((r, g, b), color(tokens, base))]
    return [int(value[i:i+2], 16) for i in (1, 3, 5)]


def luminance(rgb):
    channels = [v / 255 for v in rgb]
    linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055)**2.4 for v in channels]
    return sum(v * weight for v, weight in zip(linear, (.2126, .7152, .0722)))


def contrast(tokens, fg, bg):
    a, b = sorted(luminance(color(tokens, key)) for key in (fg, bg))
    return (b + .05) / (a + .05)


surfaces = "bg bg-secondary card card-hover input-bg notif-card-bg notif-panel-bg notif-unread-bg primary-subtle primary-subtle2".split()
inks = "text subtext text-muted link link-hover primary status-pending status-verified status-progress status-resolved status-declined".split()
pairs = [(fg, bg, 4.5) for fg in inks for bg in surfaces]
pairs += [(fg, fg + "-bg", 4.5) for fg in ("info", "success", "warning", "danger")]
pairs += [("severity-" + fg, bg, 4.5) for fg, bg in
          (("minor", "success-bg"), ("moderate", "warning-bg"), ("severe", "danger-bg"), ("critical", "severity-critical-bg"))]
pairs += [("text-inverse", bg, 4.5) for bg in ("primary", "primary-hover", "primary-light")]
pairs += [("badge-text", "badge-bg", 4.5), ("input-border", "input-bg", 3)]
print("| Foreground | Surface | Light | Dark |")
print("|---|---|---:|---:|")
failed = False
for fg, bg, minimum in pairs:
    ratios = [contrast(theme, fg, bg) for theme in (day, night)]
    failed |= min(ratios) < minimum
    print(f"| {fg} | {bg} | {ratios[0]:.2f} | {ratios[1]:.2f} |")
raise SystemExit(int(failed))
