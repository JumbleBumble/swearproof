import { createHash } from 'node:crypto';

import { Swearproof } from '../dist/index.js';
import { createOrientationRepresentations } from '../dist/transformations/orientation.js';

// Keep the ordinary dictionary independent of the generated representations.
// Use exact, prefix, suffix and substring rules. Never load a bot dictionary.
const blockedWords = [
    'target',
    'beta',
    'date',
    'joke',
    'garden',
    'window',
    'coffee',
    'orbit*',
    '*marker',
    '*violet*',
];
const detector = new Swearproof({ blockedWords, cache: { enabled: false } });
const authored = {
    tr: [
        'Bugün kırmızı bir kalem aldım.',
        'Bu bir kırgınlık meselesi.',
        'Biraz sıkıntılı bir gündü.',
        'Eve gelince ısındık ve çay içtik.',
        'Kırmızı ışıkta durduk.',
        'Maviyi ve kırmızıyı ayırdım.',
        'Kitaplığımızı düzenledik.',
        'Masanın üstünde sarı çiçekler var.',
    ],
    az: [
        'Bu qırmızı alma çox dadlıdır.',
        'Bir az sıxıntılı vaxt idi.',
        'Bakı şəhərində hava yaxşıdır.',
        'Bu gün çay içdik.',
    ],
    he: [
        'היום יש שמש',
        'יש לי עניין בספר הזה',
        'מה הכיוון הנכון',
        'החלון פתוח',
    ],
    el: [
        'Καλημέρα σε όλους',
        'Το βιβλίο είναι εδώ',
        'ΑΛΛΑ ΝΕΑ',
        'Πάμε για καφέ',
    ],
    ru: [
        'Привет всем',
        'Сегодня хорошая погода',
        'Всё хорошо',
        'Мы идём домой',
    ],
    mixed: [
        '😀 kırmızı 今日は晴れ',
        'café שלום κόσμε',
        'Добрый день مرحبا こんにちは',
        'Bakı • qırmızı • İstanbul',
        '週末の予定 10:30 서울',
        'हैलो বাংলা தமிழ்',
        'Ελληνικά Türkçe Русский',
        '🌙 مساء الخير שלום',
        'mañana 日曜日 ☕',
        'Azərbaycan kırgınlık και sıkıntılı',
        'هل هذا صحيح؟ १२३',
        'καλημέρα — 你好',
    ],
};

// Runtime ICU supplies the names. Deduplicate within a locale and omit missing
// codes. The digest distinguishes samples when ICU or locale support changes.
const locales =
    'tr az he el ru uk ar fa hi bn ta th ja ko zh vi de fr es en pt pl sw yo'.split(
        ' ',
    );

function displayNames(locale) {
    const names = new Set();
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    for (const type of ['language', 'region']) {
        const display = new Intl.DisplayNames(locale, {
            type,
            fallback: 'none',
        });
        for (const a of letters) {
            for (const b of letters) {
                const code =
                    type === 'language' ? a + b : (a + b).toUpperCase();
                const name = display.of(code);
                if (name) names.add(name);
            }
        }
    }
    return [...names];
}

function summarize(result) {
    const matches =
        result?.matches.filter((m) => m.methodIds.includes('orientation')) ??
        [];
    return {
        orientation: matches.some((m) => m.disposition === 'actionable')
            ? 'actionable'
            : matches.length
              ? 'informational'
              : 'none',
        overall: result?.disposition ?? 'none',
    };
}

// Deliberately configure one transformed word per token. Keep these probes
// separate from fixed-dictionary counts, including allowlist behavior.
function probe(token, word) {
    const forced = new Swearproof({ blockedWords: [word] });
    const allowed = new Swearproof({
        blockedWords: [word],
        allowedWords: [word],
    });
    return {
        token,
        word,
        ...summarize(forced.analyze(token)),
        allowlisted: summarize(allowed.analyze(token)),
    };
}

const digest = createHash('sha256');
const hits = [];
const probes = [];
function assess(group, samples) {
    const counts = {
        samples: samples.length,
        withCandidates: 0,
        candidates: 0,
        orientationActionable: 0,
        orientationInformational: 0,
        overallActionable: 0,
        overallInformational: 0,
    };
    for (const sample of samples) {
        digest.update(JSON.stringify([group, sample]) + '\n');
        const candidates = createOrientationRepresentations(sample);
        counts.candidates += candidates.length;
        if (candidates.length) counts.withCandidates++;
        const result = detector.analyze(sample);
        const { orientation, overall } = summarize(result);
        if (orientation === 'actionable') counts.orientationActionable++;
        if (orientation === 'informational') counts.orientationInformational++;
        if (overall === 'actionable') counts.overallActionable++;
        if (overall === 'informational') counts.overallInformational++;
        if (result)
            hits.push({
                group,
                sample,
                orientation,
                overall,
                words: result.words,
            });

        for (const { transformed, sourceSpan } of candidates) {
            const token = sample.slice(sourceSpan.start, sourceSpan.end);
            probes.push({ group, ...probe(token, transformed.value) });
        }
    }
    return counts;
}

const supported = Intl.DisplayNames.supportedLocalesOf(locales, {
    localeMatcher: 'lookup',
});
const groups = {};
for (const [locale, samples] of Object.entries(authored)) {
    groups['authored-' + locale] = assess('authored-' + locale, samples);
}
for (const locale of supported) {
    groups['icu-' + locale] = assess('icu-' + locale, displayNames(locale));
}
const totals = {};
for (const counts of Object.values(groups)) {
    for (const [key, value] of Object.entries(counts))
        totals[key] = (totals[key] ?? 0) + value;
}
console.log(
    JSON.stringify(
        {
            node: process.version,
            icu: process.versions.icu,
            digest: digest.digest('hex'),
            unsupported: locales.filter(
                (locale) => !supported.includes(locale),
            ),
            blockedWords,
            groups,
            totals,
            hits,
            probes,
            // Constructed phonetic strings and repeated glyphs are stress
            // cases. They do not represent ordinary messages.
            challenges: [
                probe('ɹʌnɐ', 'auvr'),
                probe('ɹʌʃɐ', 'aʃvr'),
                probe('ɹʌbɐ', 'aqvr'),
                probe('ɹǝʃɐ', 'aʃer'),
                probe('ɔɹɔɹ', 'rcrc'),
                probe('ɹɹɹɹ', 'rrrr'),
                probe('ןןןן', 'llll'),
                probe('ԀԀԀԀ', 'dddd'),
            ],
            positiveControls: ['ʇǝƃɹɐʇ', 'ʇǝɓɹɐʇ', 'ɐʇǝᗺ', 'ǝʇɐԀ', 'ǝʞoɾ'].map(
                (token) => ({
                    token,
                    ...summarize(detector.analyze(token)),
                }),
            ),
        },
        null,
        2,
    ),
);
