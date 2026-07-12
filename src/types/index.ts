type MarketplaceName =
  | "Marketplace A"
  | "Marketplace B"
  | "Marketplace C"
  | "Marketplace E"
  | "Marketplace F"
  | "Marketplace D";

export type PageType =
  | "HOME"
  | "LOGIN"
  | "SEARCH_RESULTS"
  | "PRODUCT"
  | "CART"
  | "CHECKOUT_START";

interface MarketplaceSelectors {
  searchInput: string;
  searchButton?: string | string[];
  productCard: string | string[]; // Generic selector or array of selectors
  addToCartButton: string | string[];
  cartButton?: string; // To go to cart if not automatic
  checkoutButton: string; // Information to find the checkout button in cart
  login?: {
    emailInput: string;
    passwordInput: string;
    submitButton: string;
  };
  homePageLoginLink?: string; // Selector for the login button on the home page (Natural Navigation)
  loggedInIndicator?: string; // Verification selector (e.g. My Account link)
  loginField?: string; // To verify we are at login
  dismissModal?: string[]; // Array of selectors to close popups/modals
  validation?: {
    [key in PageType]?: {
      urlContains?: string;
      requiredElement?: string;
    };
  };
}

export interface MarketplaceConfig {
  name: MarketplaceName;
  baseUrl: string;
  loginUrl: string;
  searchTerm: string; // Generic term for search test
  pages: PageType[]; // Which pages to audit for this marketplace
  selectors: MarketplaceSelectors;
  credentials?: {
    email?: string;
    password?: string;
  };
}

export interface WcagViolation {
  id: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null;
  description: string;
  helpUrl: string;
  nodes: string[]; // HTML snippets or selectors
}

export interface AnalysisReport {
  marketplace: MarketplaceName;
  pageType: PageType;
  url: string;
  timestamp: string;
  totalViolations: number;
  violationByType: Record<string, number>; // e.g. "color-contrast": 5
  violations: WcagViolation[];
}
