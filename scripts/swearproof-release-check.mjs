import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.SWEARPROOF_NPM_EXEC_PATH ?? process.env.npm_execpath;
if (!npm) throw new Error('Use npm run release:check');

function run(...args) {
    console.log('\n> npm ' + args.join(' '));
    execFileSync(process.execPath, [npm, ...args], {
        cwd: root,
        stdio: 'inherit',
    });
}

const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
if (
    manifest.name !== 'swearproof' ||
    !/^\d+\.\d+\.\d+$/u.test(manifest.version) ||
    [lock, lock.packages?.['']].some(
        (entry) =>
            entry?.name !== manifest.name ||
            entry?.version !== manifest.version,
    )
) {
    throw new Error(
        'Check the package name and version in both manifest and lockfile.',
    );
}
const url = manifest.repository?.url;
if (
    !/^git\+https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/u.test(url) ||
    url.toLowerCase().endsWith('-private.git') ||
    manifest.homepage !== url.slice(4, -4) + '#readme' ||
    manifest.bugs?.url !== url.slice(4, -4) + '/issues'
) {
    throw new Error(
        'Check the public repository, homepage and issue tracker URLs.',
    );
}
const output = '.release/swearproof-' + manifest.version + '.tgz';
if (existsSync(join(root, output))) {
    throw new Error(
        'Move or remove the previous tarball before retrying: ' + output,
    );
}

run('ci', '--include=dev', '--no-audit');
run('audit', '--include=dev', '--audit-level=low');
run('run', 'check:source');
run('run', 'verify:uts39');
run('run', 'smoke', '--', '--keep');

console.log('Verified ' + output);
if (manifest.private) {
    console.log('Private rehearsal only. This archive cannot be published.');
} else {
    console.log(
        'Review the archive before publishing manually. Nothing has been published.',
    );
}
