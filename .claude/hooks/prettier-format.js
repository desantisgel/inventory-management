#!/usr/bin/env node
// PostToolUse hook: formats files edited by Claude (Write/Edit) with Prettier.
// Only handles files inside client/ with a supported extension. Never blocks.
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

let raw = '';
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(raw);
    const filePath = data?.tool_input?.file_path;
    if (!filePath) return;

    const projectDir = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '..', '..');
    const clientDir = path.join(projectDir, 'client');
    const abs = path.resolve(filePath);

    if (!abs.toLowerCase().startsWith(clientDir.toLowerCase() + path.sep)) return;
    if (!/\.(js|mjs|cjs|ts|vue|css|json|html)$/i.test(abs)) return;
    if (abs.includes(`${path.sep}node_modules${path.sep}`)) return;

    const prettierBin = path.join(clientDir, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
    if (!fs.existsSync(prettierBin)) return;

    execFileSync(process.execPath, [prettierBin, '--write', abs], { cwd: clientDir, stdio: 'ignore' });
    console.log(`Prettier formatted ${path.relative(projectDir, abs)}`);
  } catch (err) {
    console.error(`Prettier hook skipped: ${err.message}`);
  }
});
