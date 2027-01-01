"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import {
  Plus,
  RefreshCw,
  Search,
  X,
  Shield,
  Globe,
  Network,
  Database,
  Link,
  ExternalLink,
  Clipboard,
  AlertCircle,
  CheckCircle,
  Terminal,
  BarChart3,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createOsintInvestigation,
  createOsintEntity,
  createOsintRelationship,
  createOsintObservation,
  createOsintEvidence,
  createOsintProviderConfig,
  deleteOsintInvestigation,
  getOsintDashboard,
  getOsintInvestigation,
  listOsintAuditEvents,
  listOsintCollectionJobs,
  listOsintEntities,
  listOsintEvidence,
  listOsintInvestigations,
  listOsintObservations,
  listOsintProviderConfigs,
  listOsintRelationships,
  type Investigation,
  type InvestigationCreate,
  type Entity,
  type EntityCreate,
  type Relationship,
  type RelationshipCreate,
  type Observation,
  type ObservationCreate,
  type EvidenceItem,
  type EvidenceCreate,
  type CollectionJob,
  type ProviderConfig,
  type OsintDashboard,
  type AuditEvent,
} from "@/lib/osint";
import { EmptyState, LoadingState, ErrorState } from "@/components/ui/empty-state";

type TabKey =
  | "dashboard"
  | "investigations"
  | "entities"
  | "relationships"
  | "observations"
  | "evidence"
  | "providers"
  | "audit";

const TABS: { key: TabKey; label: string }[] = [
  { key: "dashboard", label: "Dashboard" },
  { key: "investigations", label: "Investigations" },
  { key: "entities", label: "Entities" },
  { key: "relationships", label: "Relationships" },
  { key: "observations", label: "Observations" },
  { key: "evidence", label: "Evidence Vault" },
  { key: "providers", label: "Providers" },
  { key: "audit", label: "Audit Log" },
];

const SEVERITY_COLORS: Record<string, string> = {
  low: "border-border bg-surface text-text-secondary",
  medium: "border-viz-amber/30 bg-viz-amber/10 text-viz-amber",
  high: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
  critical: "border-viz-red/30 bg-viz-red/10 text-viz-red",
};

function statusVariant(status: string): "default" | "secondary" | "success" | "warning" | "destructive" {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
    case "cancelled":
      return "destructive";
    case "pending":
    case "running":
    case "authorized":
      return "warning";
    default:
      return "secondary";
  }
}

export default function OsintPage() {
  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");

  // Dashboard state
  const [dashboard, setDashboard] = useState<OsintDashboard | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);

  // Investigations state
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [investigationsLoading, setInvestigationsLoading] = useState(true);
  const [invError, setInvError] = useState<string | null>(null);
  const [newInvOpen, setNewInvOpen] = useState(false);
  const [newInvLoading, setNewInvLoading] = useState(false);
  const [newInvName, setNewInvName] = useState("");
  const [newInvTarget, setNewInvTarget] = useState("");
  const [newInvTargetType, setNewInvTargetType] = useState("domain");
  const [newInvType, setNewInvType] = useState<"passive" | "authorized_active">("passive");
  const [newInvDesc, setNewInvDesc] = useState("");

  // Selected investigation detail
  const [selectedInvId, setSelectedInvId] = useState<string | null>(null);
  const [selectedInv, setSelectedInv] = useState<Investigation | null>(null);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await getOsintDashboard();
      setDashboard(data);
    } catch (err) {
      console.error("Failed to load dashboard", err);
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  const loadInvestigations = useCallback(async () => {
    setInvestigationsLoading(true);
    setInvError(null);
    try {
      const data = await listOsintInvestigations();
      setInvestigations(data.items || []);
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to load investigations");
    } finally {
      setInvestigationsLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      loadDashboard();
      loadInvestigations();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDashboard, loadInvestigations]);

  const handleCreateInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newInvName.trim() || !newInvTarget.trim()) return;
    setNewInvLoading(true);
    try {
      const created = await createOsintInvestigation({
        name: newInvName.trim(),
        description: newInvDesc.trim(),
        investigation_type: newInvType,
        target: newInvTarget.trim(),
        target_type: newInvTargetType,
        collection_mode: newInvType === "authorized_active" ? "authorized_active" : "passive",
      });
      setSelectedInvId(created.id);
      setSelectedInv(created);
      setInvestigations((prev) => [created, ...prev]);
      setNewInvOpen(false);
      setNewInvName("");
      setNewInvTarget("");
      setNewInvDesc("");
      setNewInvType("passive");
      setNewInvTargetType("domain");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create investigation");
    } finally {
      setNewInvLoading(false);
    }
  };

  const handleDeleteInvestigation = async (id: string) => {
    if (!window.confirm("Delete this investigation? This removes metadata only; evidence files are preserved.")) return;
    try {
      await deleteOsintInvestigation(id);
      setInvestigations((prev) => prev.filter((i) => i.id !== id));
      if (selectedInvId === id) {
        setSelectedInvId(null);
        setSelectedInv(null);
      }
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to delete investigation");
    }
  };

  const handleSelectInvestigation = async (id: string) => {
    setSelectedInvId(id);
    try {
      const inv = await getOsintInvestigation(id);
      setSelectedInv(inv);
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to load investigation");
    }
  };

  // Entity state
  const [entities, setEntities] = useState<Entity[]>([]);
  const [entitiesLoading, setEntitiesLoading] = useState(false);
  const [newEntOpen, setNewEntOpen] = useState(false);
  const [newEntLoading, setNewEntLoading] = useState(false);
  const [newEntType, setNewEntType] = useState("domain");
  const [newEntValue, setNewEntValue] = useState("");
  const [newEntNorm, setNewEntNorm] = useState("");

  const loadEntities = useCallback(async () => {
    if (!selectedInvId) return;
    setEntitiesLoading(true);
    try {
      const data = await listOsintEntities(selectedInvId);
      setEntities(data.items || []);
    } catch (err) {
      console.error("Failed to load entities", err);
    } finally {
      setEntitiesLoading(false);
    }
  }, [selectedInvId]);

  const handleCreateEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvId || !newEntValue.trim()) return;
    setNewEntLoading(true);
    try {
      const created = await createOsintEntity({
        investigation_id: selectedInvId,
        entity_type: newEntType,
        entity_value: newEntValue.trim(),
        normalized_value: newEntNorm.trim() || newEntValue.trim().toLowerCase(),
      });
      setEntities((prev) => [created, ...prev]);
      setNewEntOpen(false);
      setNewEntType("domain");
      setNewEntValue("");
      setNewEntNorm("");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create entity");
    } finally {
      setNewEntLoading(false);
    }
  };

  // Relationship state
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [relationshipsLoading, setRelationshipsLoading] = useState(false);
  const [newRelOpen, setNewRelOpen] = useState(false);
  const [newRelLoading, setNewRelLoading] = useState(false);
  const [newRelSource, setNewRelSource] = useState<number | null>(null);
  const [newRelTarget, setNewRelTarget] = useState<number | null>(null);
  const [newRelType, setNewRelType] = useState("associated_with");
  const [newRelConfidence, setNewRelConfidence] = useState("medium");
  const [newRelSourceText, setNewRelSourceText] = useState("");

  const loadRelationships = useCallback(async () => {
    if (!selectedInvId) return;
    setRelationshipsLoading(true);
    try {
      const data = await listOsintRelationships(selectedInvId);
      setRelationships(data.items || []);
    } catch (err) {
      console.error("Failed to load relationships", err);
    } finally {
      setRelationshipsLoading(false);
    }
  }, [selectedInvId]);

  const handleCreateRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvId || !newRelSource || !newRelTarget) return;
    setNewRelLoading(true);
    try {
      const created = await createOsintRelationship({
        investigation_id: selectedInvId,
        source_entity_id: newRelSource,
        target_entity_id: newRelTarget,
        relationship_type: newRelType,
        confidence: newRelConfidence,
        source: newRelSourceText.trim(),
      });
      setRelationships((prev) => [created, ...prev]);
      setNewRelOpen(false);
      setNewRelSource(null);
      setNewRelTarget(null);
      setNewRelType("associated_with");
      setNewRelConfidence("medium");
      setNewRelSourceText("");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create relationship");
    } finally {
      setNewRelLoading(false);
    }
  };

  // Observations state
  const [observations, setObservations] = useState<Observation[]>([]);
  const [observationsLoading, setObservationsLoading] = useState(false);
  const [newObsOpen, setNewObsOpen] = useState(false);
  const [newObsLoading, setNewObsLoading] = useState(false);
  const [newObsRaw, setNewObsRaw] = useState("");
  const [newObsSource, setNewObsSource] = useState("");
  const [newObsCollector, setNewObsCollector] = useState("manual");
  const [newObsConfidence, setNewObsConfidence] = useState("medium");

  const loadObservations = useCallback(async () => {
    if (!selectedInvId) return;
    setObservationsLoading(true);
    try {
      const data = await listOsintObservations(selectedInvId);
      setObservations(data.items || []);
    } catch (err) {
      console.error("Failed to load observations", err);
    } finally {
      setObservationsLoading(false);
    }
  }, [selectedInvId]);

  const handleCreateObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvId || !newObsRaw.trim() || newObsLoading) return;
    setNewObsLoading(true);
    setInvError(null);
    try {
      const payload: ObservationCreate = {
        investigation_id: selectedInvId,
        observation_type: "raw",
        raw_observation: newObsRaw.trim(),
        normalized_observation: newObsRaw.trim(),
        source: newObsSource.trim() || "manual",
        collector_name: newObsCollector.trim() || "manual",
        confidence: newObsConfidence,
      };
      await createOsintObservation(payload);
      await loadObservations();
      await loadDashboard();
      setNewObsOpen(false);
      setNewObsRaw("");
      setNewObsSource("");
      setNewObsCollector("manual");
      setNewObsConfidence("medium");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create observation");
    } finally {
      setNewObsLoading(false);
    }
  };

  // Evidence state
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [newEvOpen, setNewEvOpen] = useState(false);
  const [newEvLoading, setNewEvLoading] = useState(false);
  const [newEvText, setNewEvText] = useState("");
  const [newEvCollector, setNewEvCollector] = useState("manual");
  const [newEvSourceUrl, setNewEvSourceUrl] = useState("");
  const [newEvConfidence, setNewEvConfidence] = useState("medium");

  const handleCreateEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvId || !newEvText.trim() || newEvLoading) return;
    setNewEvLoading(true);
    setInvError(null);
    try {
      const payload: EvidenceCreate = {
        investigation_id: selectedInvId,
        evidence_type: "note",
        original_observation: newEvText.trim(),
        normalized_observation: newEvText.trim(),
        collector_name: newEvCollector.trim() || "manual",
        source_url: newEvSourceUrl.trim() || undefined,
        confidence: newEvConfidence,
      };
      await createOsintEvidence(payload);
      await loadEvidence();
      await loadDashboard();
      setNewEvOpen(false);
      setNewEvText("");
      setNewEvCollector("manual");
      setNewEvSourceUrl("");
      setNewEvConfidence("medium");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create evidence");
    } finally {
      setNewEvLoading(false);
    }
  };

  const loadEvidence = useCallback(async () => {
    if (!selectedInvId) return;
    setEvidenceLoading(true);
    try {
      const data = await listOsintEvidence(selectedInvId);
      setEvidence(data.items || []);
    } catch (err) {
      console.error("Failed to load evidence", err);
    } finally {
      setEvidenceLoading(false);
    }
  }, [selectedInvId]);

  // Provider state
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [newProvOpen, setNewProvOpen] = useState(false);
  const [newProvLoading, setNewProvLoading] = useState(false);
  const [newProvName, setNewProvName] = useState("");
  const [newProvType, setNewProvType] = useState("passive");
  const [newProvUrl, setNewProvUrl] = useState("");

  const loadProviders = useCallback(async () => {
    setProvidersLoading(true);
    try {
      const data = await listOsintProviderConfigs();
      setProviders(data.providers || []);
    } catch (err) {
      console.error("Failed to load providers", err);
    } finally {
      setProvidersLoading(false);
    }
  }, []);

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProvName.trim()) return;
    setNewProvLoading(true);
    try {
      await createOsintProviderConfig({
        provider_name: newProvName.trim(),
        provider_type: newProvType,
        base_url: newProvUrl.trim(),
      });
      setProvidersLoading(true);
      await listOsintProviderConfigs().then((d) => setProviders(d.providers));
      setNewProvOpen(false);
      setNewProvName("");
      setNewProvType("passive");
      setNewProvUrl("");
    } catch (err) {
      setInvError(err instanceof Error ? err.message : "Failed to create provider");
    } finally {
      setNewProvLoading(false);
      setProvidersLoading(false);
    }
  };

  // Audit state
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAudit = useCallback(async () => {
    if (!selectedInvId) return;
    setAuditLoading(true);
    try {
      const data = await listOsintAuditEvents(selectedInvId);
      setAuditEvents(data.items || []);
    } catch (err) {
      console.error("Failed to load audit events", err);
    } finally {
      setAuditLoading(false);
    }
  }, [selectedInvId]);

  const renderBadge = (status: string) => {
    const variant = statusVariant(status);
    return (
      <Badge variant={variant} className="text-[10px] px-2 py-1">
        {status}
      </Badge>
    );
  };

  const renderSeverity = (confidence: string) => {
    const color = SEVERITY_COLORS[confidence] || SEVERITY_COLORS.medium;
    return (
      <Badge variant="secondary" className={cn("text-[10px] px-2 py-1", color)}>
        {confidence.charAt(0).toUpperCase() + confidence.slice(1)}
      </Badge>
    );
  };

  const invList = investigations || [];
  const activeInvCount = invList.filter((i) => i.status === "active").length;
  const pendingInvCount = invList.filter((i) => i.status !== "active" && i.status !== "archived" && i.status !== "completed").length;

  return (
    <PageShell sectionTitle="OSINT Intelligence Centre">
      <div className="p-6">
        <PageHeader
          title="OSINT Intelligence Centre"
          subtitle="Passive intelligence gathering, investigation management, and evidence vault with full provenance tracking."
        />

        {activeTab === "dashboard" && (
          <>
            <SectionCard title="Investigation Overview" description="Real data from your OSINT investigations.">
              <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <Card className="p-4 border border-border/50">
                  <CardHeader>
                    <CardTitle className="text-lg">Total Investigations</CardTitle>
                    <CardDescription className="text-[10px] text-text-muted">{dashboard ? dashboard.total_investigations : 0}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-text-secondary">Active</span>
                      <Badge variant={activeInvCount > 0 ? "success" : "secondary"} className="text-[9px]">
                        {activeInvCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-xs text-text-secondary">Pending</span>
                      <Badge variant="warning" className="text-[9px]">
                        {pendingInvCount}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
                <Card className="p-4 border border-border/50">
                  <CardHeader>
                    <CardTitle className="text-lg">Entities</CardTitle>
                    <CardDescription className="text-[10px] text-text-muted">{dashboard ? dashboard.total_entities : 0}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-text-muted">Discovered assets across all investigations.</p>
                  </CardContent>
                </Card>
                <Card className="p-4 border border-border/50">
                  <CardHeader>
                    <CardTitle className="text-lg">Observations</CardTitle>
                    <CardDescription className="text-[10px] text-text-muted">{dashboard ? dashboard.total_observations : 0}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-text-muted">Raw and normalized collector observations.</p>
                  </CardContent>
                </Card>
                <Card className="p-4 border border-border/50">
                  <CardHeader>
                    <CardTitle className="text-lg">Evidence Items</CardTitle>
                    <CardDescription className="text-[10px] text-text-muted">{dashboard ? dashboard.total_evidence : 0}</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-text-muted">Verified evidence with SHA-256 hashes.</p>
                  </CardContent>
                </Card>
                <Card className="p-4 border border-border/50 bg-black-deep/30">
                  <CardHeader>
                    <CardTitle className="text-lg">Mode</CardTitle>
                    <CardDescription className="text-[10px] text-text-muted">Passive by default</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-text-secondary">
                      Active validation requires explicit authorization. No commands execute without human approval.
                    </p>
                  </CardContent>
                </Card>
              </div>
            </SectionCard>

            <SectionCard title="Recent Investigations" description="Create or select an investigation to begin passive reconnaissance.">
              {investigationsLoading ? (
                <LoadingState message="Loading investigations…" />
              ) : investigations.length === 0 ? (
                <EmptyState
                  title="No investigations yet"
                  description="Create your first investigation to start gathering intelligence."
                  actionLabel="Create Investigation"
                  onAction={() => setNewInvOpen(true)}
                  icon={Shield}
                />
              ) : (
                <div className="grid gap-3">
                  {investigations.slice(0, 8).map((inv) => (
                    <Card
                      key={inv.id}
                      className="cursor-pointer hover:border:border-hover transition-colors border border-border/50"
                      onClick={() => handleSelectInvestigation(inv.id)}
                    >
                      <CardHeader className="flex flex-row items-center justify-between py-3">
                        <div className="flex-1">
                          <CardTitle className="text-sm font-mono">{inv.name}</CardTitle>
                          <CardDescription className="text-[10px]">
                            {inv.target_type} · {inv.target} · {inv.investigation_type}
                          </CardDescription>
                        </div>
                        <div className="flex items-center gap-2">
                          {renderBadge(inv.status)}
                          <Badge variant={inv.authorization_status === "authorized" ? "success" : "secondary"} className="text-[9px] px-2 py-1">
                            {inv.authorization_status}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent>
                        <p className="text-xs text-text-secondary truncate">{inv.description || "No description"}</p>
                        <div className="mt-2 flex gap-1">
                          {(inv.tags || []).slice(0, 3).map((tag) => (
                            <Badge key={tag} variant="secondary" className="text-[9px] px-2 py-1">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      </CardContent>
                      <CardFooter>
                        <div className="flex items-center justify-between text-[10px] text-text-muted">
                          <span>{new Date(inv.created_at).toLocaleDateString()}</span>
                          <span>Updated {new Date(inv.updated_at).toLocaleDateString()}</span>
                        </div>
                      </CardFooter>
                    </Card>
                  ))}
                  {investigations.length > 8 && (
                    <div className="text-center py-4">
                      <Button variant="ghost" size="sm" onClick={() => setActiveTab("investigations")}>
                        View all investigations
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </SectionCard>
          </>
        )}

        {activeTab === "investigations" && (
          <>
            <SectionCard title="Investigations" description="Manage your OSINT investigations. Passive collection is the default; active validation requires explicit authorization.">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <Button onClick={() => setNewInvOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" /> New Investigation
                  </Button>
                </div>
                <Button onClick={loadInvestigations} disabled={investigationsLoading}>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Refresh
                </Button>
              </div>

              {investigationsLoading ? (
                <LoadingState message="Loading investigations…" />
              ) : investigations.length === 0 ? (
                <EmptyState
                  title="No investigations yet"
                  description="Create your first investigation to start gathering intelligence."
                  actionLabel="Create Investigation"
                  onAction={() => setNewInvOpen(true)}
                  icon={Shield}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Name</th>
                        <th className="pb-3">Target</th>
                        <th className="pb-3">Type</th>
                        <th className="pb-3">Mode</th>
                        <th className="pb-3">Auth</th>
                        <th className="pb-3">Status</th>
                        <th className="pb-3">Updated</th>
                        <th className="pb-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {investigations.map((inv) => (
                        <tr
                          key={inv.id}
                          className="border-b border-border/50 hover:bg-surface-hover/30 transition-colors"
                          onClick={() => handleSelectInvestigation(inv.id)}
                        >
                          <td className="py-3">
                            <span className="font-mono text-text-primary">{inv.name}</span>
                            <p className="text-[10px] text-text-secondary truncate max-w-[200px]">
                              {inv.description}
                            </p>
                          </td>
                          <td className="py-3 font-mono text-text-secondary">
                            {inv.target}
                          </td>
                          <td className="py-3 text-text-secondary">{inv.target_type}</td>
                          <td className="py-3">
                            <Badge variant="secondary" className="text-[9px]">
                              {inv.collection_mode}
                            </Badge>
                          </td>
                          <td className="py-3">
                            <Badge
                              variant={inv.authorization_status === "authorized" ? "success" : "secondary"}
                              className="text-[9px]"
                            >
                              {inv.authorization_status}
                            </Badge>
                          </td>
                          <td className="py-3">{renderBadge(inv.status)}</td>
                          <td className="py-3 text-text-secondary">
                            {new Date(inv.updated_at).toLocaleDateString()}
                          </td>
                          <td className="py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectInvestigation(inv.id);
                              }}
                            >
                              Open
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteInvestigation(inv.id);
                              }}
                            >
                              Delete
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newInvOpen}
              onOpenChange={setNewInvOpen}
              title="Create Investigation"
              description="Passive collection by default. Active validation requires explicit authorization."
            >
              <form onSubmit={handleCreateInvestigation} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Name
                    </label>
                    <Input
                      value={newInvName}
                      onChange={(e) => setNewInvName(e.target.value)}
                      placeholder="e.g. Example Corp Recon"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Target
                    </label>
                    <Input
                      value={newInvTarget}
                      onChange={(e) => setNewInvTarget(e.target.value)}
                      placeholder="e.g. example.com"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Target Type
                    </label>
                    <Input
                      value={newInvTargetType}
                      onChange={(e) => setNewInvTargetType(e.target.value)}
                      placeholder="domain"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Investigation Type
                    </label>
                    <select
                      value={newInvType}
                      onChange={(e) =>
                        setNewInvType(
                          e.target.value === "authorized_active"
                            ? "authorized_active"
                            : "passive"
                        )
                      }
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="passive">Passive (default)</option>
                      <option value="authorized_active">Authorized Active</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                    Description
                  </label>
                  <Textarea
                    value={newInvDesc}
                    onChange={(e) => setNewInvDesc(e.target.value)}
                    rows={2}
                    placeholder="Scope, objectives, authorized targets..."
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setNewInvOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={newInvLoading || !newInvName.trim() || !newInvTarget.trim()}
                  >
                    {newInvLoading ? "Creating…" : "Create Investigation"}
                  </Button>
                </div>
              </form>
            </Dialog>

            {selectedInvId && selectedInv && (
              <Dialog
                open={!!selectedInvId}
                onOpenChange={(open) => {
                  if (!open) setSelectedInvId(null);
                }}
                title={`Investigation: ${selectedInv ? selectedInv.name : ""}`}
              >
                <div className="flex flex-col gap-4">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="p-3 rounded border border-border/50">
                      <p className="text-[10px] text-text-secondary uppercase tracking-wider">Target</p>
                      <p className="font-mono text-text-primary">{selectedInv ? selectedInv.target : ""}</p>
                    </div>
                    <div className="p-3 rounded border border-border/50">
                      <p className="text-[10px] text-text-secondary uppercase tracking-wider">Type</p>
                      <p className="text-text-secondary">{selectedInv ? selectedInv.target_type : ""}</p>
                    </div>
                    <div className="p-3 rounded border border-border/50">
                      <p className="text-[10px] text-text-secondary uppercase tracking-wider">Mode</p>
                      <p className="text-text-secondary">{selectedInv ? selectedInv.collection_mode : ""}</p>
                    </div>
                    <div className="p-3 rounded border border-border/50">
                      <p className="text-[10px] text-text-secondary uppercase tracking-wider">Authorization</p>
                      <Badge
                        variant={
                          selectedInv && selectedInv.authorization_status === "authorized"
                            ? "success"
                            : "secondary"
                        }
                        className="text-[9px]"
                      >
                        {selectedInv ? selectedInv.authorization_status : ""}
                      </Badge>
                    </div>
                  </div>
                  <div className="p-3 rounded border border-border/50">
                    <p className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Scope Definition
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      {(selectedInv ? selectedInv.scope_definition : []).map((s) => (
                        <Badge key={s} variant="secondary" className="text-[9px] px-2 py-1">
                          {s}
                        </Badge>
                      ))}
                      {(selectedInv ? selectedInv.scope_definition : []).length === 0 && (
                        <span className="text-[10px] text-text-muted italic">No scope defined</span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setActiveTab("entities")}>
                      Manage Entities
                    </Button>
                  </div>
                </div>
              </Dialog>
            )}
          </>
        )}

        {activeTab === "entities" && (
          <>
            <SectionCard title="Entities" description="Discovered assets across investigations.">
              <div className="flex items-center justify-between mb-4">
                <Button
                  onClick={() => {
                    if (selectedInvId) setNewEntOpen(true);
                    else setInvError("Select an investigation first");
                  }}
                  disabled={!selectedInvId}
                >
                  <Plus className="h-4 w-4 mr-2" /> Add Entity
                </Button>
                <Button
                  onClick={() => {
                    if (selectedInvId) loadEntities();
                  }}
                  disabled={entitiesLoading || !selectedInvId}
                >
                  <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                </Button>
              </div>

              {entitiesLoading ? (
                <LoadingState message="Loading entities…" />
              ) : entities.length === 0 ? (
                <EmptyState
                  title="No entities yet"
                  description="Add entities to start building your intelligence graph."
                  actionLabel="Add Entity"
                  onAction={() => {
                    if (selectedInvId) setNewEntOpen(true);
                  }}
                  icon={Globe}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Type</th>
                        <th className="pb-3">Value</th>
                        <th className="pb-3">First Seen</th>
                        <th className="pb-3">Last Seen</th>
                        <th className="pb-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entities.map((ent) => (
                        <tr key={ent.id} className="border-b border-border/50 hover:bg-surface-hover/30">
                          <td className="py-3">
                            <Badge variant="secondary" className="text-[9px]">
                              {ent.entity_type}
                            </Badge>
                          </td>
                          <td className="py-3 font-mono text-text-primary">
                            {ent.entity_value}
                          </td>
                          <td className="py-3 text-text-secondary">
                            {new Date(ent.first_seen).toLocaleDateString()}
                          </td>
                          <td className="py-3 text-text-secondary">
                            {new Date(ent.last_seen).toLocaleDateString()}
                          </td>
                          <td className="py-3 text-right">
                            <Badge
                              variant={ent.is_active ? "success" : "secondary"}
                              className="text-[9px] px-2 py-1"
                            >
                              {ent.is_active ? "active" : "inactive"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newEntOpen}
              onOpenChange={setNewEntOpen}
              title="Add Entity"
              description="Add a discovered asset to the current investigation."
            >
              <form onSubmit={handleCreateEntity} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Entity Type
                    </label>
                    <select
                      value={newEntType}
                      onChange={(e) => setNewEntType(e.target.value)}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="domain">Domain</option>
                      <option value="subdomain">Subdomain</option>
                      <option value="ip">IP Address</option>
                      <option value="asn">ASN</option>
                      <option value="organization">Organization</option>
                      <option value="repository">Repository</option>
                      <option value="certificate">Certificate</option>
                      <option value="url">URL</option>
                      <option value="ioc">IOC</option>
                      <option value="technology">Technology</option>
                      <option value="public_source">Public Source</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Entity Value
                    </label>
                    <Input
                      value={newEntValue}
                      onChange={(e) => setNewEntValue(e.target.value)}
                      placeholder="e.g. example.com"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Normalized Value
                    </label>
                    <Input
                      value={newEntNorm}
                      onChange={(e) => setNewEntNorm(e.target.value)}
                      placeholder="e.g. example.com (auto-normalized)"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setNewEntOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={newEntLoading || !newEntValue.trim() || !selectedInvId}
                  >
                    {newEntLoading ? "Adding…" : "Add Entity"}
                  </Button>
                </div>
              </form>
            </Dialog>
          </>
        )}

        {activeTab === "relationships" && (
          <>
            <SectionCard title="Relationships" description="Entity relationship graph with evidence-backed connections.">
              <div className="flex items-center justify-between mb-4">
                <Button
                  onClick={() => {
                    if (selectedInvId) setNewRelOpen(true);
                    else setInvError("Select an investigation first");
                  }}
                  disabled={!selectedInvId || entities.length < 2}
                >
                  <Link className="h-4 w-4 mr-2" /> Add Relationship
                </Button>
                <Button
                  onClick={() => {
                    if (selectedInvId) loadRelationships();
                  }}
                  disabled={relationshipsLoading || !selectedInvId}
                >
                  <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                </Button>
              </div>

              {relationshipsLoading ? (
                <LoadingState message="Loading relationships…" />
              ) : relationships.length === 0 ? (
                <EmptyState
                  title="No relationships yet"
                  description="Create relationships between entities to build your intelligence graph."
                  actionLabel="Add Relationship"
                  onAction={() => {
                    if (selectedInvId) setNewRelOpen(true);
                  }}
                  icon={Network}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Source</th>
                        <th className="pb-3">Relationship</th>
                        <th className="pb-3">Target</th>
                        <th className="pb-3">Confidence</th>
                        <th className="pb-3">Source</th>
                        <th className="pb-3 text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {relationships.map((rel) => {
                        const srcEnt = entities.find((e) => e.id === rel.source_entity_id);
                        const tgtEnt = entities.find((e) => e.id === rel.target_entity_id);
                        return (
                          <tr
                            key={rel.id}
                            className="border-b border-border/50 hover:bg-surface-hover/30"
                          >
                            <td className="py-3">
                              <span className="font-mono text-text-secondary">
                                {srcEnt ? srcEnt.entity_value : "Entity #" + rel.source_entity_id}
                              </span>
                            </td>
                            <td className="py-3 text-text-secondary">
                              {rel.relationship_type.replace(/_/g, " ")}
                            </td>
                            <td className="py-3">
                              <span className="font-mono text-text-secondary">
                                {tgtEnt ? tgtEnt.entity_value : "Entity #" + rel.target_entity_id}
                              </span>
                            </td>
                            <td className="py-3">{renderSeverity(rel.confidence)}</td>
                            <td className="py-3 text-text-secondary truncate max-w-[120px]">
                              {rel.source || "—"}
                            </td>
                            <td className="py-3 text-text-secondary">
                              {new Date(rel.created_at).toLocaleDateString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newRelOpen}
              onOpenChange={setNewRelOpen}
              title="Add Relationship"
              description="Create an evidence-backed relationship between two entities."
            >
              <form onSubmit={handleCreateRelationship} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Source Entity
                    </label>
                    <select
                      value={newRelSource || ""}
                      onChange={(e) => setNewRelSource(Number(e.target.value))}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="">Select source entity</option>
                      {entities.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.entity_value} ({e.entity_type})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Target Entity
                    </label>
                    <select
                      value={newRelTarget || ""}
                      onChange={(e) => setNewRelTarget(Number(e.target.value))}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="">Select target entity</option>
                      {entities.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.entity_value} ({e.entity_type})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Relationship Type
                    </label>
                    <Input
                      value={newRelType}
                      onChange={(e) => setNewRelType(e.target.value)}
                      placeholder="e.g. resolves_to"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Confidence
                    </label>
                    <select
                      value={newRelConfidence}
                      onChange={(e) => setNewRelConfidence(e.target.value)}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                    Source / Evidence Reference
                  </label>
                  <Input
                    value={newRelSourceText}
                    onChange={(e) => setNewRelSourceText(e.target.value)}
                    placeholder="e.g. DNS query result, WHOIS record"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setNewRelOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      newRelLoading ||
                      !newRelSource ||
                      !newRelTarget ||
                      !selectedInvId
                    }
                  >
                    {newRelLoading ? "Adding…" : "Add Relationship"}
                  </Button>
                </div>
              </form>
            </Dialog>
          </>
        )}

        {activeTab === "observations" && (
          <>
            <SectionCard title="Observations" description="Raw and normalized collector observations with source attribution.">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => {
                      if (selectedInvId) setNewObsOpen(true);
                      else setInvError("Select an investigation first");
                    }}
                    disabled={!selectedInvId}
                  >
                    <Plus className="h-4 w-4 mr-2" /> Add Observation
                  </Button>
                  <Button
                    onClick={() => {
                      if (selectedInvId) loadObservations();
                    }}
                    disabled={observationsLoading || !selectedInvId}
                  >
                    <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                  </Button>
                </div>
              </div>

              {observationsLoading ? (
                <LoadingState message="Loading observations…" />
              ) : observations.length === 0 ? (
                <EmptyState
                  title="No observations yet"
                  description="Collector observations will appear here after data collection, or add one manually."
                  actionLabel="Create Observation"
                  onAction={() => {
                    if (selectedInvId) setNewObsOpen(true);
                    else setInvError("Select an investigation first");
                  }}
                  icon={Database}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Source</th>
                        <th className="pb-3">Collector</th>
                        <th className="pb-3">Confidence</th>
                        <th className="pb-3">Verification</th>
                        <th className="pb-3">Observation</th>
                        <th className="pb-3 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {observations.map((obs) => (
                        <tr key={obs.id} className="border-b border-border/50 hover:bg-surface-hover/30">
                          <td className="py-3 text-text-secondary truncate max-w-[120px]">
                            {obs.source || "—"}
                          </td>
                          <td className="py-3 font-mono text-text-secondary truncate max-w-[120px]">
                            {obs.collector_name || "—"}
                          </td>
                          <td className="py-3">{renderSeverity(obs.confidence)}</td>
                          <td className="py-3">
                            <Badge
                              variant={
                                obs.verification_status === "verified"
                                  ? "success"
                                  : obs.verification_status === "false_positive"
                                    ? "destructive"
                                    : "secondary"
                              }
                              className="text-[9px] px-2 py-1"
                            >
                              {obs.verification_status}
                            </Badge>
                          </td>
                          <td className="py-3 font-mono text-text-secondary truncate max-w-[200px]">
                            {obs.raw_observation || obs.normalized_observation}
                          </td>
                          <td className="py-3 text-text-secondary">
                            {new Date(obs.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newObsOpen}
              onOpenChange={setNewObsOpen}
              title="Create Observation"
              description={
                selectedInvId
                  ? "Add a manually recorded observation to the selected investigation."
                  : "Select an investigation first."
              }
            >
              <form onSubmit={handleCreateObservation} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="osint-obs-raw" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                    Observation
                  </label>
                  <Textarea
                    id="osint-obs-raw"
                    value={newObsRaw}
                    onChange={(e) => setNewObsRaw(e.target.value)}
                    placeholder="Describe what was observed, including exact values."
                    rows={3}
                    required
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-obs-source" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Source
                    </label>
                    <Input
                      id="osint-obs-source"
                      value={newObsSource}
                      onChange={(e) => setNewObsSource(e.target.value)}
                      placeholder="e.g. manual review"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-obs-collector" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Collector
                    </label>
                    <Input
                      id="osint-obs-collector"
                      value={newObsCollector}
                      onChange={(e) => setNewObsCollector(e.target.value)}
                      placeholder="manual"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-obs-confidence" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Confidence
                    </label>
                    <select
                      id="osint-obs-confidence"
                      value={newObsConfidence}
                      onChange={(e) => setNewObsConfidence(e.target.value)}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => setNewObsOpen(false)} disabled={newObsLoading}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={newObsLoading || !newObsRaw.trim()}>
                    {newObsLoading ? "Saving…" : "Create Observation"}
                  </Button>
                </div>
              </form>
            </Dialog>
          </>
        )}

        {activeTab === "evidence" && (
          <>
            <SectionCard title="Evidence Vault" description="Verified evidence items with SHA-256 content hashes and full provenance.">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => {
                      if (selectedInvId) setNewEvOpen(true);
                      else setInvError("Select an investigation first");
                    }}
                    disabled={!selectedInvId}
                  >
                    <Plus className="h-4 w-4 mr-2" /> Add Evidence
                  </Button>
                  <Button
                    onClick={() => {
                      if (selectedInvId) loadEvidence();
                    }}
                    disabled={evidenceLoading || !selectedInvId}
                  >
                    <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                  </Button>
                </div>
              </div>

              {evidenceLoading ? (
                <LoadingState message="Loading evidence…" />
              ) : evidence.length === 0 ? (
                <EmptyState
                  title="No evidence items yet"
                  description="Evidence items are created from verified observations, or add a manual evidence note."
                  actionLabel="Create Evidence"
                  onAction={() => {
                    if (selectedInvId) setNewEvOpen(true);
                    else setInvError("Select an investigation first");
                  }}
                  icon={Database}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Type</th>
                        <th className="pb-3">Collector</th>
                        <th className="pb-3">Confidence</th>
                        <th className="pb-3">Verification</th>
                        <th className="pb-3">Hash (SHA-256)</th>
                        <th className="pb-3 text-right">Collected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {evidence.map((ev) => (
                        <tr key={ev.id} className="border-b border-border/50 hover:bg-surface-hover/30">
                          <td className="py-3">
                            <Badge variant="secondary" className="text-[9px]">
                              {ev.evidence_type}
                            </Badge>
                          </td>
                          <td className="py-3 font-mono text-text-secondary truncate max-w-[120px]">
                            {ev.collector_name || "—"}
                          </td>
                          <td className="py-3">{renderSeverity(ev.confidence)}</td>
                          <td className="py-3">
                            <Badge
                              variant={
                                ev.verification_state === "verified"
                                  ? "success"
                                  : ev.verification_state === "false_positive"
                                    ? "destructive"
                                    : "secondary"
                              }
                              className="text-[9px] px-2 py-1"
                            >
                              {ev.verification_state}
                            </Badge>
                          </td>
                          <td className="py-3 font-mono text-text-secondary truncate max-w-[160px]">
                            {ev.content_hash || "—"}
                          </td>
                          <td className="py-3 text-text-secondary">
                            {new Date(ev.collected_at).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newEvOpen}
              onOpenChange={setNewEvOpen}
              title="Create Evidence"
              description="Add a manual evidence note with provenance. A SHA-256 content hash is computed by the backend."
            >
              <form onSubmit={handleCreateEvidence} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="osint-ev-text" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                    Evidence note
                  </label>
                  <Textarea
                    id="osint-ev-text"
                    value={newEvText}
                    onChange={(e) => setNewEvText(e.target.value)}
                    placeholder="Describe the evidence and why it matters."
                    rows={3}
                    required
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-ev-collector" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Collector
                    </label>
                    <Input
                      id="osint-ev-collector"
                      value={newEvCollector}
                      onChange={(e) => setNewEvCollector(e.target.value)}
                      placeholder="manual"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-ev-url" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Source URL (optional)
                    </label>
                    <Input
                      id="osint-ev-url"
                      value={newEvSourceUrl}
                      onChange={(e) => setNewEvSourceUrl(e.target.value)}
                      placeholder="https://example.com/reference"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="osint-ev-confidence" className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Confidence
                    </label>
                    <select
                      id="osint-ev-confidence"
                      value={newEvConfidence}
                      onChange={(e) => setNewEvConfidence(e.target.value)}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => setNewEvOpen(false)} disabled={newEvLoading}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={newEvLoading || !newEvText.trim()}>
                    {newEvLoading ? "Saving…" : "Create Evidence"}
                  </Button>
                </div>
              </form>
            </Dialog>
          </>
        )}

        {activeTab === "providers" && (
          <>
            <SectionCard title="Providers" description="Configured OSINT data providers with health status.">
              <div className="flex items-center justify-between mb-4">
                <Button
                  onClick={() => setNewProvOpen(true)}
                >
                  <Plus className="h-4 w-4 mr-2" /> Add Provider
                </Button>
                <Button
                  onClick={loadProviders}
                  disabled={providersLoading}
                >
                  <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                </Button>
              </div>

              {providersLoading ? (
                <LoadingState message="Loading providers…" />
              ) : providers.length === 0 ? (
                <EmptyState
                  title="No providers configured"
                  description="Add OSINT data providers to enable collection."
                  icon={Terminal}
                />
              ) : (
                <div className="grid gap-3">
                  {providers.map((prov) => (
                    <Card
                      key={prov.id}
                      className="border border-border/50 hover:border-border-hover transition-colors"
                    >
                      <CardHeader className="flex flex-row items-center justify-between py-3">
                        <div className="flex-1">
                          <CardTitle className="text-sm font-mono">
                            {prov.provider_name}
                          </CardTitle>
                          <CardDescription className="text-[10px]">
                            {prov.provider_type} · {prov.base_url || "local"}
                          </CardDescription>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              prov.health_status === "healthy"
                                ? "success"
                                : prov.health_status === "unhealthy"
                                  ? "destructive"
                                  : "secondary"
                            }
                            className="text-[9px] px-2 py-1"
                          >
                            {prov.health_status}
                          </Badge>
                          <Badge
                            variant={prov.enabled ? "success" : "secondary"}
                            className="text-[9px] px-2 py-1"
                          >
                            {prov.enabled ? "enabled" : "disabled"}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent>
                        <div className="flex items-center justify-between text-[10px] text-text-muted mb-2">
                          <span>Rate limit: {prov.rate_limit_per_minute} req/min</span>
                          <span>Timeout: {prov.timeout_seconds}s</span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-text-muted">
                          <span>Usage: {prov.usage_count} calls</span>
                          <span>
                            {prov.last_checked_at
                              ? new Date(prov.last_checked_at).toLocaleDateString()
                              : "never"}
                          </span>
                        </div>
                        {prov.last_error && (
                          <p className="text-[10px] text-viz-red mt-1 truncate">
                            Last error: {prov.last_error}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </SectionCard>

            <Dialog
              open={newProvOpen}
              onOpenChange={setNewProvOpen}
              title="Add Provider"
              description="Configure an OSINT data provider. API keys are stored in the Secrets Vault."
            >
              <form onSubmit={handleCreateProvider} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Provider Name
                    </label>
                    <Input
                      value={newProvName}
                      onChange={(e) => setNewProvName(e.target.value)}
                      placeholder="e.g. VirusTotal, Shodan, crt.sh"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Provider Type
                    </label>
                    <select
                      value={newProvType}
                      onChange={(e) => setNewProvType(e.target.value)}
                      className="rounded-lg border border-border bg-black-deep px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                    >
                      <option value="passive">Passive</option>
                      <option value="active">Active</option>
                      <option value="threat_intel">Threat Intel</option>
                      <option value="certificate_transparency">Certificate Transparency</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                      Base URL
                    </label>
                    <Input
                      value={newProvUrl}
                      onChange={(e) => setNewProvUrl(e.target.value)}
                      placeholder="https://api.example.com"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setNewProvOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={newProvLoading || !newProvName.trim()}
                  >
                    {newProvLoading ? "Adding…" : "Add Provider"}
                  </Button>
                </div>
              </form>
            </Dialog>
          </>
        )}

        {activeTab === "audit" && (
          <>
            <SectionCard title="Audit Log" description="Tamper-evident audit trail of investigation actions.">
              <div className="flex items-center justify-between mb-4">
                <Button
                  onClick={() => {
                    if (selectedInvId) loadAudit();
                  }}
                  disabled={auditLoading || !selectedInvId}
                >
                  <RefreshCw className="h-4 w-4 mr-2" /> Refresh
                </Button>
              </div>

              {auditLoading ? (
                <LoadingState message="Loading audit events…" />
              ) : auditEvents.length === 0 ? (
                <EmptyState
                  title="No audit events yet"
                  description="Actions on investigations are logged here with full provenance."
                  icon={AlertCircle}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-text-muted">
                        <th className="pb-3">Actor</th>
                        <th className="pb-3">Action</th>
                        <th className="pb-3">Decision</th>
                        <th className="pb-3">Target</th>
                        <th className="pb-3 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEvents.map((evt) => (
                        <tr key={evt.id} className="border-b border-border/50 hover:bg-surface-hover/30">
                          <td className="py-3 font-mono text-text-secondary">
                            {evt.actor}
                          </td>
                          <td className="py-3 text-text-secondary truncate max-w-[160px]">
                            {evt.action_type}
                          </td>
                          <td className="py-3">
                            <Badge
                              variant={
                                evt.decision === "deny"
                                  ? "destructive"
                                  : evt.decision === "require_approval"
                                    ? "warning"
                                    : "success"
                              }
                              className="text-[9px] px-2 py-1"
                            >
                              {evt.decision}
                            </Badge>
                          </td>
                          <td className="py-3 font-mono text-text-secondary truncate max-w-[160px]">
                            {evt.target_type} {evt.target_value}
                          </td>
                          <td className="py-3 text-text-secondary">
                            {new Date(evt.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </>
        )}
      </div>
    </PageShell>
  );
}
