import { spawnSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SWEARPROOF_LIMITS } from 'swearproof';

const docs = [
    'README.md',
    'docs/api.md',
    'docs/configuration.md',
    'docs/compatibility.md',
    'docs/mapping-sources.md',
    'THIRD_PARTY_NOTICES.md',
    'SECURITY.md',
];
const text = (path: string) => readFileSync(path, 'utf8');

describe('public documentation', () => {
    it('resolves relative links and documented heading anchors', () => {
        for (const path of docs) {
            for (const match of text(path).matchAll(
                /\[[^\]]+\]\(([^)]+)\)/gu,
            )) {
                const [target, anchor] = match[1].split('#');
                if (/^[a-z]+:/iu.test(target)) continue;
                const local = target
                    ? resolve(dirname(path), target)
                    : resolve(path);
                expect(existsSync(local), path + ': ' + match[1]).toBe(true);
                if (!anchor) continue;
                const headings = [
                    ...text(local).matchAll(/^#{1,6} (.+)$/gmu),
                ].map(([, heading]) =>
                    heading
                        .toLowerCase()
                        .replace(/[^\p{L}\p{N} -]/gu, '')
                        .replace(/ /gu, '-'),
                );
                expect(headings, path + ': ' + match[1]).toContain(anchor);
            }
        }
    });

    it('documents every fixed limit and public named export', () => {
        const configuration = text('docs/configuration.md');
        for (const [key, value] of Object.entries(SWEARPROOF_LIMITS)) {
            const row = configuration
                .split('\n')
                .find(
                    (line) =>
                        line.startsWith('|') &&
                        line.split('|')[1].trim() === key,
                );
            expect(row, key).toBeDefined();
            const shown = row!.split('|')[2].replace(/,/gu, '').match(/\d+/u);
            expect(Number(shown?.[0]), key).toBe(value);
        }
        const api = text('docs/api.md');
        const program = ts.createSourceFile(
            'index.ts',
            text('src/index.ts'),
            ts.ScriptTarget.Latest,
            true,
        );
        for (const statement of program.statements) {
            if (
                !ts.isExportDeclaration(statement) ||
                !statement.exportClause ||
                !ts.isNamedExports(statement.exportClause)
            )
                continue;
            for (const { name } of statement.exportClause.elements) {
                expect(api, name.text).toContain(name.text);
            }
        }
    });

    it('typechecks and runs every public TypeScript snippet independently', () => {
        mkdirSync('.cache', { recursive: true });
        const root = mkdtempSync(resolve('.cache', 'docs-'));
        try {
            const files: string[] = [];
            for (const path of docs) {
                for (const [, snippet] of text(path).matchAll(
                    /^```ts\n([\s\S]*?)^```$/gmu,
                )) {
                    const file = join(root, `snippet-${files.length}.ts`);
                    writeFileSync(file, snippet);
                    files.push(file);
                }
            }
            expect(files.length).toBeGreaterThanOrEqual(6);
            const outDir = join(root, 'out');
            const program = ts.createProgram(files, {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.NodeNext,
                moduleResolution: ts.ModuleResolutionKind.NodeNext,
                strict: true,
                skipLibCheck: true,
                rootDir: root,
                outDir,
            });
            const diagnostics = ts.getPreEmitDiagnostics(program);
            expect(
                diagnostics.map((d) =>
                    ts.flattenDiagnosticMessageText(d.messageText, '\n'),
                ),
            ).toEqual([]);
            expect(program.emit().emitSkipped).toBe(false);
            for (const file of files) {
                const dst = join(
                    outDir,
                    file.split(/[\\/]/u).at(-1)!.replace(/\.ts$/u, '.js'),
                );
                const result = spawnSync(process.execPath, [dst], {
                    encoding: 'utf8',
                    timeout: 10000,
                });
                expect(result.error).toBeUndefined();
                expect(result.status, result.stderr).toBe(0);
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    }, 30_000);
});
