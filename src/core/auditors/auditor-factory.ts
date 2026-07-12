import { BaseAuditor } from "./base-auditor";
import { MarketplaceAAuditor } from "./marketplace-a-auditor";
import { MarketplaceBAuditor } from "./marketplace-b-auditor";
import { MarketplaceCAuditor } from "./marketplace-c-auditor";
import { MarketplaceDAuditor } from "./marketplace-d-auditor";
import { MarketplaceEAuditor } from "./marketplace-e-auditor";

export class AuditorFactory {
  static create(marketplaceName: string): BaseAuditor {
    const name = marketplaceName.toLowerCase();

    if (name.includes("marketplace a")) return new MarketplaceAAuditor();
    if (name.includes("marketplace b")) return new MarketplaceBAuditor();
    if (name.includes("marketplace c")) return new MarketplaceCAuditor();
    if (name.includes("marketplace d")) return new MarketplaceDAuditor();
    if (name.includes("marketplace e")) return new MarketplaceEAuditor();

    throw new Error(`No auditor found for marketplace: ${marketplaceName}`);
  }
}
