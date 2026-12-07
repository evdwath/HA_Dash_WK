import fs from 'node:fs';
import path from 'node:path';

const PHP_ROOT = path.resolve(process.cwd(), 'php-app');

function walkPhp(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPhp(full, out);
    else if (entry.isFile() && entry.name.endsWith('.php')) out.push(full);
  }
  return out;
}

function checkBalancedDelimiters(code, filePath) {
  const stack = [];
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const closeToOpen = { '}': '{', ')': '(', ']': '[' };
  let i = 0;
  let line = 1;
  const n = code.length;

  while (i < n) {
    const ch = code[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    // Line comments // or #
    if ((ch === '/' && code[i + 1] === '/') || ch === '#') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    // Block comment /* ... */
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // Single-quoted string
    if (ch === "'") {
      i++;
      while (i < n) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === '\n') line++;
        if (code[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    // Double-quoted string
    if (ch === '"') {
      i++;
      while (i < n) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === '\n') line++;
        if (code[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (pairs[ch]) {
      stack.push({ ch, line });
    } else if (closeToOpen[ch]) {
      const top = stack.pop();
      if (!top || top.ch !== closeToOpen[ch]) {
        throw new Error(`Unmatched '${ch}' at ${filePath}:${line}`);
      }
    }
    i++;
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    throw new Error(`Unclosed '${unclosed.ch}' opened at ${filePath}:${unclosed.line}`);
  }
}

function checkRequirePaths(code, filePath) {
  const dir = path.dirname(filePath);
  const re = /require_once\s+__DIR__\s*\.\s*['"]([^'"]+)['"]\s*;/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const target = path.resolve(dir, '.' + m[1]);
    if (!fs.existsSync(target)) {
      throw new Error(`Missing require_once target '${target}' referenced in ${filePath}`);
    }
  }
}

const PHP_BUILTINS = new Set([
  'get_current_user',
  'header',
  'hash',
  'mail',
  'date',
  'time',
  'file',
  'readfile',
  'basename',
  'dirname',
  'strpos',
  'substr',
  'strlen',
  'explode',
  'implode',
  'json_encode',
  'json_decode',
]);

const declaredFunctions = new Map();

function checkGlobalFunctions(code, filePath) {
  for (const m of code.matchAll(/^\s*function\s+([a-zA-Z0-9_]+)\s*\(/gm)) {
    const fnName = m[1].toLowerCase();
    if (PHP_BUILTINS.has(fnName)) {
      throw new Error(`Global function '${m[1]}' in ${filePath} collides with PHP built-in function`);
    }
    if (declaredFunctions.has(fnName)) {
      throw new Error(`Duplicate global function '${m[1]}' in ${filePath} (already in ${declaredFunctions.get(fnName)})`);
    }
    declaredFunctions.set(fnName, filePath);
  }
}

const files = walkPhp(PHP_ROOT);
if (files.length === 0) {
  throw new Error('No PHP files found under php-app/');
}

for (const fp of files) {
  const content = fs.readFileSync(fp, 'utf8');
  if (!content.startsWith('<?php')) {
    throw new Error(`${fp} must start with <?php`);
  }
  checkBalancedDelimiters(content, fp);
  checkRequirePaths(content, fp);
  checkGlobalFunctions(content, fp);
}

console.log(`[lint:php] Verified ${files.length} PHP files (balanced delimiters, require_once paths & ${declaredFunctions.size} unique functions OK).`);
