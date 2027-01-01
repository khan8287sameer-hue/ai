import { fetchJson } from "./api";

export interface MissionJob {
  id: number;
  goal: string;
  status: string;
}

export interface MissionCase {
  id: number;
  title: string;
  description: string;
}

export interface MissionResult {
  case: MissionCase;
  job: MissionJob;
  mode: string;
}

export async function startMission(payload: { goal: string; target?: string; mode?: string }): Promise<MissionResult> {
  return fetchJson("/api/mission/start", {
    method: "POST",
    body: JSON.stringify({ goal: payload.goal, target: payload.target ?? "", mode: payload.mode ?? "passive_recon" }),
  });
}