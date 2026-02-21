export type UUID = string;

export type SimulationStatus = 'draft' | 'active' | 'paused' | 'completed' | 'cancelled';
export type EmailPlatform = 'gmail' | 'outlook';
export type AuthType = 'oauth' | 'api_key' | 'basic_auth' | 'token' | 'mfa' | 'sso' | 'none';
export type AutomationStatus = 'manual' | 'automated' | 'partial' | 'scheduled';
export type FailureImpact = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type RelationshipType = 'requires' | 'triggers' | 'blocks';
export type AutomationPlatform = 'zapier' | 'make';
export type CriticalityLevel = 'critical' | 'high' | 'medium' | 'low';
export type SeverityLevel = 'info' | 'warning' | 'error' | 'critical';
export type Jsonb = Record<string, unknown> | unknown[] | string | number | boolean | null;

export interface Simulation {
  id: UUID;
  ownerId: UUID;
  status: SimulationStatus;
  startTime: string;
  endTime: string | null;
  config: Jsonb;
  createdAt: string;
  updatedAt: string;
}

export interface EmailThread {
  id: UUID;
  simulationId: UUID;
  platform: EmailPlatform;
  externalThreadId: string;
  subject: string;
  participants: Jsonb;
  lastOwnerResponse: string | null;
  lastMessage: string | null;
  urgencyScore: number;
  isSilent: boolean;
  silenceStartedAt: string | null;
}

export interface SystemDependency {
  id: UUID;
  simulationId: UUID;
  systemName: string;
  authType: AuthType;
  lastOwnerAccess: string | null;
  automationStatus: AutomationStatus;
  failureImpact: FailureImpact;
  isSinglePointOfFailure: boolean;
  credentialsShared: boolean;
}

export interface DependencyEdge {
  id: UUID;
  sourceId: UUID;
  targetId: UUID;
  relationshipType: RelationshipType;
  weight: number;
}

export interface EscalationEvent {
  id: UUID;
  simulationId: UUID;
  requestType: string;
  sentAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  escalationPath: Jsonb;
  responseTimeSeconds: number | null;
  success: boolean;
}

export interface AutomationRecipe {
  id: UUID;
  platform: AutomationPlatform;
  externalTemplateId: string;
  name: string;
  description: string;
  appsInvolved: Jsonb;
  setupComplexity: number;
  avgMonthlySavings: number;
}

export interface BusinessProcess {
  id: UUID;
  ownerId: UUID;
  name: string;
  description: string;
  manualHoursPerMonth: number;
  automationStatus: AutomationStatus;
  sopDocumented: boolean;
  criticality: CriticalityLevel;
}

export interface AuditLog {
  id: UUID;
  simulationId: UUID | null;
  eventType: string;
  severity: SeverityLevel;
  metadata: Jsonb;
  createdAt: string;
}

export interface ApiError {
  error: string;
  code: string;
}

export interface ContinuityScore {
  score: number;
  dependencyDensity: number;
  automationCoverage: number;
  sopCompletionRate: number;
  simulationId: UUID;
  calculatedAt: string;
}

export interface EmailSilenceThreshold {
  hours: number;
  threadId: UUID;
  exceededAt: string;
}

export interface SystemAuthRequirement {
  systemId: UUID;
  requiresOwnerAuth: boolean;
  lastAutomatedRun: string | null;
  authMethod: AuthType;
}