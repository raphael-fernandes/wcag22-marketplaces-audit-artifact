import { Page } from "@playwright/test";

import { BaseAuditor } from "./base-auditor";
import { MarketplaceConfig } from "../../types";
import { humanType } from "../humanizer";

const MARKETPLACE_E_SEARCH_RESULTS_TIMEOUT = 15000;
const MARKETPLACE_E_CAPTCHA_CHECK_TIMEOUT = 3000;
const MARKETPLACE_E_CART_URL = "https://marketplace-e.example/cart";

export class MarketplaceEAuditor extends BaseAuditor {
  async run(
    config: MarketplaceConfig,
    runId: string,
    force: boolean,
  ): Promise<boolean> {
    if (!(await this.authManager.checkCoolDown(config.name, force)))
      return false;

    if (config.pages.includes("LOGIN"))
      await this.auditLoginPage(config, runId);

    const context = await this.createBrowserContext(config);
    const page = await context.newPage();

    try {
      await this.authManager.performLogin(page, config);
      await this.authManager.saveSession(context, config.name);

      if (
        config.credentials?.email &&
        !(await this.authManager.verifyLoginSuccess(page, config))
      ) {
        console.error(`⛔ Login verification failed for ${config.name}`);
        return false;
      }

      await this.detectAndHandleCaptcha(page);

      if (config.pages.includes("HOME")) {
        await this.navigateWithCaptchaRetry(page, config.baseUrl);
        await this.dismissConsent(page, config);
        await this.randomMouseMove(page);
        await this.analyzePage(page, config, "HOME", runId);
      }

      if (config.pages.includes("SEARCH_RESULTS")) {
        await this.performSearch(page, config);
        await this.analyzePage(page, config, "SEARCH_RESULTS", runId);
      }

      if (config.pages.includes("PRODUCT")) {
        const activePage = await this.navigateToProduct(page, config);

        if (!activePage) {
          console.warn(
            "Failed to navigate to Marketplace E product page. Skipping PRODUCT, CART, and CHECKOUT_START.",
          );
          return true;
        }

        await this.analyzePage(activePage, config, "PRODUCT", runId);

        if (config.pages.includes("CART")) {
          await this.addToCartAndNavigate(activePage, config);
          await this.analyzePage(activePage, config, "CART", runId);

          if (config.pages.includes("CHECKOUT_START")) {
            await this.navigateToCheckout(activePage, config, runId);
          }
        }
      }

      return true;
    } catch (e) {
      console.error(`Error auditing ${config.name}`, e);
      return false;
    } finally {
      await this.authManager.saveSession(context, config.name);
      await context.close();
    }
  }

  /**
   * Marketplace E login page does not trigger CAPTCHA, so navigate directly.
   */
  private async auditLoginPage(config: MarketplaceConfig, runId: string) {
    if (!this.browser) await this.start();
    const ctx = await this.browser!.newContext({ locale: "pt-BR" });
    const page = await ctx.newPage();
    try {
      await page.goto(config.loginUrl, { waitUntil: "domcontentloaded" });
      await this.dismissConsent(page, config);
      await this.analyzePage(page, config, "LOGIN", runId);
    } catch (e) {
      console.error("Marketplace E login page audit failed", e);
    } finally {
      await ctx.close();
    }
  }

  /**
   * Uses the search bar with human-like typing instead of direct URL navigation
   * to avoid triggering bot detection.
   */
  private async performSearch(page: Page, config: MarketplaceConfig) {
    const searchInput = page.locator(config.selectors.searchInput).first();

    try {
      await searchInput.waitFor({
        state: "visible",
        timeout: MARKETPLACE_E_SEARCH_RESULTS_TIMEOUT,
      });
    } catch {
      console.warn("Marketplace E search input not found. Retrying after navigation.");
      await this.navigateWithCaptchaRetry(page, config.baseUrl);
      await searchInput.waitFor({ state: "visible", timeout: 10000 });
    }

    await this.randomMouseMove(page);
    await searchInput.click();
    await this.randomWait(page, 500, 1000);
    await humanType(searchInput, config.searchTerm || "iphone", page);
    await this.randomWait(page, 500, 1500);
    await page.keyboard.press("Enter");
    await page.waitForLoadState("domcontentloaded");

    try {
      await page.waitForSelector(config.selectors.productCard as string, {
        timeout: MARKETPLACE_E_SEARCH_RESULTS_TIMEOUT,
      });
    } catch {
      console.warn("Timeout waiting for Marketplace E search result items.");
    }

    await this.detectAndHandleCaptcha(page);
    await this.randomWait(page, 1000, 2000);
  }

  /**
   * Navigates to a product page from search results.
   * Extracts href and navigates directly for reliability.
   */
  private async navigateToProduct(
    page: Page,
    config: MarketplaceConfig,
  ): Promise<Page | null> {
    const productLinks = page.locator(config.selectors.productCard as string);
    const productCount = await productLinks.count();

    if (productCount === 0) {
      console.warn("No product links found on Marketplace E search results.");
      return null;
    }

    const link = productLinks.first();
    const href = await link.getAttribute("href");

    if (!href) {
      console.warn("Marketplace E product link has no href. Attempting click.");
      await this.randomMouseMove(page);
      await link.click();
      await page.waitForLoadState("domcontentloaded");
      await this.detectAndHandleCaptcha(page);
      return page;
    }

    const targetUrl = href.startsWith("http")
      ? href
      : `https://marketplace-e.example${href.startsWith("/") ? "" : "/"}${href}`;

    console.log(
      `Navigating to Marketplace E product: ${targetUrl.substring(0, 80)}...`,
    );
    await this.randomMouseMove(page);
    await this.randomWait(page, 1000, 2000);
    await this.navigateWithCaptchaRetry(page, targetUrl);
    await page.waitForLoadState("domcontentloaded");

    return page;
  }

  /**
   * Clicks "Add to Cart" on the product page, then navigates to the cart.
   */
  private async addToCartAndNavigate(page: Page, config: MarketplaceConfig) {
    const addToCartSelector = Array.isArray(config.selectors.addToCartButton)
      ? config.selectors.addToCartButton.join(",")
      : (config.selectors.addToCartButton as string);

    const addBtn = page.locator(addToCartSelector).first();

    try {
      await addBtn.waitFor({ state: "visible", timeout: 10000 });
    } catch {
      console.warn(
        "Marketplace E add-to-cart button not visible. Navigating to cart directly.",
      );
      await this.navigateWithCaptchaRetry(page, MARKETPLACE_E_CART_URL);
      return;
    }

    await this.randomMouseMove(page);
    await addBtn.click();
    await this.randomWait(page, 2000, 4000);
    await this.waitForStableUrl(page);

    if (!page.url().includes("cart")) {
      await this.navigateWithCaptchaRetry(page, MARKETPLACE_E_CART_URL);
    }
  }

  /**
   * Clicks the checkout button on the cart page and analyzes the checkout start.
   */
  private async navigateToCheckout(
    page: Page,
    config: MarketplaceConfig,
    runId: string,
  ) {
    const checkoutSelector = Array.isArray(config.selectors.checkoutButton)
      ? config.selectors.checkoutButton.join(",")
      : (config.selectors.checkoutButton as string);

    const checkoutBtn = page.locator(checkoutSelector).first();

    try {
      await checkoutBtn.waitFor({ state: "visible", timeout: 10000 });
    } catch {
      console.warn("Marketplace E checkout button not visible on cart page.");
      return;
    }

    await checkoutBtn.click();
    await this.waitForStableUrl(page);
    await this.detectAndHandleCaptcha(page);
    await this.analyzePage(page, config, "CHECKOUT_START", runId);
  }

  /**
   * Checks if the current URL is a CAPTCHA verification page.
   * If detected, triggers manual intervention and waits for resolution.
   */
  private async detectAndHandleCaptcha(page: Page): Promise<boolean> {
    await this.randomWait(page, 500, 1000);
    const url = page.url().toLowerCase();

    if (!url.includes("/verify/captcha") && !url.includes("/verify/traffic")) {
      return false;
    }

    console.warn(`🔒 Marketplace E CAPTCHA detected at: ${page.url()}`);
    await this.authManager.requestManualIntervention(
      page,
      "Marketplace E CAPTCHA detected. Please solve the puzzle in the browser window.",
    );

    // Verify CAPTCHA was solved
    const postUrl = page.url().toLowerCase();
    if (
      postUrl.includes("/verify/captcha") ||
      postUrl.includes("/verify/traffic")
    ) {
      console.error("CAPTCHA not solved. Requesting another attempt.");
      await this.authManager.requestManualIntervention(
        page,
        "CAPTCHA still present. Please solve it and press ENTER.",
      );
    }

    return true;
  }

  /**
   * Navigates to a URL and handles CAPTCHA if triggered.
   */
  private async navigateWithCaptchaRetry(page: Page, url: string) {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await this.randomWait(
      page,
      MARKETPLACE_E_CAPTCHA_CHECK_TIMEOUT,
      MARKETPLACE_E_CAPTCHA_CHECK_TIMEOUT + 1000,
    );

    const wasCaptcha = await this.detectAndHandleCaptcha(page);

    // If CAPTCHA was solved, the page may have redirected. Re-navigate if needed.
    if (wasCaptcha && !page.url().includes(new URL(url).pathname)) {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await this.randomWait(page, 2000, 4000);
      await this.detectAndHandleCaptcha(page);
    }
  }
}
