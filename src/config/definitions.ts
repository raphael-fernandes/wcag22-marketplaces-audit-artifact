import { MarketplaceConfig } from "../types";

const SEARCH_TERM = "iphone";

// NOTE (anonymization): marketplace identities, base/login URLs and the
// original site-specific CSS selectors have been redacted and replaced with
// generic placeholders. The configuration shape and the per-marketplace page
// coverage (Marketplace D has no traditional cart) are preserved so the method
// remains auditable. The selectors below are illustrative, not the originals.
const REDACTED_SELECTORS = {
  searchInput: 'input[type="search"]',
  searchButton: ['button[type="submit"]'],
  productCard: ['[data-testid="product-card"] a'],
  addToCartButton: ['button[data-testid="add-to-cart"]'],
  checkoutButton: 'button[data-testid="checkout"]',
  login: {
    emailInput: 'input[type="email"]',
    passwordInput: 'input[type="password"]',
    submitButton: 'button[type="submit"]',
  },
  homePageLoginLink: 'a[data-testid="login-link"]',
  loggedInIndicator: '[data-testid="account-menu"]',
  dismissModal: [
    "button:has-text('Aceitar')",
    "button:has-text('Entendi')",
    "button[aria-label='Fechar']",
  ],
};

const FULL_JOURNEY: MarketplaceConfig["pages"] = [
  "LOGIN",
  "HOME",
  "SEARCH_RESULTS",
  "PRODUCT",
  "CART",
  "CHECKOUT_START",
];

export const MARKETPLACES: MarketplaceConfig[] = [
  {
    name: "Marketplace A",
    baseUrl: "https://marketplace-a.example",
    loginUrl: "https://marketplace-a.example/login",
    searchTerm: SEARCH_TERM,
    pages: FULL_JOURNEY,
    selectors: REDACTED_SELECTORS,
    credentials: {
      email: process.env.MARKETPLACE_A_EMAIL,
      password: process.env.MARKETPLACE_A_PASSWORD,
    },
  },
  {
    name: "Marketplace B",
    baseUrl: "https://marketplace-b.example",
    loginUrl: "https://marketplace-b.example/login",
    searchTerm: SEARCH_TERM,
    pages: FULL_JOURNEY,
    selectors: REDACTED_SELECTORS,
    credentials: {
      email: process.env.MARKETPLACE_B_EMAIL,
      password: process.env.MARKETPLACE_B_PASSWORD,
    },
  },
  {
    name: "Marketplace C",
    baseUrl: "https://marketplace-c.example",
    loginUrl: "https://marketplace-c.example/login",
    searchTerm: SEARCH_TERM,
    pages: FULL_JOURNEY,
    selectors: REDACTED_SELECTORS,
    credentials: {
      email: process.env.MARKETPLACE_C_EMAIL,
      password: process.env.MARKETPLACE_C_PASSWORD,
    },
  },
  // Marketplace E excluded — strong bot detection triggered CAPTCHAs on every
  // navigation step. Auditor and factory registration are kept, but it was not
  // part of the audited sample.
  {
    name: "Marketplace D",
    baseUrl: "https://marketplace-d.example",
    loginUrl: "https://marketplace-d.example/login",
    searchTerm: SEARCH_TERM,
    // No traditional cart: classifieds-style flow goes straight to checkout.
    pages: ["LOGIN", "HOME", "SEARCH_RESULTS", "PRODUCT", "CHECKOUT_START"],
    selectors: REDACTED_SELECTORS,
    credentials: {
      email: process.env.MARKETPLACE_D_EMAIL,
      password: process.env.MARKETPLACE_D_PASSWORD,
    },
  },
];
