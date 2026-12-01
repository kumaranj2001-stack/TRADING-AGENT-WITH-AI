#!/usr/bin/env node
/**
 * Targeted Scope Checker: inspects ONLY modified files (git status / git diff)
 * and runs only the relevant checks to avoid scanning or testing unaffected modules.
 */
import { execSync } from 'node:child_process';

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
}

const rawDiff = execSync('git status --porcelain', { encoding: 'utf8' });
const changed = rawDiff
  .split(/\r?\n/)
  .map((line) => line.slice(3).trim().replace(/\\/g, '/'))
  .filter(Boolean);

if (changed.length === 0) {
  console.log('No uncommitted file modifications detected. Running lightweight TypeScript check.');
  run('npx tsc --noEmit');
  process.exit(0);
}

console.log(`Changed files (${changed.length}):`);
changed.forEach((f) => console.log(`  - ${f}`));

const touchesInstitutional = changed.some((f) => f.includes('institutional/') || f.includes('OrderFlow'));
const touchesCoreRiskOrFeed = changed.some((f) =>
  f.startsWith('lib/governance/') ||
  f.startsWith('lib/ledger/') ||
  f.includes('liveMarketFeed') ||
  f.includes('marketSessionManager') ||
  f.includes('realMarketDataService') ||
  f.includes('ChiefReviewer') ||
  f.includes('RiskManager')
);

run('npx tsc --noEmit');
if (touchesCoreRiskOrFeed) run('npx tsx scripts/test_system_unification.ts');
if (touchesInstitutional) run('npx tsx scripts/test_institutional_suite.ts');

console.log('\nTargeted verification completed.');
