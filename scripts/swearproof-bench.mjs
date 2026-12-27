// Usage: npm run bench -- [--runs=5] [--json] [--dist=path/to/dist]
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const option = (name, fallback) =>
    process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ??
    fallback;
const runs = Number(option('runs', '5'));
const { Swearproof } = await import(
    pathToFileURL(resolve(option('dist', 'dist'), 'index.js'))
);

let state = 7;
const random = (limit) => (state = (state * 48271) % 2147483647) % limit;
const letters = 'abcdefghijklmnopqrstuvwxyz';
const word = (minimum, spread, alphabet = letters) =>
    Array.from(
        { length: minimum + random(spread) },
        () => alphabet[random(alphabet.length)],
    ).join('');
const words = Array.from({ length: 1000 }, () => word(5, 5));
const han = Array.from({ length: 1000 }, (_, index) =>
    String.fromCodePoint(0x4e00 + index, 0x4e00 + random(2000)),
);

function message(length, next) {
    let text = '';
    while (text.length < length) text += `${next()} `;
    return text.slice(0, length);
}
const texts = {
    clean: (length) => message(length, () => word(2, 7)),
    matches: (length) => message(length, () => words[random(10)]),
    lookalike: (length) =>
        message(length, () => word(2, 7).replaceAll('a', 'а')),
    separators: (length) => message(length, () => [...word(2, 7)].join('.')),
};

const cases = [];
for (const count of [10, 100, 500, 1000])
    for (const length of [200, 2000, 16000])
        for (const [kind, make] of Object.entries(texts))
            cases.push({
                name: `${count} words, ${length} ${kind}`,
                options: { blockedWords: words.slice(0, count) },
                text: make(length),
            });

const clean = texts.clean(16000);
const rules = words
    .slice(0, 64)
    .map((term, index) => ({ id: `rule-${index}`, term, mode: 'keyword' }));
const extra = (name, options, text = clean) =>
    cases.push({ name, options, text });
extra('1000 words, cache off', {
    blockedWords: words,
    cache: { enabled: false },
});
extra('1000 blocked, 1000 allowed', {
    blockedWords: words,
    allowedWords: words.map((item) => `${item}zz`),
});
extra('1000 wildcards', {
    blockedWords: words.map((item) => `*${item}*`),
});
extra(
    '1000 CJK words',
    { blockedWords: han },
    message(16000, () => han[5]),
);
extra('64 rules', { rules });
extra('64 rules, lookalike', { rules }, texts.lookalike(16000));

const fragments = [
    { id: 'a', text: clean.slice(0, 4000) },
    { id: 'b', text: clean.slice(4000, 8000) },
];
cases.push({
    name: '1000 words, fragments',
    options: { blockedWords: words },
    scan: (detector) => detector.analyzeFragments(fragments),
});

const results = cases.map(({ name, options, text, scan }) => {
    const detector = new Swearproof(options);
    const run = scan ?? ((target) => target.analyze(text));
    let error;
    const time = () => {
        const start = performance.now();
        try {
            run(detector);
        } catch (failure) {
            error = failure.code ?? failure.name;
        }
        return performance.now() - start;
    };
    const measure = (cold) =>
        Array.from({ length: runs }, () => {
            if (cold) detector.clearCache();
            return time();
        }).sort((left, right) => left - right);
    time(); // warm the JIT
    const first = measure(true);
    const repeat = measure(false);
    const median = (values) => Number(values[runs >> 1].toFixed(1));
    return {
        name,
        first: median(first),
        worst: Number(first.at(-1).toFixed(1)),
        repeat: median(repeat),
        ...(error ? { error } : {}),
    };
});

if (process.argv.includes('--json'))
    console.log(JSON.stringify(results, null, 2));
else {
    console.log('All times are in milliseconds (ms).');
    console.table(results);
}
