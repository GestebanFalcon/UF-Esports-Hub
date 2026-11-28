import { and, asc, eq } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { toTeam } from '@uf-esports-hub/shared';
import { db } from '../../db/index.js';
import { teams, users } from '../../db/schema.js';
import { TeamConflictError, type TeamStore } from './index.js';

type TeamDatabase = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert' | 'update'>;

function handleWriteError(error: unknown): never {
  const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
  if (cause && typeof cause === 'object'
    && 'code' in cause && cause.code === '23505'
    && 'constraint' in cause && cause.constraint === 'teams_game_name_unique') {
    throw new TeamConflictError();
  }
  throw error;
}

export function createTeamStore(database: TeamDatabase): TeamStore {
  return {
    async findIdentity(userId) {
      const [user] = await database.select({ id: users.id }).from(users)
        .where(eq(users.id, userId)).limit(1);
      // Replace null with a trusted stored role when role integration is available.
      return user ? { id: user.id, role: null } : null;
    },
    async list() {
      const rows = await database.select().from(teams).orderBy(asc(teams.name), asc(teams.id));
      return rows.map(toTeam);
    },
    async detail(id) {
      const [row] = await database.select().from(teams).where(eq(teams.id, id)).limit(1);
      return row ? toTeam(row) : null;
    },
    async create(managerId, data) {
      try {
        const [row] = await database.insert(teams).values({
          name: data.name,
          game: data.game,
          description: data.description,
          managerId,
        }).returning();
        if (!row) throw new Error('Team insert returned no row');
        return toTeam(row);
      } catch (error) {
        return handleWriteError(error);
      }
    },
    async update(id, managerId, data) {
      try {
        const [row] = await database.update(teams).set({
          name: data.name,
          game: data.game,
          description: data.description,
        }).where(and(eq(teams.id, id), eq(teams.managerId, managerId))).returning();
        return row ? toTeam(row) : null;
      } catch (error) {
        return handleWriteError(error);
      }
    },
  };
}

export const teamStore = createTeamStore(db);
