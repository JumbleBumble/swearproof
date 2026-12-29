import { UTS39_CONFUSABLES, UTS39_VERSION } from './uts39-data.js';

interface TrieNode {
    next: Map<string, TrieNode>;
    replacement?: string;
}

const root = buildTrie();

export { UTS39_VERSION };

export function hasUts39Mapping(value: string): boolean {
    let node = root;
    let matched = false;
    for (const character of value.normalize('NFD')) {
        const next = node.next.get(character);
        if (!next) break;
        node = next;
        if (node.replacement !== undefined) matched = true;
    }
    return matched;
}

export function toUts39Skeleton(value: string): string {
    return getSkeleton(value).value;
}

export function toUts39SkeletonWithOwners(
    value: string,
    ownersByCodeUnit: string[],
): { value: string; ownersByCodeUnit: string[][] } {
    return getSkeleton(value, ownersByCodeUnit);
}

function getSkeleton(
    value: string,
    ownersByCodeUnit?: string[],
): { value: string; ownersByCodeUnit: string[][] } {
    const characters: string[] = [];
    const owners: string[][] = [];
    let offset = 0;
    for (const character of value) {
        const owner = ownersByCodeUnit?.[offset] ?? '';
        const decomposition =
            character.charCodeAt(0) < 0x80
                ? character
                : character.normalize('NFD');
        for (const decomposed of decomposition) {
            characters.push(decomposed);
            owners.push(owner ? [owner] : []);
        }
        offset += character.length;
    }

    let result = '';
    const resultOwners: string[][] = [];

    for (let index = 0; index < characters.length;) {
        let node = root;
        let replacement: string | undefined;
        let replacementEnd = index;
        for (let cursor = index; cursor < characters.length; cursor++) {
            const next = node.next.get(characters[cursor]);
            if (!next) {
                break;
            }
            node = next;
            if (node.replacement !== undefined) {
                replacement = node.replacement;
                replacementEnd = cursor + 1;
            }
        }

        if (replacement !== undefined) {
            const contributingOwners =
                replacementEnd === index + 1
                    ? owners[index]
                    : [...new Set(owners.slice(index, replacementEnd).flat())];
            for (const character of replacement.normalize('NFD')) {
                result += character;
                resultOwners.push(contributingOwners);
            }
            index = replacementEnd;
        } else {
            result += characters[index];
            resultOwners.push(owners[index]);
            index++;
        }
    }

    let normalized = '';
    const normalizedOwners: string[][] = [];
    let resultIndex = 0;
    for (const character of result) {
        const ownerSet = resultOwners[resultIndex] ?? [];
        normalized += character;
        for (let unit = 0; unit < character.length; unit++)
            normalizedOwners.push(ownerSet);
        resultIndex++;
    }

    return { value: normalized, ownersByCodeUnit: normalizedOwners };
}

function buildTrie(): TrieNode {
    const trie: TrieNode = { next: new Map() };
    for (const [source, replacement] of UTS39_CONFUSABLES) {
        let node = trie;
        for (const character of source.normalize('NFD')) {
            let next = node.next.get(character);
            if (!next) {
                next = { next: new Map() };
                node.next.set(character, next);
            }
            node = next;
        }
        node.replacement = replacement;
    }
    return trie;
}
