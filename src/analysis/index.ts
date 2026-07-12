import fs from "fs/promises";
import path from "path";
import { DataIngestion } from "./ingest";
import { MetricCalculator } from "./metrics";
import { ReportGenerator } from "./report";
import { MarketplaceStats, PAGE_CATEGORIES } from "./types";

// Constants
const ANONYMIZE = process.argv.includes("--anonymize");

class AnalysisRunner {
  private ingestion = new DataIngestion();
  private metrics = new MetricCalculator();
  private reporter = new ReportGenerator();

  async run() {
    console.log("Starting Analysis...");

    // 0. Setup
    await this.reporter.initDirectories();

    // 1. Ingestion
    console.log("Step 1: Ingestion");
    await this.ingestion.scanDirectory();

    // Strict 24h window enforcement
    const validSnapshots = this.ingestion.getValidSnapshots();
    console.log(
      `Found ${validSnapshots.length} valid snapshots in the latest run.`,
    );

    if (validSnapshots.length === 0) {
      console.error(
        "No valid snapshots found in the last 24h window of the latest run.",
      );
      return;
    }

    const manifest = this.ingestion.getManifest(validSnapshots);
    await this.reporter.generateManifest(manifest);

    // Generate Quality Report
    const rejectedSnapshots = this.ingestion.getRejectedSnapshots();
    console.log(`Found ${rejectedSnapshots.length} rejected snapshots.`);
    await this.reporter.generateQualityReport(rejectedSnapshots);

    // 2. Metrics & Normalization
    console.log("Step 2: Metrics");

    // Marketplace Stats Aggregation
    const marketStatsMap = new Map<string, MarketplaceStats>();
    const normalizedViolations =
      this.metrics.normalizeViolations(validSnapshots);

    // Calculate Stats per Marketplace
    // Group snapshots by marketplace
    const marketSnapshots = new Map<string, typeof validSnapshots>();

    // Display-label mapping for the anonymized marketplaces
    const ANON_MAP: Record<string, string> = {
      "marketplace-a": "Marketplace A",
      "marketplace-b": "Marketplace B",
      "marketplace-c": "Marketplace C",
      "marketplace-d": "Marketplace D",
    };
    const anonMap = new Map<string, string>(Object.entries(ANON_MAP));

    for (const snap of validSnapshots) {
      if (!marketSnapshots.has(snap.marketplace)) {
        marketSnapshots.set(snap.marketplace, []);
      }
      marketSnapshots.get(snap.marketplace)!.push(snap);
    }

    // Compute Marketplace Level Metrics
    for (const [marketplace, snapshots] of marketSnapshots) {
      let totalV = 0;
      let totalWAB = 0;

      for (const snap of snapshots) {
        const wab = this.metrics.calculateWABScore(snap.data.violations);
        const snapRecalculatedViolations = wab.totalViolations;

        totalV += snapRecalculatedViolations;
        totalWAB += wab.score;
      }

      const pageCount = snapshots.length;

      marketStatsMap.set(marketplace, {
        marketplace: ANONYMIZE ? anonMap.get(marketplace)! : marketplace,
        pageCount,
        totalViolations: totalV,
        meanViolationsPerPage: totalV / pageCount,
        meanWABScore: totalWAB / pageCount,
      });
    }

    const marketStats = Array.from(marketStatsMap.values());

    // 3. Hypothesis Testing
    console.log("Step 3: Hypotheses");

    // H1: Transactional Complexity
    // Transactional: Cart, Checkout, Login
    // Informational: Home, Product, Search
    let transSum = 0;
    let transCount = 0;
    let infoSum = 0;
    let infoCount = 0;

    for (const snap of validSnapshots) {
      const wab = this.metrics.calculateWABScore(snap.data.violations).score;
      const normalizedPageType = snap.pageType.toLowerCase();

      if (
        (PAGE_CATEGORIES.TRANSACTIONAL as readonly string[]).includes(
          normalizedPageType,
        )
      ) {
        transSum += wab;
        transCount++;
      } else {
        infoSum += wab;
        infoCount++;
      }
    }

    const hypothesisResults = {
      transactional: {
        meanWAB: transCount > 0 ? transSum / transCount : 0,
        count: transCount,
      },
      informational: {
        meanWAB: infoCount > 0 ? infoSum / infoCount : 0,
        count: infoCount,
      },
      diffPercent: 0,
    };

    if (hypothesisResults.informational.meanWAB > 0) {
      const diff =
        (hypothesisResults.transactional.meanWAB -
          hypothesisResults.informational.meanWAB) /
        hypothesisResults.informational.meanWAB;
      hypothesisResults.diffPercent = diff * 100;
    }

    // Hypothesis Testing Output (legacy format)
    await fs.writeFile(
      path.join(
        this.reporter.getOutputDir(),
        "data",
        "hypothesis_1_complexity.json",
      ),
      JSON.stringify(hypothesisResults, null, 2),
    );

    // 4. Reporting
    console.log("Step 4: Reporting");
    await this.reporter.generateRankingTable(marketStats);
    await this.reporter.generateSeverityTable(normalizedViolations);
    await this.reporter.generateTopBarriersTable(normalizedViolations);
    await this.reporter.generateComplexityHypothesisTable(hypothesisResults);

    // Metadata
    // Try to parse axe-core version if possible
    let axeVersion = "Unknown";
    try {
      const pkgPath = path.resolve(
        process.cwd(),
        "node_modules",
        "@axe-core",
        "playwright",
        "package.json",
      );
      const pkgData = await fs.readFile(pkgPath, "utf-8");
      axeVersion = JSON.parse(pkgData).version;
    } catch {
      try {
        const pkgPath = path.resolve(
          process.cwd(),
          "node_modules",
          "axe-core",
          "package.json",
        );
        const pkgData = await fs.readFile(pkgPath, "utf-8");
        axeVersion = JSON.parse(pkgData).version;
      } catch {
        // Fallback
      }
    }

    const metadata = `
Analysis Date: ${new Date().toISOString()}
Node Version: ${process.version}
Axe-Core Version: ${axeVersion}
Total Valid Snapshots: ${validSnapshots.length}
Marketplaces: ${marketStats.map((s) => s.marketplace).join(", ")}
        `.trim();
    await this.reporter.saveMethodologyMetadata(metadata);

    // Figure extraction is omitted in this published dataset: the per-page
    // screenshots were removed for privacy and anonymization.

    console.log("Analysis Complete.");
  }
}

// Run
const runner = new AnalysisRunner();
runner.run().catch(console.error);
