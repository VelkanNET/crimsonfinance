// Remove traduções do Chromium que o app não usa (~48 MB a menos).
const fs = require('node:fs');
const path = require('node:path');
const KEEP = new Set(['pt-BR.pak', 'en-US.pak']);
const dir = path.join(__dirname, '..', 'release', 'CrimsonFinance-win32-x64', 'locales');
for (const f of fs.readdirSync(dir)) if (!KEEP.has(f)) fs.rmSync(path.join(dir, f));
console.log('Idiomas mantidos:', fs.readdirSync(dir).join(', '));
