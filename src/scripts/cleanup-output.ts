/**
 * Cleanup script for the output directory.
 *
 * Keeps only the most recent complete & successful audit run per marketplace.
 * Deletes all older runs, incomplete runs, and orphan files.
 *
 * Usage:
 *   npx ts-node src/scripts/cleanup-output.ts              # dry-run (default)
 *   npx ts-node src/scripts/cleanup-output.ts --confirm     # destructive run
 */

import fs from "fs-extra";
import path from "path";

const OUTPUT_DIR = path.resolve(process.cwd(), "output/accessibility_audit");

/**
 * Required pages per marketplace to consider a run "complete".
 * Each marketplace must have all its listed pages present in a run.
 * Marketplace D has no cart/checkout (classifieds site).
 */
const DEFAULT_REQUIRED_PAGES = [
  "login",
  "home",
  "search_results",
  "product",
  "cart",
  "checkout_start",
];

const REQUIRED_PAGES_BY_MARKETPLACE: Record<string, string[]> = {
  "marketplace-d": ["login", "home", "search_results", "product"],
};

function getRequiredPages(marketplace: string): string[] {
  return REQUIRED_PAGES_BY_MARKETPLACE[marketplace] ?? DEFAULT_REQUIRED_PAGES;
}

interface ParsedFile {
  filename: string;
  runId: string;
  marketplace: string;
  page: string;
  timestamp: string;
  extension: string;
}

interface RunGroup {
  runId: string;
  marketplace: string;
  timestamp: string; // canonical timestamp for the run (comes from first file)
  files: string[]; // all filenames belonging to this run
  pages: Set<string>; // unique page types found (from .json files)
  isComplete: boolean;
}

/**
 * Parses the new filename format: {runId}_{marketplace}_{page}_{timestamp}.{ext}
 * Example: a1b2c3d4_marketplace-b_home_2026-02-09T23-45-00-000Z.json
 */
function parseFilename(filename: string): ParsedFile | null {
  const match = filename.match(
    /^([a-f0-9]{8})_(.+)_([a-z0-9_]+)_(\d{4}-\d{2}-\d{2}T[\d-.:]+Z)\.(\w+)$/,
  );

  if (match) {
    const [, runId, marketplace, page, timestamp, extension] = match;
    return {
      filename,
      runId,
      marketplace: marketplace.toLowerCase(),
      page: page.toLowerCase(),
      timestamp,
      extension,
    };
  }

  return null;
}

/**
 * Group files into "runs" based on Run ID.
 */
function groupIntoRuns(files: ParsedFile[]): Map<string, RunGroup[]> {
  // 1. Group by [marketplace, runId]
  const runMap = new Map<string, RunGroup>();

  for (const f of files) {
    const key = `${f.marketplace}|${f.runId}`;
    if (!runMap.has(key)) {
      runMap.set(key, {
        runId: f.runId,
        marketplace: f.marketplace,
        timestamp: f.timestamp,
        files: [],
        pages: new Set(),
        isComplete: false,
      });
    }

    const group = runMap.get(key)!;
    group.files.push(f.filename);

    // Keep the earliest timestamp as the "run timestamp"
    if (f.timestamp < group.timestamp) {
      group.timestamp = f.timestamp;
    }

    // Only count .json files for completeness (they are the audit results)
    if (f.extension === "json") {
      group.pages.add(f.page);
    }
  }

  // 2. Mark completeness and group by marketplace for the return result
  const result = new Map<string, RunGroup[]>();

  for (const group of runMap.values()) {
    const required = getRequiredPages(group.marketplace);
    group.isComplete = required.every((p) => group.pages.has(p));

    if (!result.has(group.marketplace)) result.set(group.marketplace, []);
    result.get(group.marketplace)!.push(group);
  }

  // 3. Sort runs within each marketplace by timestamp
  for (const runs of result.values()) {
    runs.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  return result;
}

function isOrphanFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.startsWith("debug_") ||
    lower.startsWith("error_") ||
    lower.startsWith("login_failure_") ||
    lower.startsWith("verify_login_")
  );
}

async function main() {
  const isConfirm = process.argv.includes("--confirm");

  console.log(
    `\n🧹 Output Cleanup Script (${isConfirm ? "⚠️  DESTRUCTIVE MODE" : "🔍 DRY RUN"})\n`,
  );

  if (!fs.existsSync(OUTPUT_DIR)) {
    console.error(`Output directory not found: ${OUTPUT_DIR}`);
    process.exit(1);
  }

  const allFiles = fs.readdirSync(OUTPUT_DIR).filter((f) => {
    const stat = fs.statSync(path.join(OUTPUT_DIR, f));
    return stat.isFile();
  });

  console.log(`Total files in output/: ${allFiles.length}\n`);

  // Separate orphan files from audit files
  const orphanFiles: string[] = [];
  const parsedFiles: ParsedFile[] = [];
  const unparsedFiles: string[] = [];

  for (const filename of allFiles) {
    if (isOrphanFile(filename)) {
      orphanFiles.push(filename);
      continue;
    }

    const parsed = parseFilename(filename);
    if (parsed) {
      parsedFiles.push(parsed);
    } else {
      unparsedFiles.push(filename);
    }
  }

  // Group into runs
  const runsByMarketplace = groupIntoRuns(parsedFiles);

  // Determine what to keep and what to delete
  const filesToKeep = new Set<string>();
  const filesToDelete = new Set<string>();

  for (const [marketplace, runs] of runsByMarketplace) {
    console.log(`━━━ ${marketplace.toUpperCase()} ━━━`);
    console.log(`  Total runs: ${runs.length}`);

    // Find the latest complete run
    const completeRuns = runs.filter((r) => r.isComplete);
    const latestComplete =
      completeRuns.length > 0 ? completeRuns[completeRuns.length - 1] : null;

    if (latestComplete) {
      console.log(
        `  ✅ Latest complete run: ${latestComplete.runId} (${latestComplete.timestamp})`,
      );
      console.log(`     Pages: ${[...latestComplete.pages].sort().join(", ")}`);
      for (const f of latestComplete.files) filesToKeep.add(f);
    } else {
      console.log(`  ⚠️  No complete run found for ${marketplace}!`);
    }

    // Mark all other runs for deletion
    for (const run of runs) {
      if (run === latestComplete) continue;
      const status = run.isComplete ? "older complete" : "incomplete";
      console.log(`  🗑️  ${status} run: ${run.runId} (${run.timestamp})`);
      for (const f of run.files) filesToDelete.add(f);
    }
    console.log();
  }

  // Orphan files
  if (orphanFiles.length > 0) {
    console.log(`━━━ ORPHAN FILES ━━━`);
    for (const f of orphanFiles) {
      console.log(`  🗑️  ${f}`);
      filesToDelete.add(f);
    }
    console.log();
  }

  // Unparsed files (can't identify — leave them alone but warn)
  if (unparsedFiles.length > 0) {
    console.log(`━━━ UNRECOGNIZED FILES (not touched) ━━━`);
    for (const f of unparsedFiles) {
      console.log(`  ❓ ${f}`);
    }
    console.log();
  }

  // Summary
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`  Files to KEEP:   ${filesToKeep.size}`);
  console.log(`  Files to DELETE: ${filesToDelete.size}`);
  console.log(`  Unrecognized:    ${unparsedFiles.length}`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━\n`);

  if (!isConfirm) {
    console.log("🔍 This was a DRY RUN. No files were deleted.");
    console.log(
      "   Run with --confirm to delete files:\n   npx ts-node src/scripts/cleanup-output.ts --confirm\n",
    );
    return;
  }

  // Execute deletion
  let deleted = 0;
  for (const filename of filesToDelete) {
    const filepath = path.join(OUTPUT_DIR, filename);
    try {
      if (fs.existsSync(filepath)) {
        fs.removeSync(filepath);
        deleted++;
      }
    } catch (err) {
      console.error(`  Failed to delete ${filename}:`, err);
    }
  }

  console.log(`✅ Deleted ${deleted} files. Kept ${filesToKeep.size} files.\n`);
}

main().catch(console.error);
