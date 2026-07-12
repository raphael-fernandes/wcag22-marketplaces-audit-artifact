import { Page } from "@playwright/test";

import { BaseAuditor } from "./base-auditor";
import { MarketplaceConfig } from "../../types";
import { humanType } from "../humanizer";

const MARKETPLACE_C_WARRANTY_TIMEOUT = 10000;
const MARKETPLACE_C_CART_NAVIGATION_TIMEOUT = 15000;
const MARKETPLACE_C_CHECKOUT_TIMEOUT = 15000;

export class MarketplaceCAuditor extends BaseAuditor {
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
        // Marketplace C sometimes has issues with login verification if session persists differently
        // Log but don't strictly fail if we are unsure, but strict is safer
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
        // Marketplace C: Click product
        const selector = Array.isArray(config.selectors.productCard)
          ? config.selectors.productCard.join(",")
          : (config.selectors.productCard as string);

        // Wait for results to load
        try {
          await page.waitForSelector(selector, { timeout: 15000 });
        } catch {
          console.warn("Timeout waiting for product cards.");
        }

        const productLinks = page.locator(selector);

        // Fallback: If no products found (e.g. headless detection), go to a known product
        if ((await productLinks.count()) === 0) {
          console.warn(
            "No product links found on Search Results. Attempting direct navigation fallback.",
          );
          await page.goto(
            "https://marketplace-c.example/product",
          );
          await page.waitForLoadState("domcontentloaded");
          // Now we are on product page, so we don't need to click.
          // But we need to set 'activePage' to 'page' and skip the click logic.
          // Refactor: We can just let the loop proceed? No, the loop expects 'productLinks' to exist.

          // To be clean, we can treat this as "we clicked".
          // But we are ALREADY on the product page.

          // Analyze PRODUCT using current page
          await this.analyzePage(page, config, "PRODUCT", runId);

          // Execute CART logic directly on 'page'
          await this.runCartLogic(page, config, runId);
          return true; // Exit here or continue? BaseAuditor runs in sequence? No, run() handles flow.
          // Actually, we should probably wrap the Cart/Checkout logic in a helper method to avoid duplication.
        }

        if ((await productLinks.count()) > 0) {
          // Index 0 is usually fine for Marketplace C
          const link = productLinks.first();

          // Try to dismiss overlays again
          await this.dismissConsent(page, config);

          // Marketplace C: explicit navigation is more reliable than click
          const href = await link.getAttribute("href");

          const activePage = page;
          if (href) {
            const targetUrl = href.startsWith("http")
              ? href
              : `https://marketplace-c.example${href.startsWith("/") ? "" : "/"}${href}`;
            console.log(`Navigating to product: ${targetUrl}`);
            try {
              await page.goto(targetUrl);
            } catch {
              console.warn(
                `Failed to navigate to ${targetUrl}, trying click fallback.`,
              );
              await link.click({ force: true });
            }
          } else {
            console.warn("Product link has no href. Attempting click.");
            await link.click({ force: true });
          }

          await activePage.waitForLoadState("domcontentloaded");
          await this.analyzePage(activePage, config, "PRODUCT", runId);

          if (config.pages.includes("CART")) {
            await this.runCartLogic(activePage, config, runId);
          }
          // if (newPage) await newPage.close(); // No improved logic creates newPage variable here anymore.
          // Wait, 'newPage' is not defined in this scope now.
          // We removed line 97: const newPage = ...
          // So line 106 needs to be removed too.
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

  /**
   * Marketplace C add-to-cart navigates to a warranty page (full-page, not a modal),
   * then cross-domain to the cart at marketplace-c.example.
   * Checkout is a hash-based SPA route on the same carrinho subdomain.
   */
  protected async runCartLogic(
    activePage: Page,
    config: MarketplaceConfig,
    runId: string,
  ) {
    const addToCartSelector = Array.isArray(config.selectors.addToCartButton)
      ? config.selectors.addToCartButton.join(",")
      : (config.selectors.addToCartButton as string);

    const addBtn = activePage.locator(addToCartSelector).first();

    try {
      await addBtn.waitFor({ state: "visible", timeout: 5000 });
    } catch {
      return;
    }

    if (!(await addBtn.isVisible())) return;

    await addBtn.click({ force: true });

    await this.dismissWarrantyPage(activePage);
    await this.waitForCartPage(activePage);

    if (!this.isOnCartPage(activePage)) {
      console.warn("Failed to reach Marketplace C cart page.");
      return;
    }

    await this.analyzePage(activePage, config, "CART", runId);

    if (config.pages.includes("CHECKOUT_START")) {
      await this.navigateToCheckout(activePage, config, runId);
    }
  }

  /**
   * Marketplace C shows a full-page warranty/insurance screen after adding to cart.
   * The dismiss button ("Agora não") appears after the page loads.
   */
  private async dismissWarrantyPage(activePage: Page) {
    const warrantyDismissSelector =
      "button:has-text('Agora não'), button:has-text('Continuar para carrinho')";

    try {
      // Wait for either the warranty dismiss button or cart URL to appear
      await Promise.race([
        activePage
          .locator(warrantyDismissSelector)
          .first()
          .waitFor({ state: "visible", timeout: MARKETPLACE_C_WARRANTY_TIMEOUT }),
        activePage.waitForURL(/carrinho/, {
          timeout: MARKETPLACE_C_WARRANTY_TIMEOUT,
        }),
      ]);

      const dismissBtn = activePage.locator(warrantyDismissSelector).first();
      if (await dismissBtn.isVisible()) {
        console.log("Dismissing Marketplace C warranty/protection page...");
        await dismissBtn.click();
      }
    } catch {
      console.warn("Warranty page not detected or already on cart.");
    }
  }

  private async waitForCartPage(activePage: Page) {
    try {
      await activePage.waitForURL(/carrinho/, {
        timeout: MARKETPLACE_C_CART_NAVIGATION_TIMEOUT,
      });
    } catch {
      // Fallback: wait for URL to stabilize wherever we ended up
      await this.waitForStableUrl(activePage);
    }
  }

  private isOnCartPage(activePage: Page): boolean {
    const url = activePage.url();
    return url.includes("carrinho") || url.includes("carrinho");
  }

  /**
   * Cart → Checkout is a hash-based SPA navigation on marketplace-c.example.
   * Clicking "Continuar" transitions to #/identificacao (login/identification step).
   */
  private async navigateToCheckout(
    activePage: Page,
    config: MarketplaceConfig,
    runId: string,
  ) {
    const checkoutSelector = Array.isArray(config.selectors.checkoutButton)
      ? config.selectors.checkoutButton.join(",")
      : (config.selectors.checkoutButton as string);

    const checkoutBtn = activePage.locator(checkoutSelector).first();

    if (!(await checkoutBtn.isVisible())) {
      console.warn("Checkout button not visible on Marketplace C cart page.");
      return;
    }

    await checkoutBtn.click();

    // Marketplace C checkout uses hash-based SPA routing (#/identificacao, #/entrega, etc.)
    try {
      await activePage.waitForURL(
        /identificacao|login|checkout|pagamento|endereco/,
        { timeout: MARKETPLACE_C_CHECKOUT_TIMEOUT },
      );
    } catch {
      await this.waitForStableUrl(activePage);
    }

    await this.analyzePage(activePage, config, "CHECKOUT_START", runId);
  }
}
