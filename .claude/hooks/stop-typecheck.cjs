#!/usr/bin/env node
/**
 * Stop hook: before Claude finishes a turn, type-check the project if any
 * TypeScript/TSX file under src/ has uncommitted changes. If `tsc` reports
 * errors, exit 2 so Claude keeps working and fixes them.
 *
 * Guards:
 *  - skips entirely when no .ts/.tsx source changed (pure Q&A, SQL-only turns);
 *  - skips when stop_hook_active is set, so a persistent error can never trap
 *    Claude in an endless loop (it gets exactly one retry per stop attempt);
 *  - fails open on unexpected errors.
 *
 * Run with --force to type-check regardless of git state (manual testing).
 */
const { execSync } = require('child_process');

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input || '{}');
    const force = process.argv.includes('--force');
    if (data.stop_hook_active) process.exit(0); // already retried once after this hook; don't loop

    const cwd = data.cwd || process.cwd();

    if (!force) {
      const changed = execSync('git status --porcelain -- src', { cwd, encoding: 'utf8' })
        .split('\n')
        .filter((line) => /\.(ts|tsx)\s*$/.test(line.trim()));
      if (changed.length === 0) process.exit(0);
    }

    try {
      execSync('npx tsc --noEmit -p .', { cwd, encoding: 'utf8', stdio: 'pipe', timeout: 200000 });
    } catch (err) {
      const output = String((err.stdout || '') + (err.stderr || '')).trim();
      if (!output) process.exit(0); // e.g. tsc could not start; don't block
      const lines = output.split('\n');
      const shown = lines.slice(0, 40).join('\n');
      const more = lines.length > 40 ? `\n... (${lines.length - 40} more lines)` : '';
      process.stderr.write(`TypeScript errors found (npm run lint). Fix them before finishing:\n${shown}${more}\n`);
      process.exit(2);
    }
  } catch {
    // fail open
  }
  process.exit(0);
});
