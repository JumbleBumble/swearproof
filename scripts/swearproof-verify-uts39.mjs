import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { UTS39_CONFUSABLES, UTS39_VERSION } from '../dist/uts39-data.js';

const url = `https://www.unicode.org/Public/security/${UTS39_VERSION}/confusables.txt`;
let source;
if (process.argv[2]) {
    source = await readFile(process.argv[2], 'utf8');
} else {
    const response = await fetch(url);
    if (!response.ok)
        throw new Error(`Unicode download failed: ${response.status}`);
    source = await response.text();
}
const version = /^# Version:\s+([0-9.]+)\s*$/mu.exec(source)?.[1];
if (version !== UTS39_VERSION) throw new Error('Unexpected Unicode version');

const pairs = [];
for (const line of source.split(/\r?\n/u)) {
    const entry = line.split('#', 1)[0].trim();
    if (!entry) continue;
    const fields = entry.split(';').map((field) => field.trim());
    if (
        fields.length !== 3 ||
        fields[2] !== 'MA' ||
        !fields
            .slice(0, 2)
            .every((field) => /^[0-9A-F]+(?:\s+[0-9A-F]+)*$/u.test(field))
    ) {
        throw new Error('Unexpected confusables record');
    }
    pairs.push(
        fields
            .slice(0, 2)
            .map((field) =>
                String.fromCodePoint(
                    ...field
                        .split(/\s+/u)
                        .map((hex) => Number.parseInt(hex, 16)),
                ),
            ),
    );
}
if (
    pairs.length !== 6355 ||
    JSON.stringify(pairs) !== JSON.stringify(UTS39_CONFUSABLES)
) {
    throw new Error('Bundled Unicode mapping data differs from source');
}
console.log(
    JSON.stringify({
        version,
        pairs: pairs.length,
        exactOrderedMatch: true,
        sourceSha256: createHash('sha256').update(source).digest('hex'),
    }),
);
