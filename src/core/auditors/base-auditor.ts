import { chromium } from "playwright-extra";
import { Browser, Page } from "@playwright/test";
import stealth from "puppeteer-extra-plugin-stealth";
import path from "path";
import { MarketplaceConfig, AnalysisReport, PageType } from "../../types";
import { AuthManager } from "../auth-manager";
import { Reporter } from "../reporter";
import { generateHumanPath } from "../humanizer";
import { AccessibilityScanner } from "../scanner";

// Register stealth plugin
chromium.use(stealth());

export abstract class BaseAuditor {
  protected browser: Browser | null = null;
  protected authManager: AuthManager;
  protected reporter: Reporter;
  protected userDataDir: string;

  constructor() {
    this.reporter = new Reporter();
    this.userDataDir = path.resolve(process.cwd(), "user_data");
    this.authManager = new AuthManager(this.userDataDir);
  }

  /**
   * Main entry point for the auditor.
   * Must be implemented by specific marketplace auditors to define their flow.
   */
  abstract run(
    config: MarketplaceConfig,
    runId: string,
    force: boolean,
  ): Promise<boolean>;

  async start() {
    this.browser = await chromium.launch({
      headless: process.env.HEADLESS === "true",
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-blink-features=AutomationControlled",
        "--window-size=1280,800",
        "--allow-running-insecure-content",
      ],
    });
  }

  async stop() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  /**
   * Creates a context with standard "human" settings
   */
  protected async createBrowserContext(config: MarketplaceConfig) {
    if (!this.browser) await this.start();

    // Check for existing session via AuthManager
    const storageState = await this.authManager.loadSession(config.name);

    const userAgent =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";

    // Randomize viewport slightly
    const width = 1280 + Math.floor(Math.random() * 20 - 10);
    const height = 800 + Math.floor(Math.random() * 20 - 10);

    return await this.browser!.newContext({
      viewport: { width, height },
      userAgent: userAgent,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
      storageState,
      ignoreHTTPSErrors: true,
    });
  }

  /**
   * Common analysis logic for any page
   */
  protected async analyzePage(
    page: Page,
    config: MarketplaceConfig,
    pageType: PageType,
    runId: string,
  ): Promise<void> {
    console.log(`Analyzing ${config.name} - ${pageType}...`);

    // Wait for stability
    await this.waitForStableUrl(page);

    // Robust wait for load
    try {
      await page
        .waitForLoadState("domcontentloaded", { timeout: 15000 })
        .catch(() => {});
      await page
        .waitForLoadState("networkidle", { timeout: 10000 })
        .catch(() => {});
      await this.randomWait(page, 2000, 4000);
    } catch {
      // Ignore load timeouts
    }

    // Inject Scanner
    const scanner = new AccessibilityScanner(page);
    const violations = await scanner.scan([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
    ]);

    // Build Report
    const violationByType: Record<string, number> = {};
    violations.forEach((v) => {
      violationByType[v.id] = (violationByType[v.id] || 0) + 1;
    });

    const report: AnalysisReport = {
      marketplace: config.name,
      pageType,
      url: page.url(),
      timestamp: new Date().toISOString(),
      totalViolations: violations.reduce((sum, v) => sum + v.nodes.length, 0),
      violationByType,
      violations,
    };

    // Save Artifacts
    try {
      const htmlContent = await page.content();
      await this.reporter.saveHtml(
        runId,
        config.name,
        pageType,
        report.timestamp,
        htmlContent,
      );

      const screenshotPath = this.reporter.generateScreenshotPath(
        runId,
        config.name,
        pageType,
        report.timestamp,
      );
      await page.screenshot({
        path: screenshotPath,
        fullPage: false,
      });
    } catch (e) {
      console.error(`Failed to save artifacts for ${pageType}`, e);
    }

    await this.reporter.saveReport(report, runId);
  }

  // --- Common Helpers ---

  protected async randomWait(page: Page, min: number, max: number) {
    const variance = Math.random() < 0.2 ? 1.5 : 1;
    const waitTime = Math.floor(
      (Math.random() * (max - min + 1) + min) * variance,
    );
    await page.waitForTimeout(waitTime);
  }

  protected async randomMouseMove(page: Page) {
    const width = 1280;
    const height = 800;

    const start = {
      x: Math.floor(Math.random() * width),
      y: Math.floor(Math.random() * height),
    };
    const end = {
      x: Math.floor(Math.random() * width),
      y: Math.floor(Math.random() * height),
    };

    const steps = 20 + Math.floor(Math.random() * 20);
    const path = generateHumanPath(start, end, steps);

    try {
      for (const point of path) {
        await page.mouse.move(point.x, point.y, { steps: 1 });
        if (Math.random() > 0.8) await page.waitForTimeout(Math.random() * 10);
      }
    } catch {
      // ignore
    }
  }

  protected async randomScroll(page: Page) {
    try {
      const height = await page.evaluate(() => document.body.scrollHeight);
      let currentScroll = 0;
      while (currentScroll < height) {
        const scrollAmount = Math.floor(Math.random() * 500) + 100;
        currentScroll += scrollAmount;
        await page.mouse.wheel(0, scrollAmount);
        await this.randomWait(page, 500, 1500);
        if (Math.random() > 0.8) {
          await page.mouse.wheel(0, -100);
          await this.randomWait(page, 500, 1000);
        }
        if (currentScroll > 3000) break;
      }
    } catch {
      // ignore
    }
  }

  protected async dismissConsent(page: Page, config: MarketplaceConfig) {
    if (
      !config.selectors.dismissModal ||
      config.selectors.dismissModal.length === 0
    )
      return;

    for (const selector of config.selectors.dismissModal) {
      try {
        const btn = page.locator(selector).first();
        if (await btn.isVisible({ timeout: 2000 })) {
          await btn.click({ force: true });
          await this.randomWait(page, 500, 1000);
          break;
        }
      } catch {
        // ignore
      }
    }
  }

  protected async waitForStableUrl(
    page: Page,
    stabilityDuration = 1500,
    maxWait = 15000,
  ) {
    let lastUrl = page.url();
    let stableTime = 0;
    const interval = 250;
    const startTime = Date.now();

    while (Date.now() - startTime < maxWait) {
      await page.waitForTimeout(interval);
      const currentUrl = page.url();
      if (currentUrl === lastUrl) {
        stableTime += interval;
        if (stableTime >= stabilityDuration) return;
      } else {
        lastUrl = currentUrl;
        stableTime = 0;
      }
    }
  }

  protected isUrlValid(url: string, pageType: PageType): boolean {
    const lower = url.toLowerCase();
    if (pageType === "HOME" || pageType === "PRODUCT") {
      if (
        lower.includes("/login") ||
        lower.includes("/signin") ||
        lower.includes("verify")
      ) {
        return false;
      }
    }
    return true;
  }
}
