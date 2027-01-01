import { fetchJson } from "./api";

export interface ToolSetup {
  id: string;
  name: string;
  category: string;
  vendor: string;
  health_status: string;
  install_plan?: {
    manager: string;
    command: string;
    note: string;
  };
  operational: boolean;
  install_hint: string;
}

export async function listSetupTools(): Promise<ToolSetup[]> {
  return fetchJson("/api/tool-setup/tools");
}

export async function getInstallPlan(toolId: string): Promise<any> {
  return fetchJson(`/api/tool-setup/tools/${toolId}/plan`);
}

export async function requestInstall(toolId: string): Promise<any> {
  return fetchJson(`/api/tool-setup/tools/${toolId}/install-request`, { method: "POST" });
}