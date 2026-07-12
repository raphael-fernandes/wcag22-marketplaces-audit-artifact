# Automated WCAG 2.2 Accessibility Audit — Source & Results

Source code and the anonymized result dataset of an automated WCAG 2.2 Level AA
accessibility audit of four Brazilian e-commerce marketplaces. Published so the
reported results can be independently verified.

The system has two phases:

1. **Collection** (`src/core`, `src/index.ts`): a Playwright-driven browser
   walks the transactional journey (Login → Home → Search → Product → Cart →
   Checkout) of each marketplace and runs axe-core (v4.11.0, rulesets
   `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`) on every page, saving one
   JSON result per page.
2. **Analysis** (`src/analysis`): a deterministic pipeline validates the
   collected JSON snapshots, computes the WAB Score (Σ violation instances ×
   severity weight) and generates the result tables.

## Setup

Requires Node.js 22 (version pinned in `.nvmrc`).

```bash
npm install
```

## Reproducing the analysis (works as-is)

The dataset in `output/accessibility_audit/` is the collected audit data. The
analysis phase regenerates every result table from it:

```bash
npx ts-node src/analysis/index.ts
```

Outputs are written to `output/data_analysis/` — ranking (`tabela_1`),
severity distribution (`tabela_2`), most frequent barriers (`tabela_3`) and the
transactional-vs-informational comparison (`tabela_4`), plus
`data/hypothesis_1_complexity.json` and run metadata under `logs/`.

## What was removed from this repository

To preserve security and to keep the audited companies anonymous, the
following were removed:

- **Screenshots and raw HTML page dumps** of the audited pages (captured from
  authenticated sessions).
- **Real marketplace identities**: names, URLs and domains were replaced by
  `Marketplace A–D` placeholders, and the site-specific CSS selectors in
  `src/config/definitions.ts` were replaced by illustrative generic selectors.
- **User credentials** and authenticated-session data.

In each audit JSON the per-violation node HTML is redacted, while the
violation **count** (the metric input) is preserved — so the analysis remains
fully reproducible.

## Running the collection system against real targets

The collection phase cannot run as-is, because the identifying configuration
was redacted. To run it against a real site you would need to:

1. Edit `src/config/definitions.ts` and provide, for each target: the real
   `baseUrl` / `loginUrl`, the CSS selectors for the journey (search input,
   product card, add-to-cart, checkout, login form, modals) and the list of
   pages to audit.
2. Copy `.env.example` to `.env` and fill in test-account credentials for the
   targets that require login.
3. Install the Playwright browser: `npx playwright install chromium`.
4. Run `npm start` (optionally `npm start -- --filter "<name>"` for a single
   target). The runner pauses for manual intervention when a CAPTCHA or 2FA
   challenge is detected.

Each run writes one JSON (axe-core results), one HTML dump and one screenshot
per page to `output/accessibility_audit/`, prefixed by a run ID; the analysis
phase then consumes the JSON files.
