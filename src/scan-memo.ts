import type { ScanLimitation } from './types.js';

type Report = (reason: ScanLimitation) => void;

/**
 * Shares pure, input-derived work between the passes and structured rules of a
 * single public scan. Create one per call and never store it on an instance.
 */
export class ScanMemo {
    private readonly kinds = new Map<
        string,
        Map<string, { value: unknown; reasons: ScanLimitation[] }>
    >();

    /** Limitations seen while computing a value are reported again on reuse. */
    public get<T>(
        kind: string,
        key: string,
        compute: (report?: Report) => T,
        report?: Report,
    ): T {
        let values = this.kinds.get(kind);
        if (!values) this.kinds.set(kind, (values = new Map()));
        let entry = values.get(key);
        if (!entry) {
            const reasons: ScanLimitation[] = [];
            const value = compute(report && ((reason) => reasons.push(reason)));
            values.set(key, (entry = { value, reasons }));
        }
        for (const reason of entry.reasons) report?.(reason);
        return entry.value as T;
    }
}
