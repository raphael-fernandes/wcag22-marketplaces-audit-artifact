import fs from "fs/promises";
import path from "path";
import { parseISO, isValid } from "date-fns";
import { AuditSnapshot, ManifestEntry } from "./types";
import { DataValidator } from "./validator";
import { AnalysisReport } from "../types";

const OUTPUT_DIR = path.resolve(process.cwd(), "output/accessibility_audit");

// Only extract runId from filename — all other metadata comes from JSON content
// Format: {runId}_{rest}.json
const FILENAME_REGEX = /^([a-f0-9]{8})_.+\.json$/;

export class DataIngestion {
  private snapshots: AuditSnapshot[] = [];

  async scanDirectory(): Promise<void> {
    const files = await fs.readdir(OUTPUT_DIR);

    for (const file of files) {
      const match = file.match(FILENAME_REGEX);
      if (!match) continue;

      const [, runId] = match;

      try {
        const filePath = path.join(OUTPUT_DIR, file);
        const content = await fs.readFile(filePath, "utf-8");
        const data = JSON.parse(content) as AnalysisReport;

        // Extract metadata from JSON content (authoritative source)
        const marketplace = this.normalizeMarketplaceName(data.marketplace);
        const pageType = data.pageType.toLowerCase();
        const timestamp = parseISO(data.timestamp);

        if (!isValid(timestamp)) {
          console.warn(`Invalid timestamp in ${file}, skipping.`);
          continue;
        }

        // Try to find accompanying HTML file for content validation
        const htmlPath = filePath.replace(".json", ".html");
        let htmlContent: string | null = null;
        try {
          htmlContent = await fs.readFile(htmlPath, "utf-8");
        } catch {
          // It's okay if HTML doesn't exist, we skip content validation
        }

        const validator = new DataValidator();
        const validationResult = validator.validate(
          {
            filename: file,
            filePath,
            runId,
            marketplace,
            pageType,
            timestamp,
            data,
            isValid: true, // Placeholder
          },
          htmlContent,
        );

        this.snapshots.push({
          filename: file,
          filePath,
          runId,
          marketplace,
          pageType,
          timestamp,
          data,
          isValid: validationResult.isValid,
          exclusionReason: validationResult.reason || "",
        });
      } catch (err) {
        console.warn(`Failed to parse ${file}:`, err);
        this.snapshots.push({
          filename: file,
          filePath: path.join(OUTPUT_DIR, file),
          runId,
          marketplace: "unknown",
          pageType: "unknown",
          timestamp: new Date(0),
          data: {} as AnalysisReport,
          isValid: false,
          exclusionReason: "Corrupted JSON",
        });
      }
    }
  }

  /**
   * Normalizes marketplace name to a consistent lowercase-dashed format.
   * e.g. "Marketplace B" → "marketplace-b", "Marketplace C" → "marketplace-c"
   */
  private normalizeMarketplaceName(name: string): string {
    return name.toLowerCase().replace(/\s+/g, "-");
  }

  getValidSnapshots(): AuditSnapshot[] {
    // 1. Sort all by timestamp desc
    const sorted = [...this.snapshots].sort(
      (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
    );

    if (sorted.length === 0) return [];

    // 2. Group by [marketplace, pageType] and take the LATEST VALID one
    const latestMap = new Map<string, AuditSnapshot>();

    for (const snap of sorted) {
      if (!snap.isValid) continue;

      const key = `${snap.marketplace}|${snap.pageType}`;
      if (!latestMap.has(key)) {
        latestMap.set(key, snap);
      }
    }

    return Array.from(latestMap.values());
  }

  getRejectedSnapshots(): AuditSnapshot[] {
    return this.snapshots.filter((s) => !s.isValid);
  }

  getManifest(snapshots: AuditSnapshot[]): ManifestEntry[] {
    return snapshots.map((s) => ({
      marketplace: s.marketplace,
      pageType: s.pageType,
      filename: s.filename,
      timestamp: s.timestamp.toISOString(),
      totalViolations: s.data.totalViolations,
    }));
  }
}
