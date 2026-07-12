import fs from "fs/promises";
import path from "path";
import { stringify } from "csv-stringify/sync";
import {
  AuditSnapshot,
  ManifestEntry,
  MarketplaceStats,
  NormalizedViolation,
  AXE_RULE_TO_WCAG,
  HypothesisResults,
} from "./types";

export class ReportGenerator {
  private outputDir: string;

  constructor() {
    this.outputDir = path.resolve(process.cwd(), "output", "data_analysis");
  }

  public getOutputDir(): string {
    return this.outputDir;
  }

  async initDirectories() {
    const dirs = ["tables", "figures", "data", "logs"];
    for (const d of dirs) {
      await fs.mkdir(path.join(this.outputDir, d), { recursive: true });
    }
  }

  async generateManifest(manifest: ManifestEntry[]) {
    await fs.writeFile(
      path.join(this.outputDir, "logs", "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );
  }

  // Generic CSV Helper with formatting (1.234,56)
  private formatNumber(num: number): string {
    return num.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  async generateRankingTable(stats: MarketplaceStats[]) {
    // Tabela 1: Ranking Geral
    // Sorting: Ascending by WAB Score
    const sorted = [...stats].sort((a, b) => a.meanWABScore - b.meanWABScore);

    const rows = sorted.map((s, index) => ({
      Ranking: index + 1,
      Marketplace: s.marketplace,
      "Páginas Auditadas": s.pageCount,
      "Total de Violações": s.totalViolations, // Raw count
      "Média de Violações/Página": this.formatNumber(s.meanViolationsPerPage),
      "WAB Score Médio": this.formatNumber(s.meanWABScore),
    }));

    await this.writeCSV("tabela_1_ranking_geral.csv", rows);
  }

  async generateSeverityTable(violations: NormalizedViolation[]) {
    // Tabela 2: Severidade
    const marketMap = new Map<
      string,
      {
        critical: number;
        serious: number;
        moderate: number;
        minor: number;
        total: number;
      }
    >();

    for (const v of violations) {
      if (!marketMap.has(v.marketplace)) {
        marketMap.set(v.marketplace, {
          critical: 0,
          serious: 0,
          moderate: 0,
          minor: 0,
          total: 0,
        });
      }
      const entry = marketMap.get(v.marketplace)!;
      // Since violations are flattened/aggregated, v.count is the number of instances
      entry.total += v.count;
      if (v.impact === "critical") entry.critical += v.count;
      if (v.impact === "serious") entry.serious += v.count;
      if (v.impact === "moderate") entry.moderate += v.count;
      if (v.impact === "minor") entry.minor += v.count;
    }

    const rows = Array.from(marketMap.entries()).map(([market, counts]) => ({
      Marketplace: market,
      Crítico: counts.critical,
      Sério: counts.serious,
      Moderado: counts.moderate,
      Menor: counts.minor,
      Total: counts.total,
      "% Crítico/Total":
        this.formatNumber((counts.critical / counts.total) * 100) + "%",
    }));

    await this.writeCSV("tabela_2_severidade.csv", rows);
  }

  async generateTopBarriersTable(violations: NormalizedViolation[]) {
    // Tabela 3: Top Barriers
    const ruleMap = new Map<
      string,
      {
        count: number;
        description: string;
        ruleId: string;
        helpUrl: string;
        impactCounts: Record<string, number>;
      }
    >();

    for (const v of violations) {
      if (!ruleMap.has(v.ruleId)) {
        ruleMap.set(v.ruleId, {
          count: 0,
          description: v.description,
          ruleId: v.ruleId,
          helpUrl: v.helpUrl,
          impactCounts: {},
        });
      }
      const entry = ruleMap.get(v.ruleId)!;
      entry.count += v.count;
      entry.impactCounts[v.impact] =
        (entry.impactCounts[v.impact] || 0) + v.count;
    }

    const sorted = Array.from(ruleMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const rows = sorted.map((r) => ({
      "Critério WCAG": this.extractWcagCriterion(r.helpUrl),
      "Descrição Técnica": r.ruleId,
      "Frequência Absoluta": r.count,
      "Impacto Predominante": this.getDominantImpact(r.impactCounts),
    }));

    await this.writeCSV("tabela_3_barreiras_frequentes.csv", rows);

    // Return top 5 for complexity analysis or other uses
    return sorted;
  }

  /**
   * Extracts WCAG success criterion from axe-core helpUrl.
   * e.g. "https://dequeuniversity.com/rules/axe/4.11/target-size?..." → "target-size"
   */
  private extractWcagCriterion(helpUrl: string): string {
    try {
      const url = new URL(helpUrl);
      const pathParts = url.pathname.split("/").filter(Boolean);
      const ruleName = pathParts[pathParts.length - 1] || helpUrl;
      return AXE_RULE_TO_WCAG[ruleName] || ruleName;
    } catch {
      return helpUrl;
    }
  }

  /**
   * Returns the most frequent impact level from a counts map.
   */
  private getDominantImpact(impactCounts: Record<string, number>): string {
    let maxCount = 0;
    let dominant = "unknown";
    for (const [impact, count] of Object.entries(impactCounts)) {
      if (count > maxCount) {
        maxCount = count;
        dominant = impact;
      }
    }
    return dominant;
  }

  async generateComplexityHypothesisTable(stats: HypothesisResults) {
    const rows = [
      {
        Categoria: "Transacional (Cart, Checkout, Login)",
        "Nº de Páginas": stats.transactional.count,
        "WAB Score Médio": this.formatNumber(stats.transactional.meanWAB),
        "Diferença (%)": "N/A",
      },
      {
        Categoria: "Informacional (Home, Produto, Busca)",
        "Nº de Páginas": stats.informational.count,
        "WAB Score Médio": this.formatNumber(stats.informational.meanWAB),
        "Diferença (%)": this.formatNumber(stats.diffPercent) + "%",
      },
    ];

    await this.writeCSV("tabela_4_hipotese_complexidade.csv", rows);
  }

  async saveMethodologyMetadata(meta: string) {
    await fs.writeFile(
      path.join(this.outputDir, "logs", "methodology_metadata.txt"),
      meta,
    );
  }

  async generateQualityReport(rejectedSnapshots: AuditSnapshot[]) {
    const reportLines = [
      "=== Audit Quality Report ===",
      `Generated: ${new Date().toISOString()}`,
      `Total Rejected Snapshots: ${rejectedSnapshots.length}`,
      "",
      "--- Rejected Snapshots ---",
    ];

    if (rejectedSnapshots.length === 0) {
      reportLines.push("No invalid snapshots found. Dataset is clean.");
    } else {
      for (const snap of rejectedSnapshots) {
        reportLines.push(
          `[${snap.marketplace} - ${snap.pageType}] ${snap.filename}`,
        );
        reportLines.push(`  Reason: ${snap.exclusionReason}`);
        reportLines.push(`  Timestamp: ${snap.timestamp.toISOString()}`);
        reportLines.push("");
      }
    }

    await fs.writeFile(
      path.join(this.outputDir, "logs", "ingestion_errors.log"),
      reportLines.join("\n"),
    );
  }

  private async writeCSV(
    filename: string,
    records: Record<string, string | number>[],
  ) {
    const csvContent = stringify(records, {
      header: true,
      delimiter: ";", // Using semicolon for broader compatibility with Excel PT-BR (which uses comma for decimals)
    });

    await fs.writeFile(
      path.join(this.outputDir, "tables", filename),
      csvContent,
    );
  }
}
