import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { toMatch } from '@uf-esports-hub/shared';
import { db } from '../../db/index.js';
import { matches, teams, users } from '../../db/schema.js';
import { MatchConflictError, type MatchStore, type MutationOutcome, type DeleteOutcome } from './index.js';

type MatchDatabase = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert' | 'update' | 'delete' | 'transaction'>;

function isForeignKeyError(error: unknown): boolean {
  const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
  return !!cause && typeof cause === 'object' && 'code' in cause && cause.code === '23503';
}

export function createMatchStore(database: MatchDatabase): MatchStore {
  function ownedTeamIds(managerId: string) {
    return database.select({ id: teams.id }).from(teams).where(eq(teams.managerId, managerId));
  }

  async function classifyFailure(matchId: string, managerId: string): Promise<'missing' | 'conflict'> {
    // Do not reveal the lifecycle state of a match owned by another manager.
    const [owned] = await database.select({ status: matches.status })
      .from(matches)
      .where(and(eq(matches.id, matchId), inArray(matches.teamId, ownedTeamIds(managerId))))
      .limit(1);
    return owned?.status === 'completed' ? 'conflict' : 'missing';
  }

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
      // The single SQL UPDATE checks both current team ownership and saved status.
      const [record] = await database.update(matches).set({
        ...(input.opponent === undefined ? {} : { opponent: input.opponent }),
        ...(input.scheduledAt === undefined ? {} : { scheduledAt: new Date(input.scheduledAt) }),
        ...(input.location === undefined ? {} : { location: input.location }),
        ...(input.notes === undefined ? {} : { notes: input.notes }),
        ...(input.status === undefined ? {} : { status: input.status }),
      }).where(and(
        eq(matches.id, matchId),
        inArray(matches.teamId, ownedTeamIds(ownerId)),
        inArray(matches.status, ['scheduled', 'cancelled']),
      )).returning();
      if (record) return { kind: 'ok', match: toMatch(record) };
      return { kind: await classifyFailure(matchId, ownerId) };
    },

    async delete(matchId, ownerId): Promise<DeleteOutcome> {
      // Completed results must be cleared through the separate PBI-14 result route.
      const [deleted] = await database.delete(matches).where(and(
        eq(matches.id, matchId),
        inArray(matches.teamId, ownedTeamIds(ownerId)),
        inArray(matches.status, ['scheduled', 'cancelled']),
      )).returning({ id: matches.id });
      if (deleted) return 'deleted';
      return classifyFailure(matchId, ownerId);
    },
  };
}

export const matchStore = createMatchStore(db);
