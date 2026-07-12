import { AuditSnapshot } from "./types";

interface ValidationResult {
  isValid: boolean;
  reason?: string;
}

export class DataValidator {
  /**
   * Validates a single audit snapshot for data integrity.
   */
  public validate(
    snapshot: AuditSnapshot,
    htmlContent: string | null,
  ): ValidationResult {
    // 1. Basic Schema Validation
    if (
      typeof snapshot.data.totalViolations !== "number" ||
      !Array.isArray(snapshot.data.violations)
    ) {
      return { isValid: false, reason: "Invalid Schema: Missing core fields" };
    }

    // 2. URL Validation
    const urlCheck = this.validateUrl(snapshot);
    if (!urlCheck.isValid) {
      return urlCheck;
    }

    // 3. Content Validation (HTML)
    // In this published dataset the raw HTML dumps were removed for privacy and
    // anonymization, so htmlContent is null and the HTML-based content check is
    // skipped. The dataset is already pre-validated (see output/data_analysis/logs).
    if (htmlContent !== null) {
      const contentCheck = this.validateContent(htmlContent);
      if (!contentCheck.isValid) {
        return contentCheck;
      }
    }

    return { isValid: true };
  }

  private validateUrl(snapshot: AuditSnapshot): ValidationResult {
    const url = snapshot.data.url.toLowerCase();
    const pageType = snapshot.pageType.toUpperCase();

    // Rule: HOME page should not be a login page
    if (pageType === "HOME") {
      if (url.includes("/login") || url.includes("/signin")) {
        return {
          isValid: false,
          reason: `Invalid URL for HOME: Detected login page (${snapshot.data.url})`,
        };
      }
    }

    // Rule: PRODUCT page should not be a login page (redirected)
    if (pageType === "PRODUCT") {
      if (url.includes("/login") || url.includes("/signin")) {
        return {
          isValid: false,
          reason: `Invalid URL for PRODUCT: Redirected to login (${snapshot.data.url})`,
        };
      }
    }

    return { isValid: true };
  }

  private validateContent(html: string): ValidationResult {
    // Rule: HTML size must be reasonable (> 20KB)
    // Empty or blocked pages are usually very small < 5KB
    if (html.length < 20_000) {
      return {
        isValid: false,
        reason: `Suspiciously small HTML size (${html.length} bytes). Likely blocked or empty.`,
      };
    }

    // Rule: Check for common "Access Denied" or "Verify" titles/text
    // Simple heuristic for now
    const lowerHtml = html.toLowerCase().substring(0, 5000); // Check head/early body
    if (
      lowerHtml.includes("<title>access denied") ||
      lowerHtml.includes("<title>verify it's you") ||
      lowerHtml.includes("are you human") ||
      lowerHtml.includes("solve this captcha") ||
      lowerHtml.includes("challenges.cloudflare.com") ||
      lowerHtml.includes("perimeterx")
    ) {
      return {
        isValid: false,
        reason: "Detected Bot Block / Anti-Scraping Challenge",
      };
    }

    return { isValid: true };
  }
}
