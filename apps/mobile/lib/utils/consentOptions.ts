/** Options for UMP gatherConsent: the EEA debug geography in QA builds only. */
export function consentRequestOptions(qa: boolean, eea: unknown): Record<string, unknown> {
  return qa && eea !== undefined && eea !== null ? { debugGeography: eea } : {};
}
