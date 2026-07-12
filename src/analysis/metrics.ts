import { WcagViolation as Violation } from "../types";
import {
  AuditSnapshot,
  NormalizedViolation,
  SEVERITY_WEIGHTS,
  WABScore,
} from "./types";

export class MetricCalculator {
  calculateWABScore(violations: Violation[]): WABScore {
    let score = 0;
    let totalViolations = 0;
    const breakdown = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    const ruleBreakdown: Record<string, number> = {};

    for (const v of violations) {
      // Axe-core violations have a list of 'nodes'. Each node is an instance.
      const instanceCount = v.nodes.length;
      const weight =
        SEVERITY_WEIGHTS[v.impact as keyof typeof SEVERITY_WEIGHTS] || 0;

      score += instanceCount * weight;
      totalViolations += instanceCount;

      // Stats
      if (v.impact === "critical") breakdown.critical += instanceCount;
      if (v.impact === "serious") breakdown.serious += instanceCount;
      if (v.impact === "moderate") breakdown.moderate += instanceCount;
      if (v.impact === "minor") breakdown.minor += instanceCount;

      ruleBreakdown[v.id] = (ruleBreakdown[v.id] || 0) + instanceCount;
    }

    return {
      score,
      totalViolations,
      critical: breakdown.critical,
      serious: breakdown.serious,
      moderate: breakdown.moderate,
      minor: breakdown.minor,
      breakdown: ruleBreakdown,
    };
  }

  normalizeViolations(snapshots: AuditSnapshot[]): NormalizedViolation[] {
    const rows: NormalizedViolation[] = [];

    for (const snap of snapshots) {
      for (const v of snap.data.violations) {
        const instanceCount = v.nodes.length;

        // For normalized data, we create one row per rule occurrence (or aggregate per rule per page)
        // To keep CSV manageable, we'll aggregate per rule per page.

        rows.push({
          marketplace: snap.marketplace,
          pageType: snap.pageType,
          ruleId: v.id,
          impact: v.impact || "minor",
          count: instanceCount,
          description: v.description,
          helpUrl: v.helpUrl,
        });
      }
    }
    return rows;
  }
}
