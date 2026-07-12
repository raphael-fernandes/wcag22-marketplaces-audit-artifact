import fs from "fs-extra";
import path from "path";
import { AnalysisReport } from "../types";

export class Reporter {
  private outputDir: string;

  constructor(outputDir: string = "output/accessibility_audit") {
    this.outputDir = path.resolve(process.cwd(), outputDir);
    fs.ensureDirSync(this.outputDir);
  }

  async saveReport(report: AnalysisReport, runId: string): Promise<void> {
    const filename = this.generateFilename(
      runId,
      report.marketplace,
      report.pageType,
      report.timestamp,
      "json",
    );
    const filePath = path.join(this.outputDir, filename);

    await fs.writeJson(filePath, report, { spaces: 2 });
    console.log(`Saved report to ${filePath}`);
  }

  async saveHtml(
    runId: string,
    marketplace: string,
    pageType: string,
    timestamp: string,
    htmlContent: string,
  ): Promise<void> {
    const filename = this.generateFilename(
      runId,
      marketplace,
      pageType,
      timestamp,
      "html",
    );
    const filePath = path.join(this.outputDir, filename);

    await fs.writeFile(filePath, htmlContent);
    console.log(`Saved HTML to ${filePath}`);
  }

  generateScreenshotPath(
    runId: string,
    marketplace: string,
    pageType: string,
    timestamp: string,
  ): string {
    const filename = this.generateFilename(
      runId,
      marketplace,
      pageType,
      timestamp,
      "png",
    );
    return path.join(this.outputDir, filename);
  }

  private generateFilename(
    runId: string,
    marketplace: string,
    pageType: string,
    timestamp: string | Date,
    extension: string,
  ): string {
    const safeName = marketplace.toLowerCase().replace(/\s+/g, "-");
    const safePage = pageType.toLowerCase();
    const timeStr =
      typeof timestamp === "string" ? timestamp : timestamp.toISOString();
    const safeTimestamp = new Date(timeStr).toISOString().replace(/[:.]/g, "-");
    return `${runId}_${safeName}_${safePage}_${safeTimestamp}.${extension}`;
  }
}
