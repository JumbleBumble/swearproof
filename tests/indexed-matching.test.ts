import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Swearproof } from '../dist/index.js';
import { digests } from './equivalence/cases.js';

const recorded = JSON.parse(
    readFileSync(
        new URL('./fixtures/equivalence-0.2.0.json', import.meta.url),
        'utf8',
    ),
) as Record<string, string>;

describe('indexed matching', () => {
    it('returns byte-identical results to 0.2.0 across configurations', () => {
        expect(digests(Swearproof)).toEqual(recorded);
    }, 120_000);

    it('does not share span objects between rules that reuse scan work', () => {
        const detector = new Swearproof({
            rules: [
                { id: 'first', term: 'target', mode: 'keyword' },
                { id: 'second', term: 'target', mode: 'keyword' },
            ],
        });
        for (const text of ['target', 'ʇǝƃɹɐʇ']) {
            const [first, second] = detector.analyze(text)!.matches;
            expect(first!.sourceSpans).toEqual(second!.sourceSpans);
            expect(first!.sourceSpans[0]).not.toBe(second!.sourceSpans[0]);
        }
    });
});
