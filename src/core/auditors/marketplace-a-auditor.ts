import { Page } from "@playwright/test";

import { BaseAuditor } from "./base-auditor";
import { MarketplaceConfig } from "../../types";
import { humanType } from "../humanizer";

const MARKETPLACE_A_CART_URL = "https://marketplace-a.example/cart";
const MARKETPLACE_A_ADD_TO_CART_WAIT = 5000;

export class MarketplaceAAuditor extends BaseAuditor {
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

      if (config.pages.includes("HOME")) {
        await page.goto(config.baseUrl, { waitUntil: "domcontentloaded" });
        await this.dismissConsent(page, config);
        await this.analyzePage(page, config, "HOME", runId);
      }

      if (config.pages.includes("SEARCH_RESULTS")) {
        const searchInput = page.locator(config.selectors.searchInput).first();
        await searchInput.click();
        await humanType(searchInput, config.searchTerm || "iphone", page);
        await page.keyboard.press("Enter");
        await page.waitForLoadState("domcontentloaded");
        await this.analyzePage(page, config, "SEARCH_RESULTS", runId);
      }

      if (config.pages.includes("PRODUCT")) {
        // Marketplace A: Click product
        const productLinks = page.locator(
          Array.isArray(config.selectors.productCard)
            ? config.selectors.productCard[0]
            : config.selectors.productCard,
        );
        if ((await productLinks.count()) > 0) {
          const index = (await productLinks.count()) > 2 ? 1 : 0;
          const link = productLinks.nth(index);

          const pagePromise = context.waitForEvent("page").catch(() => null);
          await link.click();
          const newPage = await pagePromise;
          const activePage = newPage || page;

          await activePage.waitForLoadState("domcontentloaded");
          await this.analyzePage(activePage, config, "PRODUCT", runId);

          if (config.pages.includes("CART")) {
            await this.runCartAndCheckout(activePage, config, runId);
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
   * Marketplace A add-to-cart shows an "added to cart" drawer on the product page
   * without changing the URL. Navigate explicitly to the cart page
   * instead of analyzing the drawer as CART.
   */
  private async runCartAndCheckout(
    activePage: Page,
    config: MarketplaceConfig,
    runId: string,
  ) {
    const addBtn = activePage
      .locator(config.selectors.addToCartButton as string)
      .first();

    if (!(await addBtn.isVisible())) return;

    const urlBeforeClick = activePage.url();
    await addBtn.click();
    await this.waitForStableUrl(activePage);

    const urlAfterClick = activePage.url();
    const isOnCartPage =
      urlAfterClick.includes("cart") || urlAfterClick.includes("carrinho");

    // Marketplace A shows a drawer without changing URL -- navigate to the actual cart page
    if (!isOnCartPage && urlAfterClick === urlBeforeClick) {
      console.log("Add-to-cart drawer detected. Navigating to cart page...");
      await this.randomWait(activePage, 1000, 2000);
      await activePage.goto(MARKETPLACE_A_CART_URL, { waitUntil: "domcontentloaded" });
      await this.waitForStableUrl(activePage, 1500, MARKETPLACE_A_ADD_TO_CART_WAIT);
    }

    await this.analyzePage(activePage, config, "CART", runId);

    if (!config.pages.includes("CHECKOUT_START")) return;

    const checkoutBtn = activePage
      .locator(config.selectors.checkoutButton as string)
      .first();

    if (!(await checkoutBtn.isVisible())) return;

    await checkoutBtn.click();
    await this.waitForStableUrl(activePage);
    await this.analyzePage(activePage, config, "CHECKOUT_START", runId);
  }

  private async auditLoginPage(config: MarketplaceConfig, runId: string) {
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
