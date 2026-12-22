import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function runIsolated(
    script: string,
): Promise<{ code: number | null; output: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['-e', script], {
            cwd: process.cwd(),
            windowsHide: true,
            // Keep Node warnings and errors visible outside the result stream.
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        let output = '';
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error('isolated adversarial worker exceeded deadline'));
        }, 5_000);
        child.stdout.on('data', (chunk) => {
            output += chunk.toString();
        });
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ code, output });
        });
    });
}

describe('isolated adversarial workers', () => {
    it('aborts a dense duplicate raw dictionary instead of constructing unbounded results', async () => {
        const script = `
            (async () => {
                const { Swearproof } = await import('./dist/index.js');
                const detector = new Swearproof({ rawBlockedPatterns: Array(1024).fill('x') });
                const result = detector.analyzeDetailed('x'.repeat(12000));
                if (!result.aborted || result.result !== null || !result.limitations.includes('match-budget')) {
                    throw new Error('expected explicit budget abort');
                }
                process.stdout.write('bounded');
            })();
        `;
        const result = await runIsolated(script);
        expect(result.code).toBe(0);
        expect(result.output).toBe('bounded');
    });

    it('terminates repeated-character workload within a parent deadline', async () => {
        const script = `
            (async () => {
                const { Swearproof } = await import('./dist/index.js');
                const detector = new Swearproof({ blockedWords: ['a'.repeat(48)] });
                const result = detector.analyze('a'.repeat(47) + '-'.repeat(960) + 'b');
                if (result !== null) throw new Error('unexpected match');
                process.stdout.write('bounded');
            })();
        `;
        const result = await runIsolated(script);
        expect(result.code).toBe(0);
        expect(result.output).toBe('bounded');
    });

    it('bounds unsuccessful wildcard scans with overlapping aliases', async () => {
        const script = `
            (async () => {
                const { Swearproof } = await import('./dist/index.js');
                const detector = new Swearproof({ blockedWords: ['*' + 'il'.repeat(40) + 'x*'] });
                if (detector.analyze('il'.repeat(1200) + 'y') !== null) {
                    throw new Error('unexpected match');
                }
                process.stdout.write('bounded');
            })();
        `;
        const result = await runIsolated(script);
        expect(result.code).toBe(0);
        expect(result.output).toBe('bounded');
    });

    it('bounds long separated and repeated alias workload', async () => {
        const script = `
            (async () => {
                const { Swearproof } = await import('./dist/index.js');
                const detector = new Swearproof({ blockedWords: ['*target*'], allowedWords: ['safe'] });
                const text = ('t-'.repeat(2_000)) + 'target';
                const result = detector.analyze(text);
                const exact = result?.matches.some((match) =>
                    match.disposition === 'actionable' &&
                    match.sourceSpans.length === 1 &&
                    match.sourceSpans[0].start === 4000 &&
                    match.sourceSpans[0].end === text.length
                );
                if (!exact) throw new Error('missing final target');
                process.stdout.write(JSON.stringify(result.matches.length));
            })();
        `;
        const result = await runIsolated(script);
        expect(result.code).toBe(0);
        expect(Number(result.output)).toBeGreaterThan(0);
    });
});
