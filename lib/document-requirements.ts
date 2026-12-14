/**
 * Required documents: whether a transaction has enough of the document
 * types that settings mark as required, and how to say so. One rule for
 * the server, the table, the sheet and tests.
 * Pure module (no imports) so tests can load it directly.
 */

export type DocumentRequirementInput = {
    /** How many document types settings mark as required. */
    requiredTypes: number;
    /** At least this many of them must be attached; 0 means all. */
    minRequired?: number | null;
    /** How many of the required types are attached. */
    attachedTypes: number;
};

export type DocumentRequirement = {
    /** Whether any document types are required at all. */
    applies: boolean;
    /** Required types that must be attached. */
    needed: number;
    /** Required types that are attached. */
    attached: number;
    /** Every required type; `needed` of them must be attached. */
    total: number;
    /** How many more must be attached. */
    missing: number;
    met: boolean;
};

export function getDocumentRequirement({
    requiredTypes,
    minRequired,
    attachedTypes,
}: DocumentRequirementInput): DocumentRequirement {
    const total = Math.max(0, requiredTypes);
    const min = Math.max(0, minRequired ?? 0);
    const needed = min > 0 ? Math.min(min, total) : total;
    const attached = Math.max(0, attachedTypes);
    const missing = Math.max(0, needed - attached);

    return {
        applies: total > 0,
        needed,
        attached,
        total,
        missing,
        met: missing === 0,
    };
}

const documentTypes = (count: number) =>
    `required document type${count === 1 ? '' : 's'}`;

/**
 * Progress, e.g. "1 of 2 required document types attached", or with a
 * minimum, "1 of 2 required document types attached (any 2 of 3)".
 */
export function describeDocumentProgress(
    requirement: DocumentRequirement,
): string {
    if (!requirement.applies) return '';
    const progress = `${requirement.attached} of ${requirement.needed} ${documentTypes(requirement.needed)} attached`;
    return requirement.needed < requirement.total
        ? `${progress} (any ${requirement.needed} of ${requirement.total})`
        : progress;
}

/** What to do, e.g. "Attach 1 more required document type", or null. */
export function describeDocumentAction(
    requirement: DocumentRequirement,
): string | null {
    if (!requirement.applies || requirement.met) return null;
    return `Attach ${requirement.missing} more ${documentTypes(requirement.missing)}`;
}
