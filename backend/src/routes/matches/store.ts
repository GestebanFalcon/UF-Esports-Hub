import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { toMatch } from '@uf-esports-hub/shared';
import { db } from '../../db/index.js';
import { matches, teams, users } from '../../db/schema.js';
import {
  MatchConflictError,
  type MatchStore,
  type MutationOutcome,
  type DeleteOutcome,
} from './index.js';

type MatchQueries = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert' | 'update' | 'delete'>;
type MatchDatabase = MatchQueries & {
  transaction<T>(callback: (transaction: MatchQueries) => Promise<T>): Promise<T>;
};

function isForeignKeyError(error: unknown): boolean {
  const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
  return !!cause && typeof cause === 'object' && 'code' in cause && cause.code === '23503';
}

function ownedTeamIds(database: Pick<MatchDatabase, 'select'>, managerId: string) {
  return database.select({ id: teams.id }).from(teams).where(eq(teams.managerId, managerId));
}

async function lockOwnedMatch(database: Pick<MatchDatabase, 'select'>, matchId: string, managerId: string) {
  // Hold both rows until commit so ownership and lifecycle cannot change between
  // the conditional mutation and its 404/409 classification.
  const [owned] = await database.select({ id: matches.id }).from(matches)
    .innerJoin(teams, eq(matches.teamId, teams.id))
    .where(and(eq(matches.id, matchId), eq(teams.managerId, managerId)))
    .limit(1).for('update', { of: [teams, matches] });
  return owned;
}

export function createMatchStore(database: MatchDatabase): MatchStore {
  return {
    async findIdentity(userId) {
      const [actor] = await database.select({ id: users.id, role: users.role })
        .from(users).where(eq(users.id, userId)).limit(1);
      return actor ?? null;
    },

    async list(query) {
      const filters = [
        gte(matches.scheduledAt, new Date(query.from)),
        lt(matches.scheduledAt, new Date(query.to)),
        ...(query.teamId ? [eq(matches.teamId, query.teamId)] : []),
      ];
      const rows = await database.select().from(matches).where(and(...filters))
        .orderBy(asc(matches.scheduledAt), asc(matches.id));
      return rows.map(toMatch);
    },

    async detail(id) {
      const [row] = await database.select().from(matches).where(eq(matches.id, id)).limit(1);
      return row ? toMatch(row) : null;
    },

    async create(ownerId, input) {
      try {
        return await database.transaction(async (tx) => {
          // Lock the parent team until the insert completes, avoiding owner-transfer/deletion races.
          const [owned] = await tx.select({ id: teams.id }).from(teams)
            .where(and(eq(teams.id, input.teamId), eq(teams.managerId, ownerId)))
            .limit(1).for('update');
          if (!owned) return null;
          const [record] = await tx.insert(matches).values({
            teamId: owned.id,
            opponent: input.opponent,
            scheduledAt: new Date(input.scheduledAt),
            location: input.location,
            notes: input.notes,
            status: 'scheduled',
            teamScore: null,
            opponentScore: null,
          }).returning();
          if (!record) throw new Error('Match insert returned no row');
          return toMatch(record);
        });
      } catch (error) {
        if (isForeignKeyError(error)) throw new MatchConflictError();
        throw error;
      }
    },

    async update(matchId, ownerId, input): Promise<MutationOutcome> {
      return database.transaction(async (tx) => {
        if (!await lockOwnedMatch(tx, matchId, ownerId)) return { kind: 'missing' };
        const [record] = await tx.update(matches).set({
          ...(input.opponent === undefined ? {} : { opponent: input.opponent }),
          ...(input.scheduledAt === undefined ? {} : { scheduledAt: new Date(input.scheduledAt) }),
          ...(input.location === undefined ? {} : { location: input.location }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.status === undefined ? {} : { status: input.status }),
        }).where(and(
          eq(matches.id, matchId),
          inArray(matches.teamId, ownedTeamIds(tx, ownerId)),
          inArray(matches.status, ['scheduled', 'cancelled']),
        )).returning();
        return record ? { kind: 'ok', match: toMatch(record) } : { kind: 'conflict' };
      });
    },

    async delete(matchId, ownerId): Promise<DeleteOutcome> {
      return database.transaction(async (tx) => {
        if (!await lockOwnedMatch(tx, matchId, ownerId)) return 'missing';
        const [deleted] = await tx.delete(matches).where(and(
          eq(matches.id, matchId),
          inArray(matches.teamId, ownedTeamIds(tx, ownerId)),
          inArray(matches.status, ['scheduled', 'cancelled']),
        )).returning({ id: matches.id });
        return deleted ? 'deleted' : 'conflict';
      });
    },

    async putResult(matchId, ownerId, input): Promise<MutationOutcome> {
      return database.transaction(async (tx) => {
        if (!await lockOwnedMatch(tx, matchId, ownerId)) return { kind: 'missing' };
        const [record] = await tx.update(matches).set({
          status: 'completed',
          teamScore: input.teamScore,
          opponentScore: input.opponentScore,
        }).where(and(
          eq(matches.id, matchId),
          inArray(matches.teamId, ownedTeamIds(tx, ownerId)),
          inArray(matches.status, ['scheduled', 'completed']),
        )).returning();
        return record ? { kind: 'ok', match: toMatch(record) } : { kind: 'conflict' };
      });
    },

    async clearResult(matchId, ownerId): Promise<MutationOutcome> {
      return database.transaction(async (tx) => {
        if (!await lockOwnedMatch(tx, matchId, ownerId)) return { kind: 'missing' };
        const [record] = await tx.update(matches).set({
          status: 'scheduled',
          teamScore: null,
          opponentScore: null,
        }).where(and(
          eq(matches.id, matchId),
          inArray(matches.teamId, ownedTeamIds(tx, ownerId)),
          inArray(matches.status, ['scheduled', 'completed']),
        )).returning();
        return record ? { kind: 'ok', match: toMatch(record) } : { kind: 'conflict' };
      });
    },
  };
}

export const matchStore = createMatchStore(db);
