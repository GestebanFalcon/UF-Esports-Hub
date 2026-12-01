import type { UserRole } from '@uf-esports-hub/shared';

/** Team writes require manager access; admins have no implicit override. */
export function canManageTeams(role: UserRole): boolean {
  return role === 'manager';
}
