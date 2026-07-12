import { Page, BrowserContext, Locator } from "@playwright/test";
import { MarketplaceConfig, PageType } from "../types";
import path from "path";
import fs from "fs/promises";
import readline from "readline";
import { humanType } from "./humanizer";

export class AuthManager {
  private userDataDir: string;

  constructor(userDataDir: string) {
    this.userDataDir = userDataDir;
  }

  private getSessionPath(marketplaceName: string): string {
    return path.join(
      this.userDataDir,
      `auth_${marketplaceName.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.json`,
    );
  }

  async saveSession(context: BrowserContext, marketplaceName: string) {
    try {
      await fs.mkdir(this.userDataDir, { recursive: true });
      const state = await context.storageState();
      await fs.writeFile(
        this.getSessionPath(marketplaceName),
        JSON.stringify(state, null, 2),
      );
      console.log(`Saved session for ${marketplaceName}`);
    } catch (e) {
      console.warn(`Failed to save session for ${marketplaceName}`, e);
    }
  }

  async loadSession(marketplaceName: string): Promise<string | undefined> {
    const sessionPath = this.getSessionPath(marketplaceName);
    try {
      await fs.access(sessionPath);
      console.log(`Found existing session for ${marketplaceName}`);
      return sessionPath;
    } catch {
      return undefined;
    }
  }

  async checkCoolDown(
    marketplaceName: string,
    force: boolean = false,
  ): Promise<boolean> {
    const lockFile = path.join(
      this.userDataDir,
      `last_run_${marketplaceName.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.txt`,
    );
    try {
      const content = await fs.readFile(lockFile, "utf-8");
      const lastRun = new Date(content).getTime();
      const now = Date.now();
      const diffMinutes = (now - lastRun) / 1000 / 60;

      if (!force && diffMinutes < 15) {
        // 15 minute cool-down
        console.warn(
          `\n[COOLDOWN] Skipping ${marketplaceName} to avoid bot detection.`,
        );
        console.warn(
          `Last run was ${Math.round(diffMinutes)} minutes ago. Required wait: 15 minutes.`,
        );
        return false;
      }
    } catch {
      // No previous run file, proceed
    }

    // Update lock file
    try {
      await fs.mkdir(this.userDataDir, { recursive: true });
      await fs.writeFile(lockFile, new Date().toISOString());
    } catch (e) {
      console.error("Failed to update cool-down lock file", e);
    }
    return true;
  }

  async performLogin(page: Page, config: MarketplaceConfig) {
    if (!config.credentials?.email || !config.credentials?.password) {
      console.log(`No credentials found for ${config.name}, skipping login.`);
      return;
    }

    if (!config.selectors.login) {
      console.warn(
        `No login selectors configured for ${config.name}, skipping login.`,
      );
      return;
    }

    console.log(`Attempting login for ${config.name}...`);
    try {
      // NATURAL NAVIGATION: Go to Home -> Click Login
      console.log(`Navigating to Base URL: ${config.baseUrl}`);
      await page.goto(config.baseUrl, { waitUntil: "domcontentloaded" });
      await this.randomWait(page, 2000, 4000);

      // Navigate to Login Page
      await this.navigateToLoginPage(page, config);

      // Check if already logged in
      if (this.checkIfAlreadyLoggedIn(page)) {
        return;
      }

      // Dispatch to specific login handlers
      switch (config.name) {
        case "Marketplace D":
          await this.loginMarketplaceD(page, config);
          break;
        case "Marketplace A":
          await this.loginMarketplaceA(page, config);
          break;
        case "Marketplace E":
          await this.loginMarketplaceE(page, config);
          break;
        default:
          await this.loginStandard(page, config);
          break;
      }

      await page.waitForLoadState("domcontentloaded");
      await this.randomWait(page, 2000, 4000);

      console.log("Login sequence completed. Saving session...");
    } catch (e) {
      console.error(`Login failed for ${config.name}`, e);
      // ... error handling ...
      try {
        await page.screenshot({
          path: `output/accessibility_audit/login_failure_${config.name.replace(/\s+/g, "_")}_${Date.now()}.png`,
        });
      } catch {
        // Ignore screenshot error
      }

      await this.requestManualIntervention(
        page,
        `Login process failed (Timeout/Error). Check browser window. Original Error: ${(e as Error).message}`,
      );

      await this.saveSession(page.context(), config.name);
    }
  }

  private async navigateToLoginPage(page: Page, config: MarketplaceConfig) {
    if (config.selectors.homePageLoginLink) {
      console.log(
        `Looking for Login Link on Home Page: ${config.selectors.homePageLoginLink}`,
      );
      const loginLink = page
        .locator(config.selectors.homePageLoginLink)
        .first();

      const currentUrl = page.url().toLowerCase();
      const isOnLoginPage =
        currentUrl.includes("login") ||
        currentUrl.includes("signin") ||
        currentUrl.includes("entrar") ||
        currentUrl.includes("conta");

      if (isOnLoginPage) {
        console.log(
          "Already on login page (redirected?). Skipping link click.",
        );
      } else if (await loginLink.isVisible()) {
        await this.randomWait(page, 1000, 2000);
        await loginLink.click();
        await page.waitForLoadState("domcontentloaded");
        await this.randomWait(page, 2000, 4000);
      } else {
        console.error(
          `FAILED: Home page login link ('${config.selectors.homePageLoginLink}') not found.`,
        );
        // Continue anyway, maybe we can find fields? or rely on redirect
      }
    }
  }

  private checkIfAlreadyLoggedIn(page: Page): boolean {
    if (
      this.isUrlValid(page.url(), "HOME") &&
      !page.url().includes("login") &&
      !page.url().includes("signin") &&
      !page.url().includes("ap/signin") &&
      !page.url().includes("acesso")
    ) {
      console.log("Already logged in (redirected).");
      return true;
    }
    return false;
  }

  // --- SPECIFIC STRATEGIES ---

  private async loginMarketplaceD(page: Page, config: MarketplaceConfig) {
    console.log("Executing Marketplace D Login Strategy (Two-Step)...");
    const { emailInput, passwordInput } = config.selectors.login!; // submitButton handled manually

    // Step 1: Email
    const emailField = page.locator(emailInput).first();
    await this.waitForElement(page, emailField, "Email field");

    await this.randomWait(page, 500, 1500);
    await emailField.click();
    await humanType(emailField, config.credentials!.email!, page);
    await this.randomWait(page, 1000, 2000);

    // Click "Acessar" (Step 1 submit)
    const accessBtn = page.locator("button:has-text('Acessar')").first();
    if (await accessBtn.isVisible()) {
      console.log("Clicking 'Acessar'...");
      await accessBtn.hover();
      await this.randomWait(page, 300, 600);
      await accessBtn.click();
    } else {
      console.warn("'Acessar' button not found, pressing Enter...");
      await page.keyboard.press("Enter");
    }

    await this.randomWait(page, 3000, 5000);

    // Step 2: Password
    const passField = page.locator(passwordInput).first();
    await this.waitForElement(page, passField, "Password field");

    await passField.click();
    await humanType(passField, config.credentials!.password!, page);
    await this.randomWait(page, 1000, 2000);

    // Click "Entrar" (Step 2 submit)
    const enterBtn = page.locator("button:has-text('Entrar')").first();
    if (await enterBtn.isVisible()) {
      console.log("Clicking 'Entrar'...");
      await enterBtn.hover();
      await this.randomWait(page, 300, 600);
      await enterBtn.click();
    } else {
      await page.keyboard.press("Enter");
    }
    await this.checkMFA(page);
    await this.verifyLoginSuccess(page, config);
  }

  private async loginMarketplaceE(page: Page, config: MarketplaceConfig) {
    console.log("Executing Marketplace E Login Strategy (Dynamic Single Page)...");
    const { emailInput, passwordInput, submitButton } = config.selectors.login!;

    // Email
    const emailField = page.locator(emailInput).first();
    await this.waitForElement(page, emailField, "Email field");

    await emailField.click();
    await humanType(emailField, config.credentials!.email!, page);
    await this.randomWait(page, 1000, 2000);

    const passField = page.locator(passwordInput).first();
    const isPasswordVisible = await passField.isVisible().catch(() => false);

    if (isPasswordVisible) {
      console.log("Password field visible. Filling...");
      await passField.click();
      await humanType(passField, config.credentials!.password!, page);
      await this.randomWait(page, 1000, 2000);

      // Marketplace E's submit button starts disabled and enables after both fields are filled.
      // Use Enter key which is more reliable than waiting for the button state change.
      await page.keyboard.press("Enter");
    } else {
      console.log("Password hidden. Attempting multi-step...");
      const submitBtn = page.locator(submitButton).first();
      if (await submitBtn.isVisible()) await submitBtn.click({ force: true });
      else await page.keyboard.press("Enter");

      await this.randomWait(page, 2000, 4000);
      await this.waitForElement(page, passField, "Password field");

      await passField.click();
      await humanType(passField, config.credentials!.password!, page);
      await this.randomWait(page, 1000, 2000);

      await page.keyboard.press("Enter");
    }

    await this.checkMFA(page);
  }

  private async loginMarketplaceA(page: Page, config: MarketplaceConfig) {
    console.log("Executing Marketplace A Login Strategy (Two-Step)...");
    const { emailInput, passwordInput, submitButton } = config.selectors.login!;

    // Step 1: Email
    const emailField = page.locator(emailInput).first();
    await this.waitForElement(page, emailField, "Email field");
    await emailField.click();
    await humanType(emailField, config.credentials!.email!, page);
    await this.randomWait(page, 1000, 2000);

    // Click "Continuar" to advance to password step
    const continueBtn = page.locator(submitButton).first();
    await this.waitForElement(page, continueBtn, "Continue button");
    await continueBtn.click();
    await this.randomWait(page, 3000, 5000);

    // Step 2: Password (appears after "Continuar")
    const passField = page.locator(passwordInput).first();
    await this.waitForElement(page, passField, "Password field");
    await passField.click();
    await humanType(passField, config.credentials!.password!, page);
    await this.randomWait(page, 1000, 2000);

    // Submit login (same button selector reused for final submit)
    const loginBtn = page.locator(submitButton).first();
    if (await loginBtn.isVisible()) {
      await loginBtn.click();
    } else {
      await page.keyboard.press("Enter");
    }

    await this.checkMFA(page);
    await this.verifyLoginSuccess(page, config);
  }

  private async loginStandard(page: Page, config: MarketplaceConfig) {
    console.log("Executing Standard Login Strategy...");
    const { emailInput, passwordInput, submitButton } = config.selectors.login!;

    // Find password field first, then locate email in the same form.
    // This handles pages with multiple forms (e.g. Marketplace C signin + signup).
    const passField = page.locator(passwordInput).first();
    await this.waitForElement(page, passField, "Password field");

    const parentForm = passField.locator("xpath=ancestor::form");
    const hasParentForm = (await parentForm.count()) > 0;

    let emailField;
    if (hasParentForm) {
      // Email input in the same form as the password field
      emailField = parentForm.locator(emailInput).first();
    } else {
      // Fallback: use global selector
      emailField = page.locator(emailInput).first();
    }

    await this.waitForElement(page, emailField, "Email field");
    await emailField.click();
    await humanType(emailField, config.credentials!.email!, page);
    await this.randomWait(page, 1000, 1500);

    // Try submit if step-based (Marketplace B often is)
    if (config.name.includes("Marketplace B")) {
      // Marketplace B logic: Email -> Continue -> Password
      await page.keyboard.press("Enter"); // Often most reliable for Marketplace B
      await this.randomWait(page, 2000, 3000);
    }

    if (await passField.isVisible()) {
      await passField.click();
      await humanType(passField, config.credentials!.password!, page);
      await this.randomWait(page, 1000, 1500);

      let submitBtn;
      if (hasParentForm) {
        submitBtn = parentForm.locator(submitButton).first();
      } else {
        submitBtn = page.locator(submitButton).first();
      }

      if (await submitBtn.isVisible()) await submitBtn.click();
      else await page.keyboard.press("Enter");
    }

    await this.checkMFA(page);
  }

  private async waitForElement(page: Page, element: Locator, name: string) {
    try {
      await element.waitFor({ state: "visible", timeout: 10000 });
    } catch {
      console.warn(`${name} not found.`);
      await this.requestManualIntervention(page, `${name} missing.`);
    }
  }

  private async checkMFA(page: Page) {
    console.log("Checking for MFA...");
    await this.randomWait(page, 3000, 6000);

    const currentUrl = page.url().toLowerCase();
    let content = "";
    try {
      content = await page.content();
    } catch {
      /* ignore content fetch errors */
    }

    const isStillLoggingIn =
      (currentUrl.includes("login") && !currentUrl.includes("is_from_login")) ||
      currentUrl.includes("signin") ||
      currentUrl.includes("challenge") ||
      currentUrl.includes("security") ||
      currentUrl.includes("verification");

    const hasMfaIndicators =
      content &&
      (content.includes("Enter OTP") ||
        content.includes("authentication code") ||
        content.includes("código"));

    if (isStillLoggingIn || hasMfaIndicators) {
      await this.requestManualIntervention(page, "Potential MFA detected.");
    }
  }

  async requestManualIntervention(page: Page, reason: string) {
    console.log("\n==================================================");
    console.log(`⚠️  MANUAL INTERVENTION REQUIRED ⚠️`);
    console.log(`Reason: ${reason}`);
    console.log(`Current URL: ${page.url()}`);
    console.log(
      "Action: Please check your phone (app approval), email, or the browser state.",
    );
    console.log("Press ENTER to resume execution when ready...");
    console.log("==================================================\n");

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    await new Promise((resolve) =>
      rl.question("", () => {
        rl.close();
        resolve(true);
      }),
    );

    console.log("Resuming execution...");
    await this.randomWait(page, 2000, 4000); // Wait a bit after resumption
  }

  /**
   * Random wait with a bit more variance pattern
   */
  private async randomWait(page: Page, min: number, max: number) {
    const variance = Math.random() < 0.2 ? 1.5 : 1; // 20% chance of 1.5x wait
    const waitTime = Math.floor(
      (Math.random() * (max - min + 1) + min) * variance,
    );
    await page.waitForTimeout(waitTime);
  }

  /**
   * Verifies if the current URL is valid for the intended page type.
   * If it's a LOGIN page when we want HOME/PRODUCT, it returns false.
   */
  private isUrlValid(url: string, pageType: PageType): boolean {
    const lower = url.toLowerCase();

    // Explicit Marketplace E Captcha / Bot Check
    if (lower.includes("marketplace-e.example/verify/captcha")) {
      return false;
    }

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
  async verifyLoginSuccess(
    page: Page,
    config: MarketplaceConfig,
  ): Promise<boolean> {
    console.log(`Verifying login success for ${config.name}...`);
    // Wait for any redirects
    await this.randomWait(page, 2000, 4000);

    // 1. Check if "loggedInIndicator" selector is visible
    if (config.selectors.loggedInIndicator) {
      console.log(`Checking indicator: ${config.selectors.loggedInIndicator}`);
      try {
        await page.waitForSelector(config.selectors.loggedInIndicator, {
          state: "visible",
          timeout: 10000,
        });
        console.log("✅ Login confirmed via indicator.");
        return true;
      } catch {
        console.warn("⚠️ Login indicator not found automatically.");
      }
    }

    // 2. Check strict URL rules (should NOT be on login page)
    const currentUrl = page.url().toLowerCase();
    const isLoginUrl =
      currentUrl.includes("login") ||
      currentUrl.includes("signin") ||
      currentUrl.includes("entrar");

    if (isLoginUrl) {
      console.error(`❌ Still on login URL: ${currentUrl}`);
      await this.requestManualIntervention(
        page,
        "Login not completed. Still on login page. Please finish logging in.",
      );

      // Re-check after intervention
      const postInterventionUrl = page.url().toLowerCase();
      if (
        postInterventionUrl.includes("login") ||
        postInterventionUrl.includes("signin")
      ) {
        console.error("❌ User did not complete login. Aborting.");
        return false;
      }
    }

    // 3. Final fallback: URL is OK, assume partial success
    if (!config.selectors.loggedInIndicator && !isLoginUrl) {
      console.log(
        "No specific indicator configured, but URL looks OK. Assuming success.",
      );
      return true;
    }

    // If we had indicator but failed to find it, and URL is not login, give benefit of doubt
    if (!isLoginUrl) {
      console.log(
        "Indicator not found but URL is not login page. Proceeding cautiously.",
      );
      return true;
    }

    return false;
  }
}
