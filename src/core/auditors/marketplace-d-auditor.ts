import { BrowserContext, Page } from "@playwright/test";

import { BaseAuditor } from "./base-auditor";
import { MarketplaceConfig } from "../../types";
import { humanType } from "../humanizer";

const MARKETPLACE_D_CHECKOUT_STABILITY_DURATION = 3000;
const MARKETPLACE_D_CHECKOUT_MAX_WAIT = 30000;
// URL parameter that filters search results to only show products with online payment
// Query parameter redacted for anonymization; the original filtered search
// results to listings that support online payment.
const MARKETPLACE_D_ONLINE_PAYMENT_FILTER = "online_payment=1";

export class MarketplaceDAuditor extends BaseAuditor {
  async run(
    config: MarketplaceConfig,
    runId: string,
    force: boolean,
  ): Promise<boolean> {
    if (!(await this.authManager.checkCoolDown(config.name, force)))
      return false;

    // LOGIN PAGE AUDIT (Private Context)
    if (config.pages.includes("LOGIN")) {
      await this.auditLoginPage(config, runId);
    }

    const context = await this.createBrowserContext(config);
    const page = await context.newPage();

    try {
      // 1. PERFORM LOGIN
      await this.authManager.performLogin(page, config);
      await this.authManager.saveSession(context, config.name);

      if (
        config.credentials?.email &&
        !(await this.authManager.verifyLoginSuccess(page, config))
      ) {
        console.error(`⛔ Login verification failed for ${config.name}`);
        return false;
      }

      // 2. HOME
      if (config.pages.includes("HOME")) {
        console.log(`Navigating to ${config.baseUrl}`);
        await page.goto(config.baseUrl, { waitUntil: "domcontentloaded" });
        await this.dismissConsent(page, config);
        await this.analyzePage(page, config, "HOME", runId);
      }

      // 3. SEARCH
      if (config.pages.includes("SEARCH_RESULTS")) {
        console.log("Performing search...");
        const searchInput = page.locator(config.selectors.searchInput).first();
        await searchInput.click({ force: true });
        await humanType(searchInput, config.searchTerm || "iphone", page);
        await page.keyboard.press("Enter");

        await page.waitForLoadState("domcontentloaded");
        await this.randomWait(page, 2000, 4000);

        // Filter results to only show products with online payment
        await this.applyOnlinePaymentFilter(page);

        await this.analyzePage(page, config, "SEARCH_RESULTS", runId);
      }

      // 4. PRODUCT
      if (config.pages.includes("PRODUCT")) {
        const productSelector = Array.isArray(config.selectors.productCard)
          ? config.selectors.productCard.join(",")
          : config.selectors.productCard;

        const productLinks = page.locator(productSelector);
        if ((await productLinks.count()) > 0) {
          // Click the second item if available to avoid ads, else first
          const index = (await productLinks.count()) > 2 ? 1 : 0;

          await productLinks.nth(index).scrollIntoViewIfNeeded();
          const pagePromise = context.waitForEvent("page").catch(() => null);
          await productLinks.nth(index).click();

          const newPage = await pagePromise;
          const activePage = newPage || page;
          await activePage.waitForLoadState("domcontentloaded");

          await this.analyzePage(activePage, config, "PRODUCT", runId);

          // 5. CHECKOUT (Marketplace D has no cart, goes straight to checkout)
          if (config.pages.includes("CHECKOUT_START")) {
            await this.runCheckoutFlow(activePage, context, config, runId);
          }
          if (newPage) await newPage.close();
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
   * Appends the online-payment filter parameter to the current search URL.
   * Products without online payment have no buy button, only Chat/Solicitar.
   */
  private async applyOnlinePaymentFilter(page: Page) {
    const currentUrl = page.url();
    const separator = currentUrl.includes("?") ? "&" : "?";
    const filteredUrl = currentUrl + separator + MARKETPLACE_D_ONLINE_PAYMENT_FILTER;

    console.log("Applying online-payment filter to search results...");
    await page.goto(filteredUrl, { waitUntil: "domcontentloaded" });
    await this.randomWait(page, 2000, 4000);
  }

  /**
   * Marketplace D checkout triggers 20+ redirects through auth and payment gateways.
   * Clicking "Comprar" may navigate the current tab or open a new one.
   */
  private async runCheckoutFlow(
    activePage: Page,
    context: BrowserContext,
    config: MarketplaceConfig,
    runId: string,
  ) {
    console.log("Attempting to click the buy button...");
    const buyBtns = Array.isArray(config.selectors.addToCartButton)
      ? config.selectors.addToCartButton
      : [config.selectors.addToCartButton];

    let buyButtonFound = false;
    for (const sel of buyBtns) {
      const btn = activePage.locator(sel).first();
      if (await btn.isVisible()) {
        buyButtonFound = true;
        const checkoutPagePromise = context
          .waitForEvent("page", { timeout: 5000 })
          .catch(() => null);

        await btn.click({ force: true });

        const checkoutPage = await checkoutPagePromise;
        const checkoutTarget = checkoutPage || activePage;

        await this.waitForStableUrl(
          checkoutTarget,
          MARKETPLACE_D_CHECKOUT_STABILITY_DURATION,
          MARKETPLACE_D_CHECKOUT_MAX_WAIT,
        );

        await this.analyzePage(checkoutTarget, config, "CHECKOUT_START", runId);

        if (checkoutPage) await checkoutPage.close();
        break;
      }
    }

    if (!buyButtonFound) {
      console.warn(
        "No buy button found on Marketplace D product page. Product may not support online payment.",
      );
    }
  }

  private async auditLoginPage(config: MarketplaceConfig, runId: string) {
    // Similar to original logic for private context login audit
    console.log(`[Private Audit] Login Page for ${config.name}...`);
    // Implementation omitted for brevity, would be similar to original
    // But wait! User asked to keep only necessary code.
    // I should probably implement it if it's considered "necessary" for the audit.
    // The original code had it. I will include a simplified version.

    if (!this.browser) await this.start();
    const ctx = await this.browser!.newContext({ locale: "pt-BR" });
    const page = await ctx.newPage();
    try {
      await page.goto(config.loginUrl);
      await this.dismissConsent(page, config);
      await this.analyzePage(page, config, "LOGIN", runId);
    } catch (e) {
      console.error("Login page audit failed", e);
    } finally {
      await ctx.close();
    }
  }
}
