import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const examples = readdirSync(resolve(root, 'examples'))
    .filter((name) => name.endsWith('.ts'))
    .sort();
if (!examples.length) throw new Error('No examples found');
for (const name of examples) {
    console.log('\n--- ' + name + ' ---');
    execFileSync(
        process.execPath,
        [resolve(root, '.cache/examples', name.replace(/\.ts$/u, '.js'))],
        { cwd: root, stdio: 'inherit' },
    );
}
console.log(`${examples.length} examples passed.`);
