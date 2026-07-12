import "dotenv/config";
import { AuthManager } from "../core/auth-manager";
import { MARKETPLACES } from "../config/definitions";
import { chromium } from "playwright-extra";
import stealth from "puppeteer-extra-plugin-stealth";
import path from "path";

// Register stealth plugin
chromium.use(stealth());

async function customTestLogin() {
  const args = process.argv.slice(2);
  const marketplaceName = args[0];

  if (!marketplaceName) {
    console.error(
      "Please provide a marketplace name. Usage: npx ts-node src/scripts/verify-login.ts 'Marketplace A'",
    );
    process.exit(1);
  }

  const marketplace = MARKETPLACES.find((m) =>
    m.name.toLowerCase().includes(marketplaceName.toLowerCase()),
  );

  if (!marketplace) {
    console.error(`Marketplace '${marketplaceName}' not found.`);
    process.exit(1);
  }

  console.log(`Testing Login for: ${marketplace.name}`);

  // Check for credentials
  if (!marketplace.credentials?.email || !marketplace.credentials?.password) {
    console.warn(
      `WARNING: No credentials found for ${marketplace.name} in .env file.`,
    );
    console.warn("Please add them to .env and try again.");
  }

  const userDataDir = path.resolve(process.cwd(), "user_data");
  const authManager = new AuthManager(userDataDir);

  const browser = await chromium.launch({
    headless: false, // HEADFUL for testing!
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--window-size=1280,800",
    ],
  });

  const context = await browser.newContext({
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1280, height: 800 },
  });

  const page = await context.newPage();

  try {
    console.log("Launching browser...");
    await authManager.performLogin(page, marketplace);
    await authManager.saveSession(context, marketplace.name);

    console.log("Taking screenshot of login result...");
    await page.screenshot({
      path: `output/accessibility_audit/verify_login_${marketplace.name.replace(/\s+/g, "_")}.png`,
      fullPage: true,
    });

    console.log("Login Verification Completed. Check output folder.");
  } catch (e) {
    console.error("Login verification failed:", e);
  } finally {
    await browser.close();
  }
}

customTestLogin();
