import type {
    ContextAssessment,
    ContextCue,
    ContextRule,
    ContextVerdict,
    SwearproofMatch,
} from '../types.js';

/* Characters of context read on each side of a match. */
const WINDOW = 200;
const SENTENCE_END = /[.!?;\n\r]/u;
const TOKEN = /@[\p{L}\p{N}_]+|[\p{L}\p{N}_@$']+|[,"«»]/gu;
const IGNORABLES = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;
const INDIRECT_METHODS = new Set(['orientation', 'glyphcrypt', 'bidi-visual']);
const DIGIT_LETTERS: Readonly<Record<string, string>> = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '@': 'a',
    $: 's',
};

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '));

/* May sit between the person addressed and the term. */
const FILLERS = words(
    'a an the such real really total totally complete completely absolute absolutely utter and ' +
        'fucking fuckin fking freaking stupid dumb massive huge fat little lil big damn goddamn ' +
        'literally literal actual actually pure certified useless worthless ugly ' +
        'bloody silly so very kind kinda sort of bunch all honestly genuinely just also ' +
        'definitely clearly being acting like biggest worst most one of piece shit ass ' +
        'dumbass moron idiot idiotic',
);
const YOU = words('you u ya yu yall');
const YOU_ARE = words('you u ya yu yall youre ur your');
const LINKING = words(
    'are r be been sound sounds look looks seem guys two lot this',
);
const THEY_ARE = words('hes shes theyre');
const THIRD = words('he she they');
const COPULA = words('is are was were');
const DETERMINERS = words('this that these those');
const PEOPLE = words(
    'guy guys dude kid kids man woman boy girl person people player mod admin boss brother ' +
        'sister friend teacher dad mom mum neighbor neighbour roommate ex teammate coworker ' +
        'driver one',
);
const NEGATIONS = words(
    'not never isnt arent aint dont wasnt werent cant wont',
);
const REPORTING = words(
    'said says say saying called calls calling call thinks thought told',
);
const MODALS = words('to will would can could may might shall');
const VERB_OBJECTS = words(
    'growth progress development process rate spread timing ignition absorption onset ' +
        'formation reaction decay ripening aging corrosion hardening',
);
const THINGS = words(
    'talk curve button setting settings function idea ideas mistake opinion take logic code ' +
        'post comment argument plan joke jokes question questions thing things',
);
const OBJECT_STARTS = words('the its their your his her my our');
const AFTER_COMMA = words(
    'you u ur youre stop shut go get learn read delete uninstall quit leave listen',
);
const COMMANDS =
    /(?:^| )(?:shut up|shut (?:your|ur) (?:mouth|face)|stfu|fuck off|piss off|go away|get lost|get out|nobody asked|hey|yo|bye|thanks)(?: ,)?$/u;

const SEND_OFFS =
    /(?:^| )(?:shut the (?:fuck|hell) up|shut it|stop it|fuck you|screw you|gtfo|kys|go die|wake up|wtf is wrong with (?:you|u)|(?:what is|whats) wrong with (?:you|u)|nice one|nice job|good job|great job|well done|thanks a lot|nobody cares|no one cares|no one asked|who asked|git gud|touch grass|quit crying|stop crying|listen here|go back to school|delete your account)(?: ,)?$/u;
const COMMA_SEND_OFFS = /(?:^| )(?:get good|learn to (?:read|play)) ,$/u;
const OPENERS = /^(?:(?:cope|ratio|log off)(?: ,)?|uninstall ,)$/u;
const STOP_BEING =
    /(?:^(?:(?:please|pls|just|bro|dude) )?(?:dont|do not|stop) (?:be|being)|(?:^| )(?:can|could|will|would) (?:you|u|yall) (?:(?:please|pls|just) )?(?:not be|stop being))(?: |$)/u;
const STOP_BEING_TAILS = words(', lol lmao bro dude man for about and');
const PARTICLES = words('up it me him them us over off yourself');
const GIVING = words(
    'give gave giving send sent show showed bring brought get got owe',
);
const ARTICLES = words('a an the such so');
const TRAILERS = words(', lol lmao bro dude man');

interface Sides {
    readonly left: readonly string[];
    readonly right: readonly string[];
    readonly question: boolean;
    readonly quoted: boolean;
}

function tokenize(value: string): string[] {
    const normalized = value
        .normalize('NFKC')
        .replace(IGNORABLES, '')
        .toLowerCase()
        .replace(/’/gu, "'")
        .replace(/[“”]/gu, '"');
    return (normalized.match(TOKEN) ?? []).map((token) => {
        if (token.startsWith('@') && token.length > 1) return token;
        const plain = token.replace(/'/gu, '');
        return /\p{L}/u.test(plain)
            ? plain.replace(/[013457@$]/gu, (c) => DIGIT_LETTERS[c])
            : plain;
    });
}

function readSides(text: string, start: number, end: number): Sides {
    const before = text.slice(Math.max(0, start - WINDOW), start);
    const after = text.slice(end, end + WINDOW);
    const left = before.split(SENTENCE_END).at(-1) ?? '';
    const stop = after.search(SENTENCE_END);
    return {
        left: tokenize(left),
        right: tokenize(stop < 0 ? after : after.slice(0, stop)),
        question: stop >= 0 && after[stop] === '?',
        quoted: /["“”«»]/u.test(left),
    };
}

function matchesCue(phrase: string, { left, right }: Sides): boolean {
    const [head, tail] = phrase.split('{term}').map(tokenize);
    return (
        head.length <= left.length &&
        head.every((t, i) => left[left.length - head.length + i] === t) &&
        tail.every((t, i) => right[i] === t)
    );
}

function judge(
    sides: Sides,
    adjective: boolean,
): readonly [ContextVerdict | 'self', ContextCue | 'self'] {
    const { left, right } = sides;
    let index = left.length - 1;
    while (index >= 0 && FILLERS.has(left[index])) index--;
    const head = left[index] ?? '';
    const previous = left[index - 1] ?? '';
    const near = left.slice(Math.max(0, index - 3), index);
    const next = right[0] ?? '';
    const segment = left.slice(left.lastIndexOf(',') + 1);
    const last = left.at(-1) ?? '';

    if (
        ['word', 'term', 'slur'].includes(last) ||
        (last === '"' && right[0] === '"') ||
        /^is (?:a |an )?(?:offensive|slur|word|bad word)/u.test(right.join(' '))
    )
        return ['not-directed', 'word-mention'];
    if (sides.quoted || left.some((t) => REPORTING.has(t)))
        return ['unsure', 'reported'];
    if (
        head === 'im' ||
        (['am', 'was'].includes(head) && previous === 'i') ||
        (head === 'i' && previous === 'am') ||
        (head === 'been' && previous === 'ive') ||
        (head === 'me' && (index === 0 || left[index + 1] === 'being')) ||
        (last === 'my' && next === 'ass')
    )
        return ['self', 'self'];
    const request = STOP_BEING.exec(segment.join(' '));
    if (
        request &&
        !segment.includes('if') &&
        (next === '' || STOP_BEING_TAILS.has(next)) &&
        segment
            .join(' ')
            .slice(request.index + request[0].length)
            .split(' ')
            .every((t) => t === '' || FILLERS.has(t))
    )
        return ['directed', 'command'];
    if (segment.includes('if')) return ['unsure', 'conditional'];
    if (segment.some((t) => NEGATIONS.has(t))) return ['unsure', 'negated'];
    if (
        sides.question ||
        (YOU.has(head) &&
            ['are', 'r'].includes(previous) &&
            ['what', 'why', 'how'].includes(left[index - 2] ?? '')) ||
        (['are', 'r', 'am'].includes(segment[0] ?? '') &&
            YOU.has(segment[1] ?? ''))
    )
        return ['unsure', 'question'];
    if (
        !adjective &&
        (VERB_OBJECTS.has(next) ||
            (['the', 'its', 'their', 'a'].includes(next) &&
                VERB_OBJECTS.has(right[1] ?? '')) ||
            (MODALS.has(head) && right.length > 0))
    )
        return ['not-directed', 'verb-use'];
    if (THINGS.has(next))
        return adjective
            ? ['not-directed', 'thing-description']
            : ['unsure', 'no-cue'];
    if (
        (YOU.has(head) &&
            (PARTICLES.has(next) || (!adjective && OBJECT_STARTS.has(next)))) ||
        (YOU_ARE.has(head) && GIVING.has(previous)) ||
        (!adjective &&
            ['your', 'ur'].includes(head) &&
            !left.slice(index + 1).some((t) => ARTICLES.has(t)))
    )
        return ['unsure', 'no-cue'];
    if (
        YOU.has(next) &&
        (right[1] === undefined || TRAILERS.has(right[1])) &&
        left.every((t) => FILLERS.has(t))
    )
        return ['directed', 'second-person'];
    if (
        YOU_ARE.has(head) ||
        (LINKING.has(head) && near.some((t) => YOU.has(t)))
    )
        return ['directed', 'second-person'];
    if (head.startsWith('@') || next.startsWith('@'))
        return ['directed', 'mention'];
    if (
        head === 'what' &&
        YOU.has(next) &&
        ['are', 'r'].includes(right[1] ?? '')
    )
        return ['directed', 'second-person'];
    const lead = left.slice(0, index + 1).join(' ');
    if (
        COMMANDS.test(lead) ||
        ((next === '' || TRAILERS.has(next)) &&
            (SEND_OFFS.test(lead) ||
                COMMA_SEND_OFFS.test(lead) ||
                OPENERS.test(lead)))
    )
        return ['directed', 'command'];
    if (next === ',' && AFTER_COMMA.has(right[1] ?? ''))
        return ['directed', 'after-address'];
    const personal =
        THIRD.has(previous) ||
        previous.startsWith('@') ||
        (PEOPLE.has(previous) &&
            (DETERMINERS.has(left[index - 2] ?? '') ||
                left[index - 2] === 'my'));
    if (
        THEY_ARE.has(head) ||
        (COPULA.has(head) && personal) ||
        (DETERMINERS.has(head) && PEOPLE.has(next))
    )
        return ['directed', 'third-person'];
    if (
        head === 'how' &&
        ['are', 'r', 'can'].includes(next) &&
        YOU.has(right[1] ?? '')
    )
        return ['unsure', 'question'];
    if (
        adjective &&
        (['thats', 'its', 'this', 'that'].includes(head) ||
            (COPULA.has(head) &&
                (DETERMINERS.has(left[index - 2] ?? '') ||
                    left[index - 2] === 'the' ||
                    DETERMINERS.has(previous))) ||
            (next !== '' && next !== ',' && !PEOPLE.has(next)))
    )
        return ['not-directed', 'thing-description'];
    return ['unsure', 'no-cue'];
}

function assess(
    text: string,
    match: SwearproofMatch,
    context: ContextRule,
): ContextAssessment | { verdict: 'self' } {
    if (match.methodIds.every((id) => INDIRECT_METHODS.has(id)))
        return { verdict: 'unsure', cue: 'transformed' };
    const start = match.sourceSpans[0]?.start ?? 0;
    const end = match.sourceSpans.at(-1)?.end ?? start;
    const sides = readSides(text, start, end);
    if (context.cues?.notDirected?.some((cue) => matchesCue(cue, sides)))
        return { verdict: 'not-directed', cue: 'custom' };
    if (context.cues?.directed?.some((cue) => matchesCue(cue, sides)))
        return { verdict: 'directed', cue: 'custom' };
    const matched = tokenize(text.slice(start, end)).join('');
    const [verdict, cue] = judge(
        sides,
        /ed$/u.test(matched) && !/ed$/iu.test(match.word),
    );
    return verdict === 'self'
        ? { verdict }
        : { verdict, cue: cue as ContextCue };
}

/** Apply a rule's context requirement; returns null when nothing is reported. */
export function applyContext(
    text: string,
    match: SwearproofMatch,
    context: ContextRule,
): SwearproofMatch | null {
    const assessment = assess(text, match, context);
    if (
        assessment.verdict === 'self' ||
        (assessment.verdict === 'not-directed' &&
            context.otherwise === 'ignore')
    )
        return null;
    if (assessment.verdict === 'directed')
        return { ...match, context: assessment };
    return {
        ...match,
        context: assessment,
        disposition: 'informational',
        evidence: match.evidence.map((entry) => ({
            ...entry,
            disposition: 'informational',
        })),
    };
}
