import type { AuthoredMap, Catalog, Pair, Bridge, PlanEntry } from '../../src/shared/types.ts';

export interface Proof {
  full: number;
  gapped: number;
  nodes: number;
}

export interface Design extends AuthoredMap {
  nodes?: Pair[];
  proof?: Proof;
}

export interface VerifiedDesign extends Design {
  bridges: Bridge[];
  nodes: Pair[];
  proof: Proof;
}

export interface Joint {
  connections: number;
  bridges: number;
  count: number;
}

export interface Target {
  sampleSize: number;
  eligibleSampleSize: number;
  days: number;
  joint: Joint[];
  requestedJoint?: Joint[];
  projections?: { from: string; to: string }[];
}

export interface DailyPlan {
  schema: number;
  start: string;
  days: number;
  seed: number;
  searchBudget: number;
  sourceProfileSha256: string;
  policy: string;
  targets: Record<number, Target>;
  entries: (PlanEntry & { connections: number; bridges: number; difficultyProxy: number })[];
}

export interface AuthoringCatalog extends Catalog {
  schema?: number;
  validation?: string;
  boards: Record<number, Design[]>;
  dailyPlan?: DailyPlan;
}

export interface Survey {
  sizes: Record<
    number,
    {
      counts: [number, number, number][];
      minConnections: number;
      maxConnections: number;
      maxBridges: number;
      sampleSize: number;
    }
  >;
}
