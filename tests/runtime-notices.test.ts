import { spawnSync } from 'node:child_process';
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const names = ['bidi-js', 'confusables', 'require-from-string'];
const notice =
    'MIT License\nCopyright (c) Synthetic fixture\n' +
    'Permission is hereby granted. Include the permission notice.\n' +
    'Provided without warranty.\n';

function withFixture(
    run: (root: string, invoke: (...args: string[]) => number | null) => void,
) {
    const root = mkdtempSync(join(tmpdir(), 'swearproof-notices-'));
    try {
        mkdirSync(join(root, 'scripts'));
        const script = join(root, 'scripts', 'swearproof-runtime-notices.mjs');
        copyFileSync(
            join(process.cwd(), 'scripts', 'swearproof-runtime-notices.mjs'),
            script,
        );
        const packages: Record<string, { version: string; license: string }> =
            {};
        for (const name of names) {
            const path = `node_modules/${name}`;
            const metadata = { name, version: '1.0.0', license: 'MIT' };
            packages[path] = metadata;
            mkdirSync(join(root, path), { recursive: true });
            writeFileSync(
                join(root, path, 'package.json'),
                JSON.stringify(metadata),
            );
            writeFileSync(
                join(root, path, 'LICENSE'),
                notice.replace(/\n/gu, '\r\n'),
            );
        }
        writeFileSync(
            join(root, 'package-lock.json'),
            JSON.stringify({ packages }),
        );
        copyFileSync(
            join(process.cwd(), 'THIRD_PARTY_NOTICES.md'),
            join(root, 'THIRD_PARTY_NOTICES.md'),
        );
        run(root, (...args) => {
            const result = spawnSync(process.execPath, [script, ...args], {
                encoding: 'utf8',
                timeout: 5_000,
            });
            expect(result.error).toBeUndefined();
            return result.status;
        });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

describe('runtime notice collection (synthetic packages only)', () => {
    it('collects exact installed text and verifies without rewriting', () => {
        withFixture((root, invoke) => {
            expect(invoke()).toBe(1);
            expect(invoke('--write')).toBe(0);
            const file = join(root, 'THIRD_PARTY_NOTICES.md');
            const content = readFileSync(file, 'utf8');
            expect(
                content.match(/Copyright \(c\) Synthetic fixture/gu),
            ).toHaveLength(names.length);
            expect(invoke()).toBe(0);
            expect(readFileSync(file, 'utf8')).toBe(content);
            writeFileSync(
                file,
                content.replace('Synthetic fixture', 'changed'),
            );
            expect(invoke()).toBe(1);
        });
    });

    it('rejects a changed installed version and incomplete license', () => {
        withFixture((root, invoke) => {
            const directory = join(root, 'node_modules', 'confusables');
            const metadata = {
                name: 'confusables',
                version: '2.0.0',
                license: 'MIT',
            };
            writeFileSync(
                join(directory, 'package.json'),
                JSON.stringify(metadata),
            );
            expect(invoke('--write')).toBe(1);
            metadata.version = '1.0.0';
            writeFileSync(
                join(directory, 'package.json'),
                JSON.stringify(metadata),
            );
            writeFileSync(join(directory, 'LICENSE'), 'MIT');
            expect(invoke('--write')).toBe(1);
        });
    });

    it('rejects a missing or ambiguous installed license', () => {
        withFixture((root, invoke) => {
            const directory = join(root, 'node_modules', 'confusables');
            rmSync(join(directory, 'LICENSE'));
            expect(invoke('--write')).toBe(1);
            writeFileSync(join(directory, 'LICENSE'), notice);
            writeFileSync(join(directory, 'LICENSE.md'), notice);
            expect(invoke('--write')).toBe(1);
            rmSync(join(directory, 'LICENSE.md'));
            expect(invoke('--write')).toBe(0);
        });
    });
    it('rejects altered or missing Unicode text even when collecting runtime notices', () => {
        withFixture((root, invoke) => {
            const file = join(root, 'THIRD_PARTY_NOTICES.md');
            const original = readFileSync(file, 'utf8');
            expect(invoke('--write')).toBe(0);
            expect(readFileSync(file, 'utf8')).toContain(
                original
                    .split('<!-- BEGIN UNICODE LICENSE -->')[1]
                    .split('<!-- END UNICODE LICENSE -->')[0],
            );
            writeFileSync(
                file,
                original.replace('UNICODE LICENSE V3', 'altered'),
            );
            expect(invoke()).toBe(1);
            expect(invoke('--write')).toBe(1);
            writeFileSync(
                file,
                original.replace('<!-- BEGIN UNICODE LICENSE -->', ''),
            );
            expect(invoke('--write')).toBe(1);
        });
    });

    it('rejects changed dependency inventories and duplicate section markers', () => {
        withFixture((root, invoke) => {
            const file = join(root, 'THIRD_PARTY_NOTICES.md');
            const original = readFileSync(file, 'utf8');
            writeFileSync(
                file,
                original + '\n<!-- BEGIN RUNTIME LICENSES -->\n',
            );
            expect(invoke('--write')).toBe(1);
            writeFileSync(file, original);
            const lockFile = join(root, 'package-lock.json');
            const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
            lock.packages['node_modules/new-runtime'] = {
                version: '1.0.0',
                license: 'MIT',
            };
            writeFileSync(lockFile, JSON.stringify(lock));
            expect(invoke('--write')).toBe(1);
        });
    });
});
