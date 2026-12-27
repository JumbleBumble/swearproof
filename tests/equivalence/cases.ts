import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Swearproof, SwearproofOptions } from '../../src/index.js';

type Detector = typeof Swearproof;

const words = [
    'shit',
    'idiot',
    'scam',
    'stupid',
    'ass',
    'milk',
    'list',
    'example',
    'free coins',
    '*cat*',
    'dog*',
    '*bird',
    'aaa',
    'l33t',
    '$',
    'ζήτα',
    '漢字',
];

export const configurations: Record<string, SwearproofOptions> = {
    defaults: {
        blockedWords: words,
        allowedWords: ['scatter', 'idiotic', 'class*'],
    },
    noConfusables: { blockedWords: words, detection: { confusables: false } },
    noLeetspeak: { blockedWords: words, detection: { leetspeak: false } },
    neitherAlias: {
        blockedWords: words,
        detection: { confusables: false, leetspeak: false },
    },
    noSeparators: { blockedWords: words, detection: { separators: false } },
    noRepetitions: { blockedWords: words, detection: { repetitions: false } },
    noOrientation: { blockedWords: words, detection: { orientation: false } },
    noBidi: { blockedWords: words, detection: { bidirectional: false } },
    raw: {
        rawBlockedPatterns: ['sh.t', 'cat'],
        blockedWords: ['cat'],
        numericMatches: 'enforce',
    },
    rules: {
        blockedWords: ['scam'],
        allowedWords: ['shitake'],
        steganography: { enabled: true, action: 'enforce' },
        rules: [
            { id: 'word', term: 'shit', mode: 'keyword' },
            {
                id: 'contains',
                term: 'cat',
                mode: 'keyword',
                boundary: 'contains',
                allowedWords: ['scatter'],
            },
            {
                id: 'prefix',
                term: 'dog',
                mode: 'keyword',
                boundary: 'prefix',
                category: 'pets',
            },
            {
                id: 'suffix',
                term: 'bird',
                mode: 'keyword',
                boundary: 'suffix',
                action: 'review',
            },
            {
                id: 'whole',
                term: 'idiot',
                mode: 'keyword',
                boundary: 'whole-input',
            },
            { id: 'twin', term: 'shit', mode: 'keyword', strict: true },
            { id: 'literal', term: 'free coins', mode: 'literal' },
        ],
    },
    rulesOnlyNoAlias: {
        detection: { confusables: false },
        rules: [
            { id: 'a', term: 'stupid', mode: 'keyword' },
            { id: 'b', term: 'example', mode: 'keyword' },
        ],
    },
    tightBudget: {
        blockedWords: words,
        budget: { maximumCandidates: 6, maximumMatches: 4 },
    },
    smallEvidence: { blockedWords: words, budget: { maximumEvidence: 20 } },
    uncached: { blockedWords: words, cache: { enabled: false } },
};

const pieces = [
    ...words.map((word) => word.replace(/\*/gu, '')),
    ...'abcdefghijklmnopqrstuvwxyz013457@$!|+'.split(''),
    ' ',
    ' ',
    ' ',
    '.',
    '-',
    '_',
    '\n',
    'а',
    'е',
    'ѕ',
    'с',
    'і',
    'ｅ',
    '𝖎',
    '𝕥',
    'ⓓ',
    '🅿',
    '🇸',
    '🇨',
    '😀',
    '\u200b',
    '\u0301',
    '\u00ad',
    '\u202e',
    '\u202c',
    '\u2066',
    '\u2069',
    'ʇ',
    'ı',
    'ɥ',
    'ǝ',
    'ɐ',
    'ʍ',
    'ɹ',
    'η',
    'Δ',
    '几',
    '丨',
    '∀',
    '⊖',
    'ƨ',
    'ʒ',
    'б',
    '\ud800',
    'ʇıɥs',
    'ʇoıpı',
    'ǝldɯɐxǝ',
    'scatter',
    'shitake',
    'classic',
    'ѕсаm',
];

const stego = JSON.parse(
    readFileSync(
        new URL('../fixtures/glyphcrypt-neutral.json', import.meta.url),
        'utf8',
    ),
) as unknown;

function strings(value: unknown): string[] {
    if (typeof value === 'string') return [value];
    if (value && typeof value === 'object')
        return Object.values(value).flatMap(strings);
    return [];
}

export function randomTexts(seed: number, count: number): string[] {
    let state = seed;
    const next = (limit: number) =>
        (state = (state * 48271) % 2147483647) % limit;
    return Array.from({ length: count }, () => {
        let text = '';
        for (let length = 1 + next(14); length > 0; length--) {
            const piece = pieces[next(pieces.length)]!;
            text += next(6) === 0 ? piece.repeat(1 + next(4)) : piece;
            if (next(5) === 0) text += ' ';
        }
        return text;
    });
}

function attempt(run: () => unknown): unknown {
    try {
        return run();
    } catch (error) {
        return {
            error: (error as Error).name,
            message: (error as Error).message,
        };
    }
}

export function outputs(
    detector: Swearproof,
    text: string,
    next: string,
): string {
    const fragments = [
        { id: 'a', text },
        { id: 'b', text: next },
    ];
    return JSON.stringify([
        attempt(() => detector.analyzeDetailed(text)),
        attempt(() => detector.analyze(text)),
        attempt(() => detector.censor(text)),
        attempt(() =>
            detector.analyzeFragmentsDetailed(fragments, {
                includeInformational: true,
            }),
        ),
        attempt(() => detector.analyzeFragments(fragments)),
    ]);
}

export function texts(): string[] {
    return [
        ...randomTexts(7, 300),
        ...strings(stego),
        'ʇıɥs '.repeat(20),
        'ʇıɥsʇıɥs'.repeat(40),
        `${'x'.repeat(4000)} shit ${'\u202e'}tac`,
    ].filter((text) => text.length <= 4096);
}

export function digests(Class: Detector): Record<string, string> {
    const inputs = texts();
    return Object.fromEntries(
        Object.entries(configurations).map(([name, options]) => {
            const detector = new Class(options);
            const hash = createHash('sha256');
            inputs.forEach((text, index) =>
                hash.update(
                    outputs(
                        detector,
                        text,
                        inputs[(index + 1) % inputs.length]!,
                    ),
                ),
            );
            return [name, hash.digest('hex')];
        }),
    );
}
