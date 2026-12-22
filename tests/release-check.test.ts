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

function check(
    options: {
        failAudit?: boolean;
        stale?: boolean;
        mismatch?: boolean;
        rehearsal?: boolean;
    } = {},
) {
    const root = mkdtempSync(join(tmpdir(), 'swearproof-release-'));
    try {
        mkdirSync(join(root, 'scripts'));
        const script = 'scripts/swearproof-release-check.mjs';
        copyFileSync(script, join(root, script));

        const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
        if (options.rehearsal) pkg.private = true;
        else delete pkg.private;
        if (options.mismatch) pkg.version = '999.999.999';

        const before = JSON.stringify(pkg);
        writeFileSync(join(root, 'package.json'), before);
        copyFileSync('package-lock.json', join(root, 'package-lock.json'));

        if (options.stale) {
            mkdirSync(join(root, '.release'));
            writeFileSync(
                join(root, '.release', 'swearproof-' + pkg.version + '.tgz'),
                'previous',
            );
        }

        const stub = join(root, 'npm.mjs');
        writeFileSync(
            stub,
            `import { appendFileSync } from 'node:fs';
appendFileSync('commands', process.argv.slice(2).join(' ') + '\\n');
if (process.argv[2] === 'audit' && process.env.FAIL_AUDIT === 'yes') process.exit(1);
`,
        );
        writeFileSync(join(root, 'commands'), '');

        const result = spawnSync(process.execPath, [script], {
            cwd: root,
            encoding: 'utf8',
            timeout: 10000,
            env: {
                ...process.env,
                SWEARPROOF_NPM_EXEC_PATH: stub,
                FAIL_AUDIT: options.failAudit ? 'yes' : 'no',
            },
        });

        expect(result.error).toBeUndefined();
        expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(before);

        const commands = readFileSync(join(root, 'commands'), 'utf8')
            .split('\n')
            .filter(Boolean);

        return {
            commands,
            status: result.status,
            stdout: result.stdout,
            stderr: result.stderr,
            error: result.error?.message,
        };
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

describe('local release checks', () => {
    const steps = [
        'ci --include=dev --no-audit',
        'audit --include=dev --audit-level=low',
        'run check:source',
        'run verify:uts39',
        'run smoke -- --keep',
    ];

    it('checks the release without publishing or editing the manifest', () => {
        expect(check()).toMatchObject({ status: 0, commands: steps });
    });

    it('identifies a private rehearsal', () => {
        const result = check({ rehearsal: true });
        expect(result).toMatchObject({ status: 0, commands: steps });
        expect(result.stdout).toContain('Private rehearsal');
    });

    it('stops after an audit failure', () => {
        expect(check({ failAudit: true })).toMatchObject({
            status: 1,
            commands: steps.slice(0, 2),
        });
    });

    it('refuses a stale archive or mismatched version before installing', () => {
        for (const options of [{ stale: true }, { mismatch: true }]) {
            expect(check(options)).toMatchObject({ status: 1, commands: [] });
        }
    });
});
