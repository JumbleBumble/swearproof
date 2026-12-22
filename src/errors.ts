/** Stable codes for public validation and resource errors. */
export type SwearproofErrorCode =
    | 'invalid-configuration'
    | 'invalid-input'
    | 'input-limit'
    | 'invalid-fragment-options'
    | 'fragment-count'
    | 'duplicate-fragment-id'
    | 'fragment-total-limit'
    | 'invalid-range-options'
    | 'invalid-source-span'
    | 'fragment-result'
    | 'scan-match-limit'
    | 'scan-evidence-limit'
    | 'scan-candidate-limit';

/** Public invalid-type/configuration error with a stable code and optional path. */
export class SwearproofTypeError extends TypeError {
    constructor(
        public readonly code: SwearproofErrorCode,
        message: string,
        public readonly path?: string,
    ) {
        super(message);
        this.name = 'SwearproofTypeError';
    }
}
/** Public range or resource-limit error with a stable code and optional path. */
export class SwearproofRangeError extends RangeError {
    constructor(
        public readonly code: SwearproofErrorCode,
        message: string,
        public readonly path?: string,
    ) {
        super(message);
        this.name = 'SwearproofRangeError';
    }
}
