export { Swearproof } from './swearproof.js';
export type {
    DetectionOptions,
    ScanLimitation,
    DetailedScanResult,
    DetailedFragmentScanResult,
    ScanBudgetOptions,
    FragmentOptions,
    SwearproofSummaryMatch,
    SwearproofSummary,
    SwearproofFragmentSummary,
    SwearproofRule,
    RuleBoundary,
    CensorOptions,
    MatchRange,
    RangeOptions,
    ConfigurationIssue,
    ConfidenceLevel,
    DetectionDisposition,
    DetectionEvidence,
    DetectionMethodId,
    SourceSpan,
    SwearproofFragmentResult,
    SwearproofMatch,
    SwearproofOptions,
    SwearproofResult,
    TextFragment,
} from './types.js';
export { SWEARPROOF_LIMITS } from './limits.js';
export { getMatchRanges, censorResult } from './ranges.js';

export {
    SwearproofTypeError,
    SwearproofRangeError,
    type SwearproofErrorCode,
} from './errors.js';
