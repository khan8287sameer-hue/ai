/**
 * Visual language tokens for the Intelligence Center.
 *
 * Palette: neon green core with electric cyan, blue, purple, magenta, orange
 * and red accents. Glow is used deliberately (halos on key nodes only).
 */

export const VIZ = {
  green: "#00ff88",
  cyan: "#22e4ff",
  blue: "#4f8cff",
  purple: "#a78bfa",
  magenta: "#ff4fd8",
  orange: "#ffb020",
  red: "#ff5c6c",
  yellow: "#facc15",
  teal: "#2dd4bf",
  pink: "#f472b6",
  slate: "#7c8aa0",
  text: "#e5e7eb",
  textDim: "#9aa4b5",
  bg: "#070a0f",
  panel: "#0b1017",
} as const;

export const VIZ_PALETTE_ORDER: string[] = [
  VIZ.green,
  VIZ.cyan,
  VIZ.blue,
  VIZ.purple,
  VIZ.magenta,
  VIZ.orange,
  VIZ.red,
  VIZ.teal,
  VIZ.pink,
  VIZ.yellow,
];

/** Colors shared by every graph (neural matrix + workspace topology). */
export const CATEGORY_COLORS: Record<string, string> = {
  // neural graph
  core: VIZ.green,
  model: VIZ.cyan,
  agent: VIZ.purple,
  tool: VIZ.orange,
  task: VIZ.blue,
  // topology categories
  project: VIZ.pink,
  conversation: VIZ.blue,
  message: VIZ.slate,
  file: "#94a3b8",
  knowledge: "#e879f9",
  memory: "#fb7185",
  skill: VIZ.teal,
  git: VIZ.yellow,
  // illustrative preview categories (never mixed with live data)
  gateway: VIZ.cyan,
  firewall: VIZ.red,
  server: VIZ.blue,
  database: VIZ.purple,
  endpoint: VIZ.teal,
  cloud: VIZ.orange,
  switch: VIZ.green,
};

const FALLBACK_COLORS = VIZ_PALETTE_ORDER;

export function categoryColor(category: string, index = 0): string {
  return (
    CATEGORY_COLORS[category] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length]
  );
}

export const ACTIVITY_TYPE_COLORS: Record<string, string> = {
  tool: VIZ.orange,
  agent: VIZ.purple,
  conversation: VIZ.blue,
  knowledge: "#e879f9",
  skill: VIZ.teal,
  memory: "#fb7185",
  project: VIZ.pink,
};

export const STATUS_COLORS: Record<string, string> = {
  success: VIZ.green,
  info: VIZ.cyan,
  warning: VIZ.orange,
  error: VIZ.red,
};

export const SEVERITY_COLORS: Record<string, string> = {
  critical: "#ff4d6d",
  high: VIZ.orange,
  medium: VIZ.yellow,
  low: "#38bdf8",
};

export const THREAT_CATEGORY_COLORS: Record<string, string> = {
  malware: "#ff4d6d",
  ransomware: VIZ.magenta,
  phishing: VIZ.orange,
  botnet: VIZ.purple,
  intrusion: VIZ.cyan,
  ddos: VIZ.blue,
  scanning: VIZ.teal,
};

export const ACTIVITY_TYPE_ORDER: string[] = [
  "tool",
  "agent",
  "conversation",
  "knowledge",
  "skill",
  "memory",
  "project",
];

export function colorWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return hex;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    notation: value >= 10000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  return `${(bytes / Math.pow(1024, exp)).toFixed(exp >= 3 ? 1 : 0)} ${units[exp]}`;
}

export function formatClock(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTimeFromNow(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diff = Date.now() - t;
  const abs = Math.abs(diff);
  const future = diff < 0;
  const mins = Math.floor(abs / 60000);
  let label: string;
  if (mins < 1) label = "just now";
  else if (mins < 60) label = `${mins}m`;
  else if (mins < 1440) label = `${Math.floor(mins / 60)}h`;
  else label = `${Math.floor(mins / 1440)}d`;
  if (label === "just now") return label;
  return future ? `in ${label}` : `${label} ago`;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Replace raw record ids in labels with a quieter suffix. */
export function prettyEventType(type: string): string {
  return titleCase(type);
}
