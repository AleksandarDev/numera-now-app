export const requiredProfileFields = [
    'name',
    'vatNumber',
    'address',
    'contactEmail',
    'contactTelephone',
    'country',
] as const;
export const optionalProfileFields = ['website', 'friendlyName'] as const;

export const missingRequiredFields = (
    customer: Partial<Record<(typeof requiredProfileFields)[number], unknown>>,
) => requiredProfileFields.filter((field) => !customer[field]);
