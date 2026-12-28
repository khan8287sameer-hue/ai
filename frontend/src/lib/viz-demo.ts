/**
 * Illustrative preview datasets for the Intelligence Center.
 *
 * IMPORTANT: Everything in this file is synthetic and exists only to preview
 * advanced visual layouts without live telemetry. It is NEVER mixed with live
 * data. Demo mode is always explicitly labelled in the UI and every record
 * carries `is_demo` / `demo: true`.
 */

import type {
  ThreatCategory,
  ThreatEvent,
  ThreatGeoPoint,
  ThreatSeverity,
  VizEdge,
  VizGraphEvent,
  VizNode,
  VizTopology,
  VizWindow,
} from "./visualizations";
import { VIZ } from "./viz-theme";

export const DEMO_TOPOLOGY_NOTE =
  "Illustrative preview dataset — synthetic network, not live telemetry or real hosts.";
export const DEMO_THREATS_NOTE =
  "Illustrative preview dataset — synthetic threat events for UI preview only, not real telemetry.";

const HOUR = 3_600_000;

export function windowHours(window: VizWindow): number {
  switch (window) {
    case "24h":
      return 24;
    case "7d":
      return 168;
    case "30d":
      return 720;
    case "all":
      return Number.POSITIVE_INFINITY;
  }
}

// ---------------------------------------------------------------------------
// Illustrative topology
// ---------------------------------------------------------------------------

interface DemoNodeSeed {
  id: string;
  label: string;
  category: string;
  sublabel: string;
  description: string;
  weight: number;
  metadata?: Record<string, unknown>;
}

interface DemoEdgeSeed {
  source: string;
  target: string;
  kind: string;
  label: string;
  weight?: number;
  active?: boolean;
}

const DEMO_NODES: DemoNodeSeed[] = [
  {
    id: "core",
    label: "lab-core",
    category: "core",
    sublabel: "Preview fabric core · synthetic",
    description:
      "Root of the illustrative preview topology. This synthetic fabric exists only to demonstrate the interface and is not connected to any real network.",
    weight: 7,
  },
  { id: "gw-edge-01", label: "edge-gw-01", category: "gateway", sublabel: "Perimeter gateway", description: "Synthetic perimeter gateway for the illustrative preview fabric.", weight: 4 },
  { id: "gw-edge-02", label: "edge-gw-02", category: "gateway", sublabel: "Perimeter gateway", description: "Synthetic secondary perimeter gateway.", weight: 4 },
  { id: "fw-01", label: "fw-perimeter-a", category: "firewall", sublabel: "Perimeter firewall", description: "Synthetic perimeter firewall separating the preview DMZ segment.", weight: 4 },
  { id: "fw-02", label: "fw-segment-b", category: "firewall", sublabel: "Segment firewall", description: "Synthetic segmentation firewall for the preview data tier.", weight: 4 },
  { id: "cloud-sim-a", label: "cloud-vpc-sim", category: "cloud", sublabel: "Simulated cloud segment", description: "Synthetic cloud VPC used for cross-segment routing preview.", weight: 3 },
  { id: "cloud-sim-b", label: "object-store-sim", category: "cloud", sublabel: "Simulated object storage", description: "Synthetic object storage endpoint for backup telemetry preview.", weight: 3 },
  { id: "sw-agg-01", label: "sw-agg-01", category: "switch", sublabel: "Aggregation switch", description: "Synthetic aggregation switch for the preview application tier.", weight: 4 },
  { id: "sw-agg-02", label: "sw-agg-02", category: "switch", sublabel: "Aggregation switch", description: "Synthetic aggregation switch for the preview ops tier.", weight: 4 },
  { id: "app-01", label: "app-web-01", category: "server", sublabel: "Web application server", description: "Synthetic application server in the preview fleet.", weight: 4 },
  { id: "app-02", label: "app-api-01", category: "server", sublabel: "API server", description: "Synthetic API server in the preview fleet.", weight: 5 },
  { id: "app-03", label: "app-api-02", category: "server", sublabel: "API server", description: "Synthetic API server in the preview fleet.", weight: 4 },
  { id: "app-04", label: "app-web-02", category: "server", sublabel: "Web application server", description: "Synthetic application server in the preview fleet.", weight: 3 },
  { id: "build-01", label: "build-runner-01", category: "server", sublabel: "Build runner", description: "Synthetic build runner used for telemetry preview.", weight: 3 },
  { id: "queue-01", label: "queue-01", category: "server", sublabel: "Message queue", description: "Synthetic message queue node in the preview fleet.", weight: 3 },
  { id: "db-primary", label: "db-primary", category: "database", sublabel: "Primary datastore", description: "Synthetic primary database for the preview topology.", weight: 6 },
  { id: "db-replica", label: "db-replica", category: "database", sublabel: "Read replica", description: "Synthetic read replica for the preview topology.", weight: 4 },
  { id: "cache-01", label: "cache-01", category: "database", sublabel: "In-memory cache", description: "Synthetic cache node for the preview topology.", weight: 3 },
  { id: "ws-eng-01", label: "ws-eng-01", category: "endpoint", sublabel: "Engineering workstation", description: "Synthetic engineering workstation.", weight: 3 },
  { id: "ws-eng-02", label: "ws-eng-02", category: "endpoint", sublabel: "Engineering workstation", description: "Synthetic engineering workstation.", weight: 3 },
  { id: "ws-sec-01", label: "ws-sec-01", category: "endpoint", sublabel: "Security console", description: "Synthetic security operations console.", weight: 4 },
  { id: "ws-ops-01", label: "ws-ops-01", category: "endpoint", sublabel: "Operations workstation", description: "Synthetic operations workstation.", weight: 3 },
  { id: "laptop-sim-01", label: "laptop-sim-01", category: "endpoint", sublabel: "Remote laptop", description: "Synthetic remote laptop endpoint.", weight: 2 },
  { id: "kiosk-sim-02", label: "kiosk-sim-02", category: "endpoint", sublabel: "Lab kiosk", description: "Synthetic kiosk endpoint.", weight: 2 },
];

const DEMO_EDGES: DemoEdgeSeed[] = [
  { source: "core", target: "gw-edge-01", kind: "uplink", label: "WAN uplink" },
  { source: "core", target: "gw-edge-02", kind: "uplink", label: "WAN uplink" },
  { source: "core", target: "sw-agg-01", kind: "uplink", label: "fabric uplink" },
  { source: "core", target: "sw-agg-02", kind: "uplink", label: "fabric uplink" },
  { source: "core", target: "cloud-sim-a", kind: "routes", label: "cloud route" },
  { source: "core", target: "cloud-sim-b", kind: "routes", label: "backup route" },
  { source: "gw-edge-01", target: "fw-01", kind: "routes", label: "north-south traffic", active: true },
  { source: "gw-edge-02", target: "fw-02", kind: "routes", label: "north-south traffic" },
  { source: "fw-01", target: "sw-agg-01", kind: "inspects", label: "inspected segment", active: true },
  { source: "fw-02", target: "sw-agg-02", kind: "inspects", label: "inspected segment" },
  { source: "fw-01", target: "db-primary", kind: "protects", label: "data tier policy", active: true },
  { source: "fw-02", target: "db-replica", kind: "protects", label: "data tier policy" },
  { source: "sw-agg-01", target: "app-01", kind: "switches", label: "access port", active: true },
  { source: "sw-agg-01", target: "app-02", kind: "switches", label: "access port" },
  { source: "sw-agg-01", target: "build-01", kind: "switches", label: "access port" },
  { source: "sw-agg-01", target: "ws-eng-01", kind: "switches", label: "access port" },
  { source: "sw-agg-01", target: "ws-eng-02", kind: "switches", label: "access port" },
  { source: "sw-agg-01", target: "ws-sec-01", kind: "switches", label: "access port", active: true },
  { source: "sw-agg-02", target: "app-03", kind: "switches", label: "access port" },
  { source: "sw-agg-02", target: "app-04", kind: "switches", label: "access port" },
  { source: "sw-agg-02", target: "queue-01", kind: "switches", label: "access port", active: true },
  { source: "sw-agg-02", target: "ws-ops-01", kind: "switches", label: "access port" },
  { source: "sw-agg-02", target: "laptop-sim-01", kind: "switches", label: "wireless client" },
  { source: "sw-agg-02", target: "kiosk-sim-02", kind: "switches", label: "access port" },
  { source: "app-01", target: "db-primary", kind: "queries", label: "application queries", active: true },
  { source: "app-02", target: "db-primary", kind: "queries", label: "application queries" },
  { source: "app-03", target: "db-replica", kind: "queries", label: "read queries" },
  { source: "app-04", target: "db-replica", kind: "queries", label: "read queries" },
  { source: "app-02", target: "cache-01", kind: "queries", label: "cache reads", active: true },
  { source: "queue-01", target: "cache-01", kind: "queries", label: "job state" },
  { source: "app-02", target: "cloud-sim-a", kind: "routes", label: "cloud connector" },
  { source: "build-01", target: "cloud-sim-b", kind: "telemetry", label: "artifact backup", active: true },
  { source: "cloud-sim-a", target: "cloud-sim-b", kind: "peering", label: "private peering" },
  { source: "db-primary", target: "db-replica", kind: "replicates", label: "async replication", active: true },
  { source: "ws-sec-01", target: "fw-01", kind: "monitors", label: "policy console", active: true },
];

interface DemoEventSeed {
  node: string;
  type: string;
  title: string;
  description: string;
  status: "success" | "info" | "warning" | "error";
  hoursAgo: number;
  weight: number;
}

const DEMO_EVENTS: DemoEventSeed[] = [
  { node: "core", type: "network", title: "Fabric heartbeat OK", description: "Synthetic preview heartbeat across the illustrative fabric core.", status: "success", hoursAgo: 0.15, weight: 1 },
  { node: "ws-sec-01", type: "auth", title: "Console session opened", description: "Synthetic operator console session in the preview dataset.", status: "info", hoursAgo: 0.4, weight: 1 },
  { node: "fw-01", type: "alert", title: "Policy rule hit spike (simulated)", description: "Synthetic rule-hit burst used to preview warning states.", status: "warning", hoursAgo: 0.8, weight: 2 },
  { node: "app-02", type: "network", title: "API latency threshold (simulated)", description: "Synthetic latency alert on the preview API server.", status: "warning", hoursAgo: 1.2, weight: 1 },
  { node: "db-primary", type: "queries", title: "Query burst (simulated)", description: "Synthetic read/write burst on the preview datastore.", status: "success", hoursAgo: 1.9, weight: 3 },
  { node: "gw-edge-01", type: "network", title: "Uplink throughput peak (simulated)", description: "Synthetic throughput peak on the preview edge gateway.", status: "info", hoursAgo: 2.5, weight: 2 },
  { node: "build-01", type: "sync", title: "Artifact backup finished (simulated)", description: "Synthetic backup completion to preview object storage.", status: "success", hoursAgo: 3.4, weight: 1 },
  { node: "ws-eng-01", type: "auth", title: "Failed login (simulated)", description: "Synthetic failed authentication used to preview error states.", status: "error", hoursAgo: 4.6, weight: 1 },
  { node: "db-primary", type: "replication", title: "Replication lag (simulated)", description: "Synthetic replication lag between preview primary and replica.", status: "warning", hoursAgo: 6.1, weight: 2 },
  { node: "app-01", type: "network", title: "Request burst handled (simulated)", description: "Synthetic request burst handled by the preview web tier.", status: "success", hoursAgo: 8.3, weight: 2 },
  { node: "cloud-sim-a", type: "sync", title: "VPC route refresh (simulated)", description: "Synthetic route refresh in the preview cloud segment.", status: "info", hoursAgo: 10.5, weight: 1 },
  { node: "fw-02", type: "alert", title: "Blocked egress attempt (simulated)", description: "Synthetic egress block recorded by the preview segment firewall.", status: "error", hoursAgo: 12.2, weight: 2 },
  { node: "ws-ops-01", type: "auth", title: "Privilege elevation (simulated)", description: "Synthetic elevation event in the preview ops tier.", status: "info", hoursAgo: 14.8, weight: 1 },
  { node: "cache-01", type: "queries", title: "Cache eviction wave (simulated)", description: "Synthetic cache eviction activity in the preview dataset.", status: "warning", hoursAgo: 17.4, weight: 1 },
  { node: "queue-01", type: "sync", title: "Queue backlog drained (simulated)", description: "Synthetic queue backlog clearance.", status: "success", hoursAgo: 20.1, weight: 2 },
  { node: "kiosk-sim-02", type: "auth", title: "Device posture changed (simulated)", description: "Synthetic posture warning from a preview kiosk.", status: "warning", hoursAgo: 22.9, weight: 1 },
  { node: "gw-edge-02", type: "network", title: "BGP session flap (simulated)", description: "Synthetic route flap on the preview secondary gateway.", status: "warning", hoursAgo: 27.5, weight: 2 },
  { node: "app-03", type: "queries", title: "Replica failover test (simulated)", description: "Synthetic failover drill in the preview fleet.", status: "success", hoursAgo: 33.2, weight: 2 },
  { node: "ws-sec-01", type: "scan", title: "Preview sweep complete (simulated)", description: "Synthetic configuration sweep — not a real vulnerability scan.", status: "info", hoursAgo: 41.7, weight: 1 },
  { node: "db-replica", type: "replication", title: "Replica resynced (simulated)", description: "Synthetic replica resync in the preview dataset.", status: "success", hoursAgo: 52.4, weight: 1 },
  { node: "laptop-sim-01", type: "network", title: "VPN reconnect (simulated)", description: "Synthetic remote client reconnection.", status: "info", hoursAgo: 66.8, weight: 1 },
  { node: "app-04", type: "alert", title: "TLS certificate warning (simulated)", description: "Synthetic certificate expiry warning for preview.", status: "warning", hoursAgo: 81.2, weight: 1 },
  { node: "cloud-sim-b", type: "sync", title: "Retention policy applied (simulated)", description: "Synthetic retention job in preview object storage.", status: "success", hoursAgo: 104.6, weight: 1 },
  { node: "sw-agg-01", type: "network", title: "Port utilization high (simulated)", description: "Synthetic uplink utilization warning.", status: "warning", hoursAgo: 131.4, weight: 2 },
  { node: "build-01", type: "alert", title: "Runner disk pressure (simulated)", description: "Synthetic build runner disk pressure alert.", status: "error", hoursAgo: 158.9, weight: 1 },
];

/**
 * Build the illustrative topology dataset for the selected time window.
 * Events older than the window cutoff are omitted (same semantics as live).
 */
export function buildDemoTopology(
  window: VizWindow,
  nowMs: number = Date.now()
): VizTopology {
  const maxHours = windowHours(window);

  const activeNodes = new Map<string, number>();
  const events: VizGraphEvent[] = [];
  DEMO_EVENTS.forEach((seed, index) => {
    if (seed.hoursAgo > maxHours) return;
    const ts = new Date(nowMs - seed.hoursAgo * HOUR).toISOString();
    events.push({
      id: `demo-evt-${index + 1}`,
      type: seed.type,
      title: seed.title,
      description: seed.description,
      status: seed.status,
      timestamp: ts,
      entity_id: index + 1,
      node_id: seed.node,
    });
    activeNodes.set(seed.node, (activeNodes.get(seed.node) ?? 0) + seed.weight);
  });

  const nodes: VizNode[] = DEMO_NODES.map((seed) => ({
    id: seed.id,
    label: seed.label,
    category: seed.category,
    sublabel: seed.sublabel,
    description: seed.description,
    weight: seed.weight,
    recent_events: activeNodes.get(seed.id) ?? 0,
    degree: 0,
    metadata: {
      illustrative: true,
      ...(seed.metadata ?? {}),
    },
  }));

  const categoryCounts = new Map<string, number>();
  for (const node of nodes) {
    categoryCounts.set(node.category, (categoryCounts.get(node.category) ?? 0) + 1);
  }

  const edges: VizEdge[] = DEMO_EDGES.map((seed, index) => {
    const targetEvents = activeNodes.get(seed.target) ?? 0;
    const sourceEvents = activeNodes.get(seed.source) ?? 0;
    const recent = Math.max(targetEvents, Math.round((sourceEvents + targetEvents) / 2));
    return {
      id: `demo-edge-${index + 1}:${seed.source}->${seed.target}`,
      source: seed.source,
      target: seed.target,
      kind: seed.kind,
      label: seed.label,
      weight: seed.weight ?? 1,
      recent_events: recent,
      active: Boolean(seed.active && recent > 0),
      metadata: { illustrative: true },
    };
  });

  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  for (const node of nodes) {
    node.degree = degree.get(node.id) ?? 0;
  }

  return {
    generated_at: new Date(nowMs).toISOString(),
    window,
    data_source: "illustrative_preview_dataset",
    title: "Illustrative preview fabric topology",
    description: DEMO_TOPOLOGY_NOTE,
    nodes,
    edges,
    categories: [...categoryCounts.entries()]
      .map(([id, count]) => ({
        id,
        label: id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        count,
      }))
      .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    events: events.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    ),
    event_total: events.length,
    truncated: false,
    truncated_categories: [],
    not_available: [],
    is_demo: true,
    demo_note: DEMO_TOPOLOGY_NOTE,
  };
}

// ---------------------------------------------------------------------------
// Illustrative threat globe events
// ---------------------------------------------------------------------------

type CityKey =
  | "newyork"
  | "ashburn"
  | "sanjose"
  | "toronto"
  | "mexico"
  | "saopaulo"
  | "bogota"
  | "santiago"
  | "london"
  | "frankfurt"
  | "amsterdam"
  | "paris"
  | "kyiv"
  | "stockholm"
  | "madrid"
  | "warsaw"
  | "lagos"
  | "johannesburg"
  | "nairobi"
  | "cairo"
  | "dubai"
  | "riyadh"
  | "telaviv"
  | "istanbul"
  | "mumbai"
  | "singapore"
  | "tokyo"
  | "seoul"
  | "beijing"
  | "shanghai"
  | "sydney"
  | "jakarta"
  | "bengaluru"
  | "hongkong"
  | "taipei";

const CITIES: Record<
  CityKey,
  { label: string; country: string; region: string; lat: number; lon: number }
> = {
  newyork: { label: "New York", country: "United States", region: "North America", lat: 40.71, lon: -74.01 },
  ashburn: { label: "Ashburn", country: "United States", region: "North America", lat: 39.04, lon: -77.49 },
  sanjose: { label: "San Jose", country: "United States", region: "North America", lat: 37.34, lon: -121.89 },
  toronto: { label: "Toronto", country: "Canada", region: "North America", lat: 43.65, lon: -79.38 },
  mexico: { label: "Mexico City", country: "Mexico", region: "North America", lat: 19.43, lon: -99.13 },
  saopaulo: { label: "São Paulo", country: "Brazil", region: "South America", lat: -23.55, lon: -46.63 },
  bogota: { label: "Bogotá", country: "Colombia", region: "South America", lat: 4.71, lon: -74.07 },
  santiago: { label: "Santiago", country: "Chile", region: "South America", lat: -33.45, lon: -70.67 },
  london: { label: "London", country: "United Kingdom", region: "Europe", lat: 51.51, lon: -0.13 },
  frankfurt: { label: "Frankfurt", country: "Germany", region: "Europe", lat: 50.11, lon: 8.68 },
  amsterdam: { label: "Amsterdam", country: "Netherlands", region: "Europe", lat: 52.37, lon: 4.9 },
  paris: { label: "Paris", country: "France", region: "Europe", lat: 48.86, lon: 2.35 },
  kyiv: { label: "Kyiv", country: "Ukraine", region: "Europe", lat: 50.45, lon: 30.52 },
  stockholm: { label: "Stockholm", country: "Sweden", region: "Europe", lat: 59.33, lon: 18.07 },
  madrid: { label: "Madrid", country: "Spain", region: "Europe", lat: 40.42, lon: -3.7 },
  warsaw: { label: "Warsaw", country: "Poland", region: "Europe", lat: 52.23, lon: 21.01 },
  lagos: { label: "Lagos", country: "Nigeria", region: "Africa", lat: 6.52, lon: 3.38 },
  johannesburg: { label: "Johannesburg", country: "South Africa", region: "Africa", lat: -26.2, lon: 28.05 },
  nairobi: { label: "Nairobi", country: "Kenya", region: "Africa", lat: -1.29, lon: 36.82 },
  cairo: { label: "Cairo", country: "Egypt", region: "Africa", lat: 30.04, lon: 31.24 },
  dubai: { label: "Dubai", country: "UAE", region: "Middle East", lat: 25.2, lon: 55.27 },
  riyadh: { label: "Riyadh", country: "Saudi Arabia", region: "Middle East", lat: 24.71, lon: 46.68 },
  telaviv: { label: "Tel Aviv", country: "Israel", region: "Middle East", lat: 32.09, lon: 34.78 },
  istanbul: { label: "Istanbul", country: "Türkiye", region: "Middle East", lat: 41.01, lon: 28.98 },
  mumbai: { label: "Mumbai", country: "India", region: "Asia-Pacific", lat: 19.08, lon: 72.88 },
  singapore: { label: "Singapore", country: "Singapore", region: "Asia-Pacific", lat: 1.35, lon: 103.82 },
  tokyo: { label: "Tokyo", country: "Japan", region: "Asia-Pacific", lat: 35.68, lon: 139.69 },
  seoul: { label: "Seoul", country: "South Korea", region: "Asia-Pacific", lat: 37.57, lon: 126.98 },
  beijing: { label: "Beijing", country: "China", region: "Asia-Pacific", lat: 39.9, lon: 116.41 },
  shanghai: { label: "Shanghai", country: "China", region: "Asia-Pacific", lat: 31.23, lon: 121.47 },
  sydney: { label: "Sydney", country: "Australia", region: "Asia-Pacific", lat: -33.87, lon: 151.21 },
  jakarta: { label: "Jakarta", country: "Indonesia", region: "Asia-Pacific", lat: -6.21, lon: 106.85 },
  bengaluru: { label: "Bengaluru", country: "India", region: "Asia-Pacific", lat: 12.97, lon: 77.59 },
  hongkong: { label: "Hong Kong", country: "Hong Kong", region: "Asia-Pacific", lat: 22.32, lon: 114.17 },
  taipei: { label: "Taipei", country: "Taiwan", region: "Asia-Pacific", lat: 25.03, lon: 121.57 },
};

interface DemoThreatSeed {
  src: CityKey;
  dst?: CityKey;
  category: ThreatCategory;
  severity: ThreatSeverity;
  hoursAgo: number;
  count: number;
  title: string;
}

const DEMO_THREAT_SEEDS: DemoThreatSeed[] = [
  { src: "london", dst: "frankfurt", category: "ransomware", severity: "critical", hoursAgo: 0.4, count: 64, title: "Synthetic ransomware staging attempt" },
  { src: "tokyo", dst: "ashburn", category: "ddos", severity: "high", hoursAgo: 0.9, count: 4200, title: "Synthetic volumetric flood" },
  { src: "lagos", dst: "london", category: "phishing", severity: "medium", hoursAgo: 1.5, count: 38, title: "Synthetic credential phishing wave" },
  { src: "saopaulo", dst: "newyork", category: "intrusion", severity: "high", hoursAgo: 2.2, count: 12, title: "Synthetic intrusion probe" },
  { src: "singapore", dst: "sydney", category: "scanning", severity: "low", hoursAgo: 3.1, count: 91, title: "Synthetic service sweep" },
  { src: "kyiv", dst: "warsaw", category: "malware", severity: "high", hoursAgo: 4.4, count: 27, title: "Synthetic malware callback" },
  { src: "mumbai", dst: "singapore", category: "botnet", severity: "medium", hoursAgo: 5.2, count: 56, title: "Synthetic botnet C2 heartbeat" },
  { src: "ashburn", dst: "sanjose", category: "ddos", severity: "medium", hoursAgo: 5.8, count: 1800, title: "Synthetic reflection flood" },
  { src: "dubai", dst: "frankfurt", category: "intrusion", severity: "critical", hoursAgo: 6.5, count: 9, title: "Synthetic lateral movement attempt" },
  { src: "beijing", dst: "tokyo", category: "scanning", severity: "low", hoursAgo: 7.2, count: 140, title: "Synthetic port sweep" },
  { src: "amsterdam", dst: "paris", category: "phishing", severity: "high", hoursAgo: 8.4, count: 22, title: "Synthetic business email spoof" },
  { src: "johannesburg", dst: "lagos", category: "botnet", severity: "low", hoursAgo: 9.6, count: 33, title: "Synthetic bot enrolment" },
  { src: "newyork", dst: "toronto", category: "ransomware", severity: "high", hoursAgo: 10.8, count: 41, title: "Synthetic file encryption probe" },
  { src: "seoul", dst: "ashburn", category: "ddos", severity: "high", hoursAgo: 12.1, count: 3100, title: "Synthetic DNS amplification" },
  { src: "istanbul", dst: "frankfurt", category: "malware", severity: "medium", hoursAgo: 13.5, count: 18, title: "Synthetic dropper download" },
  { src: "santiago", dst: "saopaulo", category: "scanning", severity: "low", hoursAgo: 15.2, count: 76, title: "Synthetic admin-port probe" },
  { src: "singapore", dst: "hongkong", category: "intrusion", severity: "medium", hoursAgo: 17.8, count: 7, title: "Synthetic credential replay" },
  { src: "nairobi", dst: "dubai", category: "phishing", severity: "medium", hoursAgo: 19.4, count: 19, title: "Synthetic invoice fraud lure" },
  { src: "taipei", dst: "tokyo", category: "botnet", severity: "high", hoursAgo: 22.6, count: 48, title: "Synthetic IoT botnet burst" },
  { src: "frankfurt", dst: "amsterdam", category: "malware", severity: "medium", hoursAgo: 26.5, count: 11, title: "Synthetic wormable share probe" },
  { src: "sanjose", dst: "ashburn", category: "ransomware", severity: "critical", hoursAgo: 31.2, count: 29, title: "Synthetic backup deletion attempt" },
  { src: "london", dst: "madrid", category: "ddos", severity: "low", hoursAgo: 35.8, count: 900, title: "Synthetic UDP flood" },
  { src: "cairo", dst: "riyadh", category: "phishing", severity: "low", hoursAgo: 42.3, count: 14, title: "Synthetic payroll lure" },
  { src: "shanghai", dst: "singapore", category: "scanning", severity: "low", hoursAgo: 47.9, count: 220, title: "Synthetic web fingerprint sweep" },
  { src: "toronto", dst: "newyork", category: "intrusion", severity: "high", hoursAgo: 54.1, count: 6, title: "Synthetic RDP brute force" },
  { src: "bogota", dst: "mexico", category: "botnet", severity: "medium", hoursAgo: 61.4, count: 25, title: "Synthetic proxy botnet join" },
  { src: "stockholm", dst: "kyiv", category: "ddos", severity: "medium", hoursAgo: 69.8, count: 1500, title: "Synthetic NTP amplification" },
  { src: "bengaluru", dst: "dubai", category: "malware", severity: "high", hoursAgo: 78.3, count: 16, title: "Synthetic trojan callback" },
  { src: "paris", dst: "frankfurt", category: "phishing", severity: "medium", hoursAgo: 88.6, count: 27, title: "Synthetic OAuth consent lure" },
  { src: "jakarta", dst: "sydney", category: "intrusion", severity: "medium", hoursAgo: 99.2, count: 8, title: "Synthetic web shell upload" },
  { src: "warsaw", dst: "kyiv", category: "botnet", severity: "low", hoursAgo: 111.5, count: 21, title: "Synthetic botnet relay" },
  { src: "tokyo", dst: "seoul", category: "scanning", severity: "low", hoursAgo: 130.4, count: 58, title: "Synthetic SSH sweep" },
  { src: "newyork", dst: "london", category: "malware", severity: "medium", hoursAgo: 148.2, count: 9, title: "Synthetic loader heartbeat" },
  { src: "dubai", dst: "mumbai", category: "ransomware", severity: "high", hoursAgo: 172.6, count: 17, title: "Synthetic ransom note drop" },
  { src: "saopaulo", dst: "bogota", category: "phishing", severity: "low", hoursAgo: 199.3, count: 12, title: "Synthetic tax lure wave" },
  { src: "sydney", dst: "jakarta", category: "ddos", severity: "medium", hoursAgo: 231.7, count: 2200, title: "Synthetic SYN flood" },
  { src: "amsterdam", dst: "stockholm", category: "intrusion", severity: "medium", hoursAgo: 268.5, count: 5, title: "Synthetic API token abuse" },
  { src: "lagos", dst: "johannesburg", category: "scanning", severity: "low", hoursAgo: 304.1, count: 63, title: "Synthetic database port probe" },
  { src: "newyork", dst: "sanjose", category: "botnet", severity: "medium", hoursAgo: 356.8, count: 31, title: "Synthetic C2 rotation" },
  { src: "london", dst: "newyork", category: "ddos", severity: "medium", hoursAgo: 421.4, count: 760, title: "Synthetic HTTP flood" },
  { src: "kyiv", dst: "istanbul", category: "ransomware", severity: "high", hoursAgo: 498.2, count: 23, title: "Synthetic extortion attempt" },
  { src: "beijing", dst: "sydney", category: "botnet", severity: "medium", hoursAgo: 587.6, count: 44, title: "Synthetic credential stuffing" },
  { src: "taipei", dst: "singapore", category: "malware", severity: "high", hoursAgo: 664.3, count: 13, title: "Synthetic rootkit staging" },
  { src: "mexico", dst: "madrid", category: "phishing", severity: "low", hoursAgo: 910.5, count: 8, title: "Synthetic archived preview event" },
];

function toGeoPoint(key: CityKey): ThreatGeoPoint {
  const c = CITIES[key];
  return {
    label: c.label,
    country: c.country,
    region: c.region,
    lat: c.lat,
    lon: c.lon,
  };
}

/** Build synthetic illustrative threat events (never live telemetry). */
export function buildDemoThreats(nowMs: number = Date.now()): ThreatEvent[] {
  return DEMO_THREAT_SEEDS.map((seed, index) => {
    const source = toGeoPoint(seed.src);
    const target = seed.dst ? toGeoPoint(seed.dst) : undefined;
    return {
      id: `demo-threat-${index + 1}`,
      title: seed.title,
      category: seed.category,
      severity: seed.severity,
      timestamp: new Date(nowMs - seed.hoursAgo * HOUR).toISOString(),
      hoursAgo: seed.hoursAgo,
      source,
      target,
      count: seed.count,
      description: `${seed.title} — synthetic ${seed.category} event in ${source.label}, ${source.country}. Generated for interface preview only; no real attack, victim or telemetry is represented.`,
      demo: true,
    };
  });
}

export const DEMO_THREAT_CATEGORY_LABELS: Record<ThreatCategory, string> = {
  malware: "Malware",
  ransomware: "Ransomware",
  phishing: "Phishing",
  botnet: "Botnet",
  intrusion: "Intrusion",
  ddos: "DDoS",
  scanning: "Scanning",
};

export const VIZ_DEMO_ACCENT = VIZ.orange;
