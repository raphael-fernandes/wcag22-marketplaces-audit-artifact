import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { AuditorFactory } from "./core/auditors/auditor-factory";
import { MarketplaceConfig } from "./types";
import { MARKETPLACES } from "./config/definitions";

const OUTPUT_DIR = path.resolve(process.cwd(), "output");

function countGeneratedReports(
  runId: string,
  marketplace: MarketplaceConfig,
): number {
  const safeName = marketplace.name.toLowerCase().replace(/\s+/g, "-");
  const prefix = `${runId}_${safeName}_`;

  try {
    const files = fs.readdirSync(OUTPUT_DIR);
    let count = 0;
    for (let i = 0; i < files.length; i++) {
      if (files[i].startsWith(prefix) && files[i].endsWith(".json")) {
        count++;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

async function main() {
  const runId = crypto.randomUUID().slice(0, 8);
  console.log(`Starting WCAG 2.2 AA Audit — Run ID: ${runId}`);

  const args = process.argv.slice(2);
  const filterIndex = args.indexOf("--filter");
  const filter =
    filterIndex !== -1 ? args[filterIndex + 1]?.toLowerCase() : null;
  const force = args.includes("--force");

  const marketplacesToAudit = filter
    ? MARKETPLACES.filter((m) => m.name.toLowerCase().includes(filter))
    : MARKETPLACES;

  if (marketplacesToAudit.length === 0) {
    console.error(`No marketplaces found matching filter: "${filter}"`);
    return;
  }

  let totalExpected = 0;
  let totalGenerated = 0;

  for (const marketplace of marketplacesToAudit) {
    console.log(`\n--- Starting Audit for ${marketplace.name} ---`);
    console.log(`Pages to audit: ${marketplace.pages.join(", ")}`);
    try {
      const auditor = AuditorFactory.create(marketplace.name);
      await auditor.run(marketplace, runId, force);
    } catch (error) {
      console.error(`Failed to audit ${marketplace.name}:`, error);
    }

    const expectedPages = marketplace.pages.length;
    const generatedPages = countGeneratedReports(runId, marketplace);
    totalExpected += expectedPages;
    totalGenerated += generatedPages;

    if (generatedPages < expectedPages) {
      console.warn(
        `⚠️  ${marketplace.name}: ${generatedPages}/${expectedPages} pages audited`,
      );
    } else {
      console.log(
        `✅ ${marketplace.name}: ${generatedPages}/${expectedPages} pages audited`,
      );
    }
    console.log(`--- Finished Audit for ${marketplace.name} ---\n`);
  }

  if (totalGenerated === 0) {
    console.log(
      "Process finished. No new audits generated (skipped due to cooldown or errors).",
    );
  } else if (totalGenerated < totalExpected) {
    console.warn(
      `Audit partially completed (Run ID: ${runId}). ${totalGenerated}/${totalExpected} pages audited. Check ./output folder.`,
    );
  } else {
    console.log(
      `Audit completed successfully (Run ID: ${runId}). ${totalGenerated}/${totalExpected} pages audited. Check ./output folder.`,
    );
  }
}

main().catch(console.error);
