import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function verify() {
  console.log("Verifying setup...");
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("https://example.com");

  const results = await new AxeBuilder({ page })
    .withTags(["wcag22aa"])
    .analyze();
  console.log(`Violations found on example.com: ${results.violations.length}`);

  if (results.violations.length >= 0) {
    console.log("Setup Verified: Playwright and Axe are working.");
  }

  await browser.close();
}

verify().catch(console.error);
