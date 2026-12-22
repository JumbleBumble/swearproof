import { describe, expect, it } from 'vitest';
import {
    Swearproof,
    SwearproofRangeError,
    SwearproofTypeError,
    SWEARPROOF_LIMITS,
    getMatchRanges,
} from '../dist/index.js';

describe('scan budgets and typed errors', () => {
    it('aborts without misleading clean or partial results', () => {
        const d = new Swearproof({
            rawBlockedPatterns: ['x'],
            budget: { maximumMatches: 1 },
        });
        for (const action of [
            () => d.analyze('xx'),
            () => d.hasMatch('xx'),
            () => d.censor('xx'),
            () => d.getRanges('xx'),
            () => d.analyzeSummary('xx'),
        ]) {
            expect(action).toThrow(SwearproofRangeError);
            expect(action).toThrow(
                expect.objectContaining({ code: 'scan-match-limit' }),
            );
        }
        expect(d.analyzeDetailed('xx')).toMatchObject({
            aborted: true,
            complete: false,
            result: null,
            limitations: ['match-budget'],
        });
        expect(d.analyzeDetailed('x')).toMatchObject({
            aborted: false,
            complete: true,
            result: { disposition: 'actionable' },
        });
    });
    it('counts generated evidence and candidate work even when allowlisted', () => {
        const d = new Swearproof({
            rawBlockedPatterns: ['x'],
            budget: { maximumEvidence: 2 },
        });
        expect(d.analyzeDetailed('x')).toMatchObject({
            aborted: true,
            limitations: ['evidence-budget'],
        });
        const e = new Swearproof({
            blockedWords: ['*cat*'],
            allowedWords: ['*cat*'],
            budget: { maximumCandidates: 1 },
        });
        expect(e.analyzeDetailed('cat cat')).toMatchObject({
            aborted: true,
            limitations: ['candidate-budget'],
        });
    });
    it('uses one shared budget for structured rules and cached calls', () => {
        const d = new Swearproof({
            rules: [
                { id: 'a', term: 'cat', mode: 'literal' },
                { id: 'b', term: 'cat', mode: 'literal' },
            ],
            budget: { maximumMatches: 1 },
        });
        expect(d.analyzeDetailed('cat')).toMatchObject({
            aborted: true,
            limitations: ['match-budget'],
        });
        const cached = new Swearproof({
            blockedWords: ['cat', 'dog'],
            budget: { maximumCandidates: 1 },
        });
        for (let i = 0; i < 2; i++)
            expect(cached.analyzeDetailed('cat dog')).toMatchObject({
                aborted: true,
                limitations: ['candidate-budget'],
            });
    });
    it('validates maximums and supplies native error subclasses with codes', () => {
        expect(
            () =>
                new Swearproof({
                    budget: {
                        maximumMatches: SWEARPROOF_LIMITS.scanMatches + 1,
                    },
                }),
        ).toThrow(
            expect.objectContaining({
                code: 'invalid-configuration',
                path: 'budget.maximumMatches',
            }),
        );
        expect(() =>
            new Swearproof().analyze(
                'a'.repeat(SWEARPROOF_LIMITS.inputCodeUnits + 1),
            ),
        ).toThrow(expect.objectContaining({ code: 'input-limit' }));
        expect(() =>
            new Swearproof().analyze(null as unknown as string),
        ).toThrow(SwearproofTypeError);
        expect(() =>
            getMatchRanges('x', null, {
                includeEncoded: 'bad' as unknown as boolean,
            }),
        ).toThrow(expect.objectContaining({ code: 'invalid-range-options' }));
        expect(() =>
            new Swearproof().analyzeFragments([
                { id: 'private', text: 'a' },
                { id: 'private', text: 'b' },
            ]),
        ).toThrow(
            expect.objectContaining({
                code: 'duplicate-fragment-id',
                message: 'fragment ids must be unique',
            }),
        );
    });
    it('reports fragment attempts, limitations, skipped paths and joint budgets', () => {
        const d = new Swearproof({ blockedWords: ['target'] });
        const fragments = [
            { id: 'a', text: 'tar' },
            { id: 'b', text: 'get' },
        ];
        expect(d.analyzeFragmentsDetailed(fragments)).toMatchObject({
            aborted: false,
            complete: true,
            attemptedJoins: [{ separator: '', limitations: [] }],
            result: d.analyzeFragments(fragments),
            excludedPaths: [
                'legacy-raw',
                'observed-visual',
                'bidi-visual',
                'glyphcrypt',
            ],
        });
        expect(
            d.analyzeFragmentsDetailed([
                { id: 'a', text: 'ɐ'.repeat(150) },
                { id: 'b', text: 'ɐ'.repeat(150) },
            ]),
        ).toMatchObject({
            complete: false,
            limitations: ['orientation-token-limit'],
            attemptedJoins: [
                { separator: '', limitations: ['orientation-token-limit'] },
                { separator: ' ', limitations: [] },
            ],
        });
        const e = new Swearproof({
            blockedWords: ['target'],
            budget: { maximumMatches: 1 },
        });
        // Two actual occurrences exceed the limit independently of how many
        // detectors contribute evidence for each occurrence.
        expect(
            e.analyzeFragmentsDetailed([
                { id: 'a', text: 'tar' },
                { id: 'b', text: 'get target' },
            ]),
        ).toMatchObject({
            aborted: true,
            result: null,
            attemptedJoins: [{ separator: '', limitations: ['match-budget'] }],
        });
    });
    it('preserves structured fragment orientation diagnostics', () => {
        const d = new Swearproof({
            rules: [{ id: 'a', mode: 'keyword', term: 'target' }],
        });
        expect(
            d.analyzeFragmentsDetailed([
                { id: 'a', text: 'ɐ'.repeat(150) },
                { id: 'b', text: 'ɐ'.repeat(150) },
            ]).limitations,
        ).toContain('orientation-token-limit');
    });
    it('does not combine adjacent exceptions into a covering range', () => {
        const d = new Swearproof({
            blockedWords: ['*catdog*'],
            allowedWords: ['*cat*', '*dog*'],
        });
        expect(d.hasMatch('catdog')).toBe(true);
        expect(
            new Swearproof({
                blockedWords: ['*cat*'],
                allowedWords: ['*scatter*', '*cat*'],
            }).hasMatch('scatter cat'),
        ).toBe(false);
    });
    it('handles large keyword lists without changing native metadata or priority', () => {
        const d = new Swearproof({
            blockedWords: [
                ...Array.from({ length: 32 }, (_, i) => 'word' + i),
                'target',
            ],
        });
        expect(d.analyze('target')?.matches[0].methodIds).toContain(
            'unicode-keyword',
        );
        expect(d.analyze('target')?.words).toEqual(['target']);
    });
});
