/** Positions where a term can begin, split by whether a word boundary precedes them. */
export interface Starts {
    readonly all: number[];
    readonly bounded: number[];
}

export interface StartRules {
    /** Whether a pattern character can match anything besides itself. */
    hasAliases(character: string): boolean;
    matches(text: string, position: number, character: string): boolean;
    isWordCharacter(text: string, position: number): boolean;
}

const NONE: Starts = { all: [], bounded: [] };

/**
 * Lazy index from a pattern's first character to its possible start positions
 * in one text. It holds input-derived data, so it must not outlive a scan.
 */
export class StartIndex {
    private readonly aliased = new Map<string, Starts>();
    private literal?: Map<number, Starts>;

    public constructor(
        private readonly text: string,
        private readonly rules: StartRules,
    ) {}

    public starts(character: string): Starts {
        if (!this.rules.hasAliases(character)) {
            this.literal ??= this.indexCodePoints();
            return this.literal.get(character.codePointAt(0)!) ?? NONE;
        }
        let starts = this.aliased.get(character);
        if (!starts) {
            starts = { all: [], bounded: [] };
            for (let position = 0; position < this.text.length;) {
                if (this.rules.matches(this.text, position, character))
                    this.add(starts, position);
                position += this.text.codePointAt(position)! > 0xffff ? 2 : 1;
            }
            this.aliased.set(character, starts);
        }
        return starts;
    }

    /** Characters without aliases match exactly, so one pass serves them all. */
    private indexCodePoints(): Map<number, Starts> {
        const index = new Map<number, Starts>();
        for (let position = 0; position < this.text.length;) {
            const codePoint = this.text.codePointAt(position)!;
            let starts = index.get(codePoint);
            if (!starts)
                index.set(codePoint, (starts = { all: [], bounded: [] }));
            this.add(starts, position);
            position += codePoint > 0xffff ? 2 : 1;
        }
        return index;
    }

    private add(starts: Starts, position: number): void {
        starts.all.push(position);
        if (
            position === 0 ||
            !this.rules.isWordCharacter(this.text, position - 1)
        )
            starts.bounded.push(position);
    }
}
