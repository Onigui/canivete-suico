'use strict';
// Uso: node scripts/release.js patch|minor|major
// Sobe a versão, confere se o CHANGELOG.md tem a seção nova, faz o commit e envia para a main.
// O GitHub Actions compila e publica a atualização sozinho.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const type = process.argv[2] || 'patch';
if (!['patch', 'minor', 'major'].includes(type)) {
  console.error('Use: patch, minor ou major');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });

const dirty = execSync('git status --porcelain', { cwd: root }).toString().trim();
if (dirty && !dirty.split('\n').every((l) => l.endsWith('CHANGELOG.md'))) {
  console.error('Há alterações não salvas (commit) além do CHANGELOG.md. Faça o commit antes de lançar.');
  process.exit(1);
}

run(`npm version ${type} --no-git-tag-version`);
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
if (!new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?`, 'm').test(changelog)) {
  console.warn(`\n⚠ O CHANGELOG.md não tem a seção "## [${version}]". A atualização vai aparecer como "Melhorias e correções".\n`);
}
run('git add package.json package-lock.json CHANGELOG.md');
run(`git commit -m "Versão ${version}"`);
run('git push');
console.log(`\n✔ Versão ${version} enviada. Acompanhe a compilação na aba Actions do GitHub.`);
