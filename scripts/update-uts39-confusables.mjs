import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '16.0.0';
const sourceUrl = `https://www.unicode.org/Public/security/${version}/confusables.txt`;
const outputPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../src/uts39-data.ts',
);
const response = await fetch(sourceUrl);
if (!response.ok) {
    throw new Error(
        `Could not download UTS #39 mappings: ${response.status} ${response.statusText}`,
    );
}

const text = await response.text();
const sourceVersion = /^# Version:\s+([0-9.]+)\s*$/mu.exec(text)?.[1];
if (sourceVersion !== version) {
    throw new Error(
        `Expected Unicode ${version} data but received ${sourceVersion ?? 'unknown'}`,
    );
}
const mappings = [];
for (const line of text.split(/\r?\n/u)) {
    const data = line.split('#', 1)[0].trim();
    if (!data) {
        continue;
    }

    const [source, target] = data.split(';').map((value) => value.trim());
    if (!source || !target) {
        continue;
    }

    mappings.push([
        source
            .split(/\s+/u)
            .map((value) => String.fromCodePoint(Number.parseInt(value, 16)))
            .join(''),
        target
            .split(/\s+/u)
            .map((value) => String.fromCodePoint(Number.parseInt(value, 16)))
            .join(''),
    ]);
}

const escape = (value) =>
    [...value]
        .map((character) => `\\u{${character.codePointAt(0).toString(16)}}`)
        .join('');
const output = [
    `export const UTS39_VERSION = '${version}';`,
    `export const UTS39_CONFUSABLES: ReadonlyArray<readonly [string, string]> = [`,
    ...mappings.map(
        ([source, target]) => `    ['${escape(source)}', '${escape(target)}'],`,
    ),
    `];`,
    '',
].join('\n');

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, output, 'utf8');
console.log(`Generated ${mappings.length} UTS #39 mappings from ${sourceUrl}`);
