import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'THIRD_PARTY_NOTICES.md');
const names = ['bidi-js', 'confusables', 'require-from-string'];
const normalize = (text) => text.replace(/\r\n?/gu, '\n').trimEnd() + '\n';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--write')) {
    throw new Error(
        'Usage: node scripts/swearproof-runtime-notices.mjs [--write]',
    );
}
const lock = JSON.parse(
    await readFile(resolve(root, 'package-lock.json'), 'utf8'),
);
// The reviewed Unicode License v3 notice is pinned independently of npm.
const unicodeDigest =
    '28bcb375e35383470338d04949f031399d5c336636027b096e3ae49eaa033c72';
const document = normalize(await readFile(output, 'utf8'));
const unicodeStart = '<!-- BEGIN UNICODE LICENSE -->\n\n```text\n';
const unicodeEnd = '```\n\n<!-- END UNICODE LICENSE -->';
const runtimeStart = '<!-- BEGIN RUNTIME LICENSES -->\n';
const runtimeEnd = '<!-- END RUNTIME LICENSES -->';
const [beforeUnicode, unicodeAndRest, ...extraUnicodeStarts] =
    document.split(unicodeStart);
const unicodeParts = unicodeAndRest?.split(unicodeEnd) ?? [];
if (
    extraUnicodeStarts.length ||
    unicodeParts.length !== 2 ||
    createHash('sha256').update(unicodeParts[0]).digest('hex') !== unicodeDigest
) {
    throw new Error(
        'Reviewed Unicode license is missing, duplicated or altered',
    );
}
const runtimeParts = unicodeParts[1].split(runtimeStart);
const runtimeTail = runtimeParts[1]?.split(runtimeEnd) ?? [];
if (
    runtimeParts.length !== 2 ||
    runtimeTail.length !== 2 ||
    beforeUnicode.includes(runtimeStart) ||
    beforeUnicode.includes(runtimeEnd) ||
    runtimeParts[0].includes(runtimeEnd)
) {
    throw new Error('Missing or ambiguous runtime notice section');
}
const runtimePaths = Object.entries(lock.packages ?? {})
    .filter(([path, pkg]) => path && !pkg.dev)
    .map(([path]) => path)
    .sort();
if (
    JSON.stringify(runtimePaths) !==
    JSON.stringify(names.map((name) => `node_modules/${name}`).sort())
) {
    throw new Error(
        'Runtime dependency inventory changed; review new licenses first',
    );
}
const sections = [];
for (const name of names) {
    const path = `node_modules/${name}`;
    const directory = resolve(root, path);
    const installed = JSON.parse(
        await readFile(resolve(directory, 'package.json'), 'utf8'),
    );
    const locked = lock.packages?.[path];
    if (
        !locked ||
        installed.name !== name ||
        installed.version !== locked.version ||
        installed.license !== 'MIT' ||
        locked.license !== 'MIT'
    ) {
        throw new Error(`Unexpected installed or locked metadata for ${name}`);
    }
    const files = (await readdir(directory)).filter((file) =>
        /^licen[cs]e(?:\.(?:txt|md))?$/iu.test(file),
    );
    if (files.length !== 1) {
        throw new Error(`Expected one unambiguous license file for ${name}`);
    }
    const text = normalize(
        await readFile(resolve(directory, files[0]), 'utf8'),
    );
    if (
        !/copyright/iu.test(text) ||
        !/permission is hereby granted/iu.test(text) ||
        !/permission notice/iu.test(text) ||
        !/without warranty/iu.test(text)
    ) {
        throw new Error(`Incomplete or unexpected MIT notice for ${name}`);
    }
    if (
        text.includes('```') ||
        text.includes('<!-- BEGIN') ||
        text.includes('<!-- END')
    ) {
        throw new Error(`Unexpected document delimiter in license for ${name}`);
    }
    sections.push(
        `### ${name} ${installed.version} — ${files[0]}\n\n` +
            '```text\n' +
            text +
            '```\n',
    );
}
const expected = '\n' + sections.join('\n') + '\n';
if (args[0] === '--write') {
    const updated =
        beforeUnicode +
        unicodeStart +
        unicodeParts[0] +
        unicodeEnd +
        runtimeParts[0] +
        runtimeStart +
        expected +
        runtimeEnd +
        runtimeTail[1];
    await writeFile(output, updated, 'utf8');
} else if (runtimeTail[0] !== expected) {
    throw new Error('Bundled runtime notices differ from installed licenses');
}
console.log(
    JSON.stringify({
        runtimeNotices: args[0] === '--write' ? 'collected' : 'verified',
        dependencies: names.length,
        unicodeNotice: 'verified',
    }),
);
