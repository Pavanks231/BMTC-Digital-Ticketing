import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
let capacitorPackagePath;

try {
  capacitorPackagePath = require.resolve('@capacitor/cli/package.json');
} catch {
  // The CLI is a development dependency and may be omitted in production installs.
  process.exit(0);
}

const capacitorRoot = resolve(capacitorPackagePath, '..');
const tarPackagePath = require.resolve('tar/package.json', { paths: [capacitorRoot] });
const tarVersion = JSON.parse(await readFile(tarPackagePath, 'utf8')).version;
if (Number(tarVersion.split('.')[0]) < 8) process.exit(0);

for (const relativePath of ['dist/util/template.js', 'dist/util/spm.js']) {
  const filePath = resolve(capacitorRoot, relativePath);
  const source = await readFile(filePath, 'utf8');
  if (source.includes('tar_1.extract')) {
    await writeFile(filePath, source.replaceAll('tar_1.extract', 'tar_1.x'));
  } else if (!source.includes('tar_1.x')) {
    throw new Error(`Unsupported Capacitor tar call in ${relativePath}; review the CLI update before continuing.`);
  }
}
