import { and, eq, ne } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { userRoleSchema, userSchema, type UserRole } from '@uf-esports-hub/shared';
import { users } from '../db/schema.js';

type RoleDatabase = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'update'>;

/** Trusted operator workflow; this function is not exposed through an HTTP route. */
export async function setUserRole(database: RoleDatabase, userId: string, role: UserRole) {
  const id = userSchema.shape.id.parse(userId);
  const nextRole = userRoleSchema.parse(role);
  const fields = { id: users.id, username: users.username, role: users.role };
  const [changed] = await database.update(users).set({ role: nextRole })
    .where(and(eq(users.id, id), ne(users.role, nextRole))).returning(fields);
  if (changed) return { ...changed, changed: true };

  const [existing] = await database.select(fields).from(users).where(eq(users.id, id)).limit(1);
  if (!existing) throw new Error('No account exists for that user ID. Register the account first.');
  return { ...existing, changed: false };
}
