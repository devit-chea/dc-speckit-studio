export interface FeatureSummary {
  id: string;
  directory: string;
  active: boolean;
  files: string[];
  tasks: { total: number; completed: number; remaining: number } | null;
}

export interface SddStatusData {
  project: string;
  initialized: boolean;
  hasConstitution: boolean;
  activeFeature: string | null;
  features: FeatureSummary[];
}
