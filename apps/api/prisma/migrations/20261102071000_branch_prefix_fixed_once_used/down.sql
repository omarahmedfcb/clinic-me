-- Reverses 20261102071000_branch_prefix_fixed_once_used.
DROP TRIGGER branches_prefix_fixed_once_used ON branches;
DROP FUNCTION enforce_branch_prefix_fixed();

DELETE FROM _prisma_migrations WHERE migration_name = '20261102071000_branch_prefix_fixed_once_used';
