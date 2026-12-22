/**
 * The 40 project-maintained relationships and their support classifications.
 * See docs/mapping-sources.md. Support describes geometric evidence,
 * not the likelihood of obfuscation.
 */
export type RotationSupport =
    | 'independently-selected'
    | 'capital-shape-normalization'
    | 'reviewer-geometric'
    | 'reviewer-moderate'
    | 'legacy-weak';

const NON_ASCII_TURNS: readonly (readonly [number, string, RotationSupport])[] =
    [
        [0x0250, 'a', 'independently-selected'],
        [0x01dd, 'e', 'independently-selected'],
        [0x2132, 'f', 'capital-shape-normalization'],
        [0x0265, 'h', 'independently-selected'],
        [0x1d09, 'i', 'independently-selected'],
        [0x029e, 'k', 'independently-selected'],
        [0x026f, 'm', 'independently-selected'],
        [0x0279, 'r', 'independently-selected'],
        [0x0287, 't', 'independently-selected'],
        [0x028c, 'v', 'independently-selected'],
        [0x028d, 'w', 'independently-selected'],
        [0x028e, 'y', 'independently-selected'],
        [0x2200, 'a', 'capital-shape-normalization'],
        [0x15fa, 'b', 'legacy-weak'],
        [0x0254, 'c', 'reviewer-geometric'],
        [0x0186, 'c', 'reviewer-geometric'],
        [0x0500, 'd', 'legacy-weak'],
        [0x018e, 'e', 'capital-shape-normalization'],
        [0x025f, 'f', 'reviewer-moderate'],
        [0x0183, 'g', 'reviewer-geometric'],
        [0x0253, 'g', 'reviewer-geometric'],
        [0x0131, 'i', 'reviewer-moderate'],
        [0x027e, 'j', 'legacy-weak'],
        [0x05df, 'l', 'reviewer-moderate'],
    ];

export function buildRotationMap(): ReadonlyMap<string, string> {
    const result = new Map<string, string>();
    for (const [left, right] of ['bq', 'dp', 'nu']) {
        result.set(left, right);
        result.set(right, left);
    }
    for (const glyph of 'osxzHIOSXZ') {
        result.set(glyph, glyph);
    }
    for (const [codePoint, target] of NON_ASCII_TURNS) {
        result.set(String.fromCodePoint(codePoint), target);
    }
    return result;
}

const SUPPORT = new Map<string, RotationSupport>(
    NON_ASCII_TURNS.map(([codePoint, , support]) => [
        String.fromCodePoint(codePoint),
        support,
    ]),
);
for (const glyph of 'bqdpnuosxzHIOSXZ') {
    SUPPORT.set(glyph, 'independently-selected');
}

export function rotationSupport(glyph: string): RotationSupport | undefined {
    return SUPPORT.get(glyph);
}

export function rotationProvenance(glyph: string): string {
    if (glyph === 'ɓ' || glyph === 'ı') {
        return 'user-observed alternate rotated glyph';
    }
    switch (rotationSupport(glyph)) {
        case 'independently-selected':
            return 'independent selection and reviewer half-turn geometry';
        case 'capital-shape-normalization':
            return 'capital-shaped half-turn with lowercase compatibility normalization';
        case 'reviewer-geometric':
            return 'reviewer-supported font-dependent half-turn approximation';
        case 'reviewer-moderate':
            return 'moderate geometric support; inherited compatibility approximation';
        case 'legacy-weak':
            return 'weak inherited compatibility approximation retained by project policy';
        default: {
            const lower = glyph.toLowerCase();
            if (lower !== glyph && rotationSupport(lower) !== undefined) {
                return `lowercase fallback (source not separately measured): ${rotationProvenance(lower)}`;
            }
            return 'unclassified orientation source';
        }
    }
}
