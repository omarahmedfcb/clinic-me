// Ruled 2026-11-21: the visit's vitals section hides only when every specialty section's template version hides it (none means shown),
// and never on a visit that already holds a measurement, so nothing recorded is ever out of sight.
export const sectionsShowVitals = (sections: { showVitals?: boolean }[]): boolean => sections.length === 0 || sections.some((section) => section.showVitals !== false);

export const vitalsShown = (sectionsShow: boolean, vitals: Record<string, unknown>): boolean => sectionsShow || Object.keys(vitals).length > 0;
