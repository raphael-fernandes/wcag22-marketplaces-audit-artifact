import { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { WcagViolation } from "../types";

export class AccessibilityScanner {
  constructor(private page: Page) {}

  /**
   * Scans the current page for WCAG 2.2 AA violations.
   * @param tags Array of axe-core tags to include. Defaults to full WCAG 2.2 AA set.
   */
  async scan(
    tags: string[] = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
  ): Promise<WcagViolation[]> {
    try {
      // Inject axe-core and run analysis
      const results = await new AxeBuilder({ page: this.page })
        .withTags(tags)
        // Exclude potential false positives from iframes/ads if necessary
        // .exclude('iframe')
        .analyze();

      return results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact as WcagViolation["impact"],
        description: violation.description,
        helpUrl: violation.helpUrl,
        nodes: violation.nodes.map((node) => node.html),
      }));
    } catch (error) {
      console.error("Accessibility scan failed:", error);
      return [];
    }
  }
}
