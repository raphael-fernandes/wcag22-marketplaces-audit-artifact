import { AnalysisReport } from "../types";

export interface AuditSnapshot {
  filename: string;
  filePath: string;
  runId: string;
  marketplace: string;
  pageType: string;
  timestamp: Date;
  data: AnalysisReport;
  isValid: boolean;
  exclusionReason?: string;
}

export interface ManifestEntry {
  marketplace: string;
  pageType: string;
  filename: string;
  timestamp: string;
  totalViolations: number;
}

export interface WABScore {
  score: number;
  totalViolations: number;
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
  breakdown: Record<string, number>; // RuleID -> Count
}

export interface NormalizedViolation {
  marketplace: string;
  pageType: string;
  ruleId: string;
  impact: string;
  count: number;
  description: string;
  helpUrl: string;
}

export interface MarketplaceStats {
  marketplace: string;
  pageCount: number;
  totalViolations: number;
  meanViolationsPerPage: number;
  meanWABScore: number;
}

export const SEVERITY_WEIGHTS = {
  critical: 4,
  serious: 3,
  moderate: 2,
  minor: 1,
} as const;

export const PAGE_CATEGORIES = {
  TRANSACTIONAL: ["cart", "checkout", "checkout_start", "login"],
  INFORMATIONAL: ["home", "product", "search_results"],
} as const;

export interface HypothesisResults {
  transactional: {
    meanWAB: number;
    count: number;
  };
  informational: {
    meanWAB: number;
    count: number;
  };
  diffPercent: number;
}

export const AXE_RULE_TO_WCAG: Record<string, string> = {
  "aria-allowed-attr": "4.1.2",
  "aria-command-name": "4.1.2",
  "aria-hidden-focus": "4.1.2",
  "aria-prohibited-attr": "4.1.2",
  "aria-required-attr": "4.1.2",
  "aria-required-children": "1.3.1",
  "aria-required-parent": "1.3.1",
  "aria-valid-attr-value": "4.1.2",
  "button-name": "4.1.2",
  "color-contrast": "1.4.3",
  "frame-title": "2.4.1",
  "html-lang-valid": "3.1.1",
  "image-alt": "1.1.1",
  "link-in-text-block": "1.4.1",
  "link-name": "2.4.4",
  list: "1.3.1",
  listitem: "1.3.1",
  "nested-interactive": "4.1.2",
  "select-name": "4.1.2",
  "svg-img-alt": "1.1.1",
  "target-size": "2.5.8",
};
