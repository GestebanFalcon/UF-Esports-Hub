import { and, asc, eq, gt, not, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { toTournament, toTournamentSummary } from '@uf-esports-hub/shared';
import { db } from '../../db/index.js';
import { tournaments, users } from '../../db/schema.js';
import { requireTournamentAccess, TournamentDateRangeError, type TournamentStore } from './index.js';

type TournamentQueries = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert' | 'update'>;
type TournamentDatabase = TournamentQueries & {
  transaction<T>(callback: (tx: TournamentQueries) => Promise<T>): Promise<T>;
};

function accountRole(database: TournamentQueries, userId: string) {
  return database.select({ role: users.role }).from(users).where(eq(users.id, userId));
}

async function lockManagerRole(tx: TournamentQueries, organizerId: string) {
  // Hold the role stable until commit if another session demotes or deletes this account.
  const [account] = await accountRole(tx, organizerId).for('share');
  requireTournamentAccess(account?.role ?? null, 'write');
}

export function createTournamentStore(database: TournamentDatabase, clock = () => new Date()): TournamentStore {
  return {
    async findRole(userId) {
      const [account] = await accountRole(database, userId);
      return account?.role ?? null;
    },

    async list() {
      const now = clock();
      const active = gt(tournaments.endsAt, now);
      const rows = await database.select().from(tournaments).orderBy(
        sql`case when ${active} then ${tournaments.startsAt} end asc nulls last`,
        sql`case when ${not(active)} then ${tournaments.endsAt} end desc`,
        asc(tournaments.id),
      );
      return rows.map(row => toTournamentSummary(row, now));
    },

    async detail(id) {
      const [row] = await database.select().from(tournaments).where(eq(tournaments.id, id));
      return row ? toTournament(row, clock()) : null;
    },

    async create(organizerId, input) {
      return database.transaction(async tx => {
        await lockManagerRole(tx, organizerId);
        const [row] = await tx.insert(tournaments).values({
          name: input.name,
          game: input.game,
          location: input.location,
          description: input.description,
          organizerId,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
        }).returning();
        return toTournament(row, clock());
      });
    },

    async update(id, organizerId, input) {
      try {
        return await database.transaction(async tx => {
          await lockManagerRole(tx, organizerId);
          const [row] = await tx.update(tournaments).set({
            name: input.name,
            game: input.game,
            location: input.location,
            description: input.description,
            startsAt: input.startsAt === undefined ? undefined : new Date(input.startsAt),
            endsAt: input.endsAt === undefined ? undefined : new Date(input.endsAt),
          }).where(and(eq(tournaments.id, id), eq(tournaments.organizerId, organizerId))).returning();
          return row ? toTournament(row, clock()) : null;
        });
      } catch (error) {
        // PostgreSQL checks the merged interval on the locked row, including one-boundary edits.
        const cause = error instanceof Error ? error.cause : undefined;
        if (cause && typeof cause === 'object' && 'code' in cause && cause.code === '23514'
          && 'constraint' in cause && cause.constraint === 'tournaments_date_range') {
          throw new TournamentDateRangeError();
        }
        throw error;
      }
    },
  };
}

export const tournamentStore = createTournamentStore(db);
