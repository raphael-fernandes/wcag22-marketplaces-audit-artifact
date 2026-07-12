import "dotenv/config";
import crypto from "crypto";
import { AuditorFactory } from "../core/auditors/auditor-factory";
import { MARKETPLACES } from "../config/definitions";

async function verifyFullAudit() {
  const args = process.argv.slice(2);
  const marketplaceName = args[0];

  if (!marketplaceName) {
    console.error(
      "Please provide a marketplace name. Usage: npx ts-node src/scripts/verify-full-audit.ts 'Marketplace A'",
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

  const runId = crypto.randomUUID().slice(0, 8);
  console.log(`\nStarting Full Audit Verification for: ${marketplace.name}...`);
  console.log(`Run ID: ${runId}\n`);

  try {
    // Force HEADLESS=false if not specified, for visual debugging
    if (!process.env.HEADLESS) {
      process.env.HEADLESS = "false";
    }

    const forceRun = process.argv.includes("--force-run");

    const auditor = AuditorFactory.create(marketplace.name);
    const result = await auditor.run(marketplace, runId, forceRun);

    if (result) {
      console.log(`\n✅ Audit verified successfully for ${marketplace.name}`);
    } else {
      console.error(`\n❌ Audit verification failed for ${marketplace.name}`);
    }
  } catch (error) {
    console.error("\n❌ Fatal Error during verification:", error);
  }
}

verifyFullAudit();
