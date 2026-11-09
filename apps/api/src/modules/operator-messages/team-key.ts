// G2b/G2c: keys in the team store: `team/<tenant id>/<id>.<ext>` for a thread file, `team/operator/<id>.<ext>` for an
// operator message file. Generated here and never from input; their own validator, so patient keys' guard is never widened.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TEAM_KEY = new RegExp(`^team\\/(${UUID}|operator)\\/${UUID}\\.(png|jpg|webp|gif|pdf)$`);

export const teamKeyFor = (tenantId: string, attachmentId: string, extension: string): string => `team/${tenantId}/${attachmentId}.${extension}`;

export const operatorFileKeyFor = (fileId: string, extension: string): string => `team/operator/${fileId}.${extension}`;

export const isSafeTeamKey = (key: string): boolean => TEAM_KEY.test(key);
