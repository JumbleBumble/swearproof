import assert from 'node:assert/strict';
import { Swearproof } from 'swearproof';

// Neutral fullwidth-style test frame containing the configured term "ok".
// Reference fixture and generator attribution: tests/fixtures/glyphcrypt-neutral.json.
const text = 'aaaaaaａaaａａaａａａａaａａaａaａａ';
const detector = new Swearproof({
    blockedWords: ['ok'],
    steganography: { enabled: true, action: 'log' },
});
const result = detector.analyze(text);
const encoded = result?.matches.find((match) =>
    match.methodIds.includes('glyphcrypt'),
);
assert.equal(encoded?.decodedContent, 'ok');
assert.equal(encoded?.disposition, 'informational');
assert.equal(detector.hasMatch(text), false);
console.log({
    disposition: encoded.disposition,
    sourceSpans: encoded.sourceSpans,
});
