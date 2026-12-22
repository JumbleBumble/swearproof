import { setTimeout, clearTimeout } from 'node:timers';
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run via npm run test:watch');
let running;
let pending = false;
let timer;
let stopping = false;
const watchers = [];

function run() {
    if (stopping) return;
    if (running) {
        pending = true;
        return;
    }
    pending = false;
    console.log('Running build and tests...');
    const child = spawn(process.execPath, [npm, 'test'], {
        cwd: root,
        stdio: 'inherit',
    });
    running = child;
    child.on('error', (error) => {
        console.error(error);
        stop();
        process.exitCode = 1;
    });
    child.on('close', (code) => {
        running = undefined;
        if (stopping) return;
        console.log(
            `Test run finished (${code ?? 'interrupted'}). Watching for changes...`,
        );
        if (pending) schedule();
    });
}
function schedule() {
    if (stopping) return;
    pending = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = undefined;
        run();
    }, 150);
}
function stop() {
    stopping = true;
    if (timer) clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    if (running) running.kill();
}
for (const dir of ['src', 'tests', 'scripts', 'examples'])
    watchers.push(watch(resolve(root, dir), { recursive: true }, schedule));
for (const file of ['tsconfig.json', 'vitest.config.ts', 'package.json'])
    watchers.push(watch(resolve(root, file), schedule));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
run();
