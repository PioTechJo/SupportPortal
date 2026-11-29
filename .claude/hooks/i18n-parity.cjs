#!/usr/bin/env node
/**
 * PostToolUse hook (Edit|Write): after src/i18n/locales/en.json or ar.json is
 * edited, make sure both files still have the same keys. Every user-facing
 * string needs an English AND an Arabic entry.
 *
 * Exit code 2 sends the list of missing keys back to Claude. Fails open on
 * any unexpected error (including a JSON file that is mid-edit and invalid
 * only if it cannot be parsed — that case is reported, since it is a real bug).
 */
const fs = require('fs');
const path = require('path');

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input || '{}');
    const filePath = data.tool_input && data.tool_input.file_path;
    if (!filePath) process.exit(0);

    const cwd = data.cwd || process.cwd();
    const rel = path.relative(cwd, path.resolve(cwd, filePath)).split(path.sep).join('/');
    if (!/^src\/i18n\/locales\/(en|ar)\.json$/.test(rel)) process.exit(0);

    const dir = path.join(cwd, 'src', 'i18n', 'locales');
    let en, ar;
    try {
      en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));
      ar = JSON.parse(fs.readFileSync(path.join(dir, 'ar.json'), 'utf8'));
    } catch (err) {
      process.stderr.write(`A locale file is not valid JSON: ${err.message}\n`);
      process.exit(2);
    }

    const enKeys = new Set(flatten(en));
    const arKeys = new Set(flatten(ar));
    const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));
    const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));
    if (missingInAr.length === 0 && missingInEn.length === 0) process.exit(0);

    const fmt = (label, keys) =>
      keys.length ? `${label} (${keys.length}):\n  ${keys.slice(0, 25).join('\n  ')}${keys.length > 25 ? '\n  ...' : ''}\n` : '';
    process.stderr.write(
      'i18n keys differ between en.json and ar.json. Add the missing entries to the other file.\n' +
        fmt('Missing in ar.json', missingInAr) +
        fmt('Missing in en.json', missingInEn)
    );
    process.exit(2);
  } catch {
    // fail open
  }
  process.exit(0);
});

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([key, value]) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? flatten(value, `${prefix}${key}.`)
      : [`${prefix}${key}`]
  );
}
