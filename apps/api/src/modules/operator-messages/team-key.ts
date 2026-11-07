// G2b: the key of a team message attachment: `team/<tenant id>/<attachment id>.<ext>`, generated here and never from input.
// Its own shape and validator, so the patient attachment keys' guard is never widened to admit it.
const TEAM_KEY = /^team\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|pdf)$/;

export const teamKeyFor = (tenantId: string, attachmentId: string, extension: string): string => `team/${tenantId}/${attachmentId}.${extension}`;

export const isSafeTeamKey = (key: string): boolean => TEAM_KEY.test(key);
