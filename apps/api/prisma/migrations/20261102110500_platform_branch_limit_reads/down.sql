-- Reverses 20261102110500_platform_branch_limit_reads: the console's two read functions and the definer's read access.
DROP FUNCTION platform_branch_limit_changes(uuid);
DROP FUNCTION platform_clinic_branches(uuid);
DROP POLICY definer_reads ON branch_grace_choices;
DROP POLICY definer_reads ON branch_limit_changes;
REVOKE SELECT ON branch_limit_changes, branch_grace_choices FROM clinic_os_definer;

DELETE FROM _prisma_migrations WHERE migration_name = '20261102110500_platform_branch_limit_reads';
