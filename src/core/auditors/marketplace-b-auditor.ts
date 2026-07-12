import { BaseAuditor } from "./base-auditor";
import { MarketplaceConfig } from "../../types";
import { humanType } from "../humanizer";

const MARKETPLACE_B_SEARCH_RESULTS_TIMEOUT = 15000;

export class MarketplaceBAuditor extends BaseAuditor {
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

        // Wait for search result items to render before analyzing
        try {
          await page.waitForSelector(config.selectors.productCard as string, {
            timeout: MARKETPLACE_B_SEARCH_RESULTS_TIMEOUT,
          });
        } catch {
          console.warn("Timeout waiting for Marketplace B search result items.");
        }

        await this.analyzePage(page, config, "SEARCH_RESULTS", runId);
      }

      if (config.pages.includes("PRODUCT")) {
        const productLinks = page.locator(
          config.selectors.productCard as string,
        );
        const productCount = await productLinks.count();
        if (productCount === 0) {
          console.warn(
            "No product links found on Marketplace B search results. Skipping PRODUCT, CART, and CHECKOUT_START.",
          );
        }
        if (productCount > 0) {
          // Marketplace B: Avoid sponsored? Usually first result is fine.
          const link = productLinks.nth(0);

          const pagePromise = context.waitForEvent("page").catch(() => null);
          await link.click();
          const newPage = await pagePromise;
          const activePage = newPage || page;

          await activePage.waitForLoadState("domcontentloaded");
          await this.analyzePage(activePage, config, "PRODUCT", runId);

          if (config.pages.includes("CART")) {
            const addBtn = activePage
              .locator(config.selectors.addToCartButton as string)
              .first();
            if (await addBtn.isVisible()) {
              await addBtn.click();
              // Cart drawer or redirect after add-to-cart
              await this.waitForStableUrl(activePage);

              // Go to Cart explicitly if needed, or if URL changed to /cart
              if (!activePage.url().includes("cart")) {
                // Try to find "Ir para o carrinho" or just navigate
                // For now, let's assume we want to audit the cart page itself
                await activePage.goto(
                  "https://marketplace-b.example/cart",
                );
              }

              await this.analyzePage(activePage, config, "CART", runId);

              if (config.pages.includes("CHECKOUT_START")) {
                const checkoutBtn = activePage
                  .locator(config.selectors.checkoutButton as string)
                  .first();
                if (await checkoutBtn.isVisible()) {
                  await checkoutBtn.click();
                  await this.analyzePage(
                    activePage,
                    config,
                    "CHECKOUT_START",
                    runId,
                  );
                }
              }
            }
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
   * Marketplace B's /login returns a 404 when accessed directly without
   * OpenID query parameters. Navigate to home and click the login link
   * to reach the signin page through the proper entry flow.
   */
  private async auditLoginPage(config: MarketplaceConfig, runId: string) {
    if (!this.browser) await this.start();
    const ctx = await this.browser!.newContext({ locale: "pt-BR" });
    const page = await ctx.newPage();
    try {
      await page.goto(config.baseUrl, { waitUntil: "domcontentloaded" });
      await this.dismissConsent(page, config);

      if (config.selectors.homePageLoginLink) {
        const loginLink = page
          .locator(config.selectors.homePageLoginLink)
          .first();

        if (await loginLink.isVisible({ timeout: 5000 })) {
          await loginLink.click();
          await page.waitForLoadState("domcontentloaded");
        } else {
          console.warn(
            "Marketplace B login link not found, falling back to direct navigation.",
          );
          await page.goto(config.loginUrl);
        }
      }

      await this.analyzePage(page, config, "LOGIN", runId);
    } catch (e) {
      console.error("Login page audit failed", e);
    } finally {
      await ctx.close();
    }
  }
}
