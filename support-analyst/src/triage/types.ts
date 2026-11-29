export type TriageVerdict = 'REAL' | 'FALSO_POSITIVO' | 'REDE_CLIENTE' | 'INCONCLUSIVO';

export type AlertChannel =
  | 'KIBANA'
  | 'NEGOCIO'
  | 'ANALISTA'
  | 'MONITOR_EXTERNO'
  | 'CAIXA'
  | 'UNKNOWN';

export type ParsedTelegramAlert = {
  channel: AlertChannel;
  ruleName?: string;
  detectorId?: string;
  state?: string;
  recovered: boolean;
  environment?: 'dev' | 'prd' | string;
  empresa?: string;
  horarioBr?: string;
  headline?: string;
  rawText: string;
};

export type AlertHistoryEntry = {
  timestamp: string;
  ruleName?: string;
  alertState?: string;
  reason?: string;
  environment?: string;
};

export type CorrelatedEvidence = {
  windowMinutes: number;
  technicalErrorCount: number;
  auditFailureCount: number;
  status5xxCount: number;
  nearbyApiReadyDown: boolean;
  nearbyPublicReadyDown: boolean;
  nearbyPostgresDown: boolean;
  nearbyEsNotGreen: boolean;
  sameRuleFires: number;
  sameRuleRecovers: number;
  minutesToRecover?: number;
};

export type TriageCase = {
  parsed: ParsedTelegramAlert;
  history: AlertHistoryEntry[];
  evidence: CorrelatedEvidence;
  focusTimestamp?: string;
};

export type TriageResult = {
  verdict: TriageVerdict;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  nextChecks: string[];
  ruleFamily: RuleFamily;
  case: TriageCase;
  generatedAt: string;
};

export type RuleFamily =
  | 'availability_public'
  | 'availability_api'
  | 'infra_strong'
  | 'http_5xx'
  | 'frontend_noise'
  | 'auth_surge'
  | 'business'
  | 'analyst_detector'
  | 'external_monitor'
  | 'cash'
  | 'unknown';
