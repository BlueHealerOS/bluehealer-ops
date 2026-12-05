#!/usr/bin/env node
// Writes "BlueHealer CRM Import Template.xlsx" (People, Organizations and Lists sheets) from src/crm/schema.ts.
// Usage: node scripts/crm/write-import-template.mjs "<folder or .xlsx path outside this repository>"
// The workbook is for your own founders-only library: this script refuses a path inside the repository, where .xlsx files are not allowed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplate, orgHeaders, peopleHeaders } from './lib/import-template.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = process.argv[2];
if (!arg) { console.error('Give a folder or a .xlsx file path outside this repository.'); process.exit(2); }
let target = resolve(arg);
if (!target.toLowerCase().endsWith('.xlsx')) target = join(target, 'BlueHealer CRM Import Template.xlsx');
const rel = relative(repo, target);
if (!rel.startsWith('..') && !isAbsolute(rel)) { console.error('Refusing to write inside the repository. Choose a folder outside it.'); process.exit(2); }
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, buildTemplate());
console.log(`Wrote the template (People ${peopleHeaders().length} columns, Organizations ${orgHeaders().length}, plus Lists). Path: ${target}`);
