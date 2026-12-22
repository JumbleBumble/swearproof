import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
    mkdtemp,
    mkdir,
    readFile,
    readdir,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.argv[2] === '--keep';
if (process.argv.length !== (keep ? 3 : 2))
    throw new Error('Usage: npm run smoke [-- --keep]');
const tempRoot = await mkdtemp(join(tmpdir(), 'swearproof-smoke-'));

function run(command, args, cwd = root) {
    execFileSync(command, args, { cwd, stdio: 'inherit', env: process.env });
}

try {
    const npmCli = process.env.npm_execpath;
    if (!npmCli) {
        throw new Error('npm_execpath is required');
    }
    const node = process.execPath;
    run(node, [npmCli, 'run', 'build']);
    const packResult = JSON.parse(
        execFileSync(
            node,
            [
                npmCli,
                'pack',
                '--json',
                '--silent',
                '--pack-destination',
                tempRoot,
            ],
            { cwd: root, encoding: 'utf8' },
        ),
    );
    const pack = Array.isArray(packResult)
        ? packResult[0]
        : (packResult.swearproof ?? packResult);
    const filename = pack?.filename;
    if (!filename || !Array.isArray(pack.files))
        throw new Error('npm pack did not report a tarball and file list');
    const required = [
        'package.json',
        'README.md',
        'LICENSE',
        'THIRD_PARTY_NOTICES.md',
        'docs/mapping-sources.md',
        'docs/api.md',
        'docs/configuration.md',
        'docs/compatibility.md',
        'dist/index.js',
        'dist/index.d.ts',
    ];
    async function sourceFiles(directory) {
        const entries = await readdir(resolve(root, directory), {
            withFileTypes: true,
        });
        const paths = [];
        for (const entry of entries) {
            const path = directory + '/' + entry.name;
            if (entry.isDirectory()) paths.push(...(await sourceFiles(path)));
            else if (entry.isFile() && path.endsWith('.ts')) paths.push(path);
            else throw new Error('Unexpected source/example file: ' + path);
        }
        return paths;
    }
    required.push(
        ...(await sourceFiles('src')),
        ...(await sourceFiles('examples')),
    );
    const files = pack.files.map((file) => file.path);
    const rootFiles = new Set(
        required.filter((file) => !file.startsWith('dist/')),
    );
    if (
        required.some((file) => !files.includes(file)) ||
        files.some(
            (file) =>
                !rootFiles.has(file) &&
                !/^dist\/[a-zA-Z0-9_./-]+\.(?:js|js\.map|d\.ts|d\.ts\.map)$/u.test(
                    file,
                ),
        )
    ) {
        throw new Error(
            'unexpected package contents or missing required files',
        );
    }
    const tarball = join(tempRoot, filename);
    const tarballStat = await stat(tarball);
    const consumer = join(tempRoot, 'consumer');
    await mkdir(consumer, { recursive: true });
    await writeFile(
        join(consumer, 'package.json'),
        JSON.stringify({ type: 'module', private: true }),
    );
    run(
        node,
        [
            npmCli,
            'install',
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
            tarball,
        ],
        consumer,
    );

    for (const notice of rootFiles) {
        if (notice === 'package.json') continue;
        const bundled = await readFile(resolve(root, notice), 'utf8');
        const installed = await readFile(
            join(consumer, 'node_modules', 'swearproof', notice),
            'utf8',
        );
        if (!bundled.trim() || installed !== bundled)
            throw new Error('Required file missing or altered: ' + notice);
    }
    // Map targets must actually be present in the installed tarball.
    const installedRoot = join(consumer, 'node_modules', 'swearproof');
    for (const file of files.filter(
        (file) => file.startsWith('dist/') && file.endsWith('.map'),
    )) {
        const map = JSON.parse(
            await readFile(join(installedRoot, file), 'utf8'),
        );
        for (const source of map.sources) {
            const target = resolve(
                installedRoot,
                dirname(file),
                map.sourceRoot ?? '',
                source,
            );
            const relativeTarget = relative(installedRoot, target);
            if (
                relativeTarget === '..' ||
                relativeTarget.startsWith('..' + sep) ||
                isAbsolute(relativeTarget)
            ) {
                throw new Error('Out-of-package map source: ' + source);
            }
            if (!(await stat(target)).isFile())
                throw new Error('Missing map source: ' + source);
        }
    }
    const installedPackage = JSON.parse(
        await readFile(
            join(consumer, 'node_modules', 'swearproof', 'package.json'),
            'utf8',
        ),
    );
    const expectedPackage = JSON.parse(
        await readFile(resolve(root, 'package.json'), 'utf8'),
    );
    if (
        installedPackage.private !== expectedPackage.private ||
        installedPackage.name !== expectedPackage.name ||
        installedPackage.version !== expectedPackage.version
    )
        throw new Error('packed package metadata differs from source');
    await writeFile(
        join(consumer, 'consumer.mjs'),
        `import { Swearproof, getMatchRanges, censorResult, SWEARPROOF_LIMITS } from 'swearproof';
const detector = new Swearproof({ blockedWords: ['example'] });
const result = detector.analyze('an example');
if (Swearproof.validateOptions({ blockedWords: ['example'] }).length || SWEARPROOF_LIMITS.inputCodeUnits !== 16384) throw new Error('validation smoke failed');
if (detector.censor('an example') !== 'an *******' || censorResult('an example',result,{replacement:'X'}) !== 'an X' || getMatchRanges('an example',result)[0]?.start !== 3) throw new Error('range smoke failed');
if (result?.disposition !== 'actionable') throw new Error('JavaScript smoke failed');
const policy = new Swearproof({rules:[{id:'reserved',term:'admin',mode:'literal',boundary:'whole-input'},{id:'review',term:'example',mode:'keyword',action:'review'}]});
if (policy.analyze('ADMIN')?.matches[0]?.ruleId !== 'reserved' || policy.hasMatch('admin2') || policy.hasMatch('example')) throw new Error('structured rule smoke failed');
const budget = new Swearproof({rawBlockedPatterns:['x'],budget:{maximumMatches:1},privacy:{retainInput:false}});
if (!budget.analyzeDetailed('xx').aborted || budget.analyzeSummary('x')?.matches.length!==1 || 'word' in budget.analyzeSummary('x').matches[0]) throw new Error('budget/privacy smoke failed');
const fragment = detector.analyzeFragmentsDetailed([{id:'a',text:'exam'},{id:'b',text:'ple'}]);
if (!fragment.complete || fragment.result?.disposition!=='actionable') throw new Error('fragment smoke failed');
`,
    );
    run(
        process.platform === 'win32' ? 'node.exe' : 'node',
        ['consumer.mjs'],
        consumer,
    );

    await writeFile(
        join(consumer, 'consumer.ts'),
        `import { Swearproof, type SwearproofResult, type MatchRange, type ConfigurationIssue, type SwearproofRule, type DetailedFragmentScanResult, type ScanBudgetOptions, getMatchRanges } from 'swearproof';
const result: SwearproofResult | null = new Swearproof({ blockedWords: ['example'] }).analyze('an example');
const ranges: MatchRange[] = getMatchRanges('an example', result);
const rule: SwearproofRule = {id:'reserved',term:'admin',mode:'literal',boundary:'whole-input'};
const budget: ScanBudgetOptions = {maximumMatches:10};
const issues: readonly ConfigurationIssue[] = Swearproof.validateOptions({rules:[rule],budget});
const fragments: DetailedFragmentScanResult = new Swearproof({rules:[rule]}).analyzeFragmentsDetailed([{id:'a',text:'ad'},{id:'b',text:'min'}]);
if (fragments.aborted) throw new Error('unexpected fragment abort');
if (result?.disposition !== 'actionable' || !ranges.length || issues.length) throw new Error('TypeScript smoke failed');
`,
    );
    await writeFile(
        join(consumer, 'tsconfig.json'),
        JSON.stringify({
            compilerOptions: {
                target: 'ES2022',
                module: 'NodeNext',
                moduleResolution: 'NodeNext',
                strict: true,
                noEmit: true,
            },
            include: ['consumer.ts'],
        }),
    );
    run(
        node,
        [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'],
        consumer,
    );
    // Keep the bytes we actually installed and tested. A second pack can differ.
    let artifact;
    if (keep) {
        const dir = join(root, '.release');
        await mkdir(dir, { recursive: true });
        const bytes = await readFile(tarball);
        const digest = createHash('sha512').update(bytes);
        const integrity = 'sha512-' + digest.digest('base64');
        if (integrity !== pack.integrity)
            throw new Error('Tarball integrity differs from npm pack');
        const saved = join(dir, filename);
        await writeFile(saved, bytes, { flag: 'wx' });
        artifact = { tarball: relative(root, saved), integrity, files };
    }
    console.log(
        JSON.stringify({
            packageName: installedPackage.name,
            packageVersion: installedPackage.version,
            sizeBytes: tarballStat.size,
            fileCount: files.length,
            ...artifact,
            javascriptConsumer: 'passed',
            typescriptConsumer: 'passed',
        }),
    );
} finally {
    await rm(tempRoot, { recursive: true, force: true });
}
