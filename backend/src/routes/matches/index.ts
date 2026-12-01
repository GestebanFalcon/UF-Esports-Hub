import { Router, type RequestHandler } from 'express';
import {
  matchPaths,
  matchParamsSchema,
  matchListQuerySchema,
  matchCreateSchema,
  matchUpdateSchema,
  matchResultUpdateSchema,
  matchResponseSchema,
  matchListSchema,
  type MatchResponse,
  type MatchCreate,
  type MatchUpdate,
  type MatchResultUpdate,
  type MatchListQuery,
  type UserRole,
} from '@uf-esports-hub/shared';
import { requireAuth } from '../../middleware/require-auth.js';
import { canManageTeams } from '../../auth/permissions.js';

export interface MatchIdentity {
  id: string;
  role: UserRole;
}
export type MutationOutcome =
  | { kind: 'ok'; match: MatchResponse }
  | { kind: 'missing' }
  | { kind: 'conflict' };
export type DeleteOutcome = 'deleted' | 'missing' | 'conflict';

export interface MatchStore {
  findIdentity(userId: string): Promise<MatchIdentity | null>;
  list(query: MatchListQuery): Promise<MatchResponse[]>;
  detail(id: string): Promise<MatchResponse | null>;
  /** Owner ID is taken from JWT + server-side role lookup, never the request body. */
  create(ownerId: string, input: MatchCreate): Promise<MatchResponse | null>;
  /** Must atomically check team ownership and saved non-completed status. */
  update(matchId: string, ownerId: string, input: MatchUpdate): Promise<MutationOutcome>;
  /** Must atomically check team ownership and saved non-completed status. */
  delete(matchId: string, ownerId: string): Promise<DeleteOutcome>;
  /** Replace both scores only for an owned scheduled/completed match. */
  putResult(matchId: string, ownerId: string, input: MatchResultUpdate): Promise<MutationOutcome>;
  /** Clearing a scheduled result is idempotent; cancelled matches conflict. */
  clearResult(matchId: string, ownerId: string): Promise<MutationOutcome>;
}
export interface MatchRouteDependencies {
  store: MatchStore;
}
export class MatchConflictError extends Error {}

const requireManager: RequestHandler = (_req, res, next) => {
  const actor = res.locals.matchIdentity as MatchIdentity;
  if (!canManageTeams(actor.role)) {
    res.status(403).json({ message: 'Manager access required.' });
    return;
  }
  next();
};

export function createMatchRouter({ store }: MatchRouteDependencies) {
  const router = Router();
  router.use(requireAuth);
  router.use(async (_req, res, next) => {
    try {
      const userId: string = res.locals.userId;
      const actor = await store.findIdentity(userId);
      if (!actor || actor.id !== userId) {
        res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
        res.status(401).json({ message: 'User no longer exists.' });
        return;
      }
      res.locals.matchIdentity = actor;
      next();
    } catch (error) {
      console.error('Loading match account failed:', error);
      res.status(500).json({ message: 'Unable to load your account right now.' });
    }
  });

  router.get('/', async (req, res) => {
    const query = matchListQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ message: 'Invalid match calendar query.', fieldErrors: query.error.flatten().fieldErrors });
      return;
    }
    try {
      res.json(matchListSchema.parse({ matches: await store.list(query.data) }));
    } catch (error) {
      console.error('Match list failed:', error);
      res.status(500).json({ message: 'Unable to list matches.' });
    }
  });

  router.get('/:id', async (req, res) => {
    const params = matchParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid match ID.' });
      return;
    }
    try {
      const match = await store.detail(params.data.id);
      if (!match) {
        res.status(404).json({ message: 'Match not found.' });
        return;
      }
      res.json(matchResponseSchema.parse(match));
    } catch (error) {
      console.error('Match detail failed:', error);
      res.status(500).json({ message: 'Unable to retrieve match.' });
    }
  });

  router.post('/', requireManager, async (req, res) => {
    const actor = res.locals.matchIdentity as MatchIdentity;
    const input = matchCreateSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ message: 'Invalid match fields.', fieldErrors: input.error.flatten().fieldErrors });
      return;
    }
    try {
      const created = await store.create(actor.id, input.data);
      if (!created) {
        res.status(404).json({ message: 'Team not found.' });
        return;
      }
      const response = matchResponseSchema.parse(created);
      res.location(matchPaths.detail(response.id)).status(201).json(response);
    } catch (error) {
      if (error instanceof MatchConflictError) {
        res.status(409).json({ message: 'Team changed during match creation.' });
        return;
      }
      console.error('Match creation failed:', error);
      res.status(500).json({ message: 'Unable to create match.' });
    }
  });

  router.patch('/:id', requireManager, async (req, res) => {
    const actor = res.locals.matchIdentity as MatchIdentity;
    const params = matchParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid match ID.' });
      return;
    }
    const input = matchUpdateSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ message: 'Invalid match fields.', fieldErrors: input.error.flatten().fieldErrors });
      return;
    }
    try {
      const outcome = await store.update(params.data.id, actor.id, input.data);
      if (outcome.kind === 'missing') {
        res.status(404).json({ message: 'Match not found.' });
        return;
      }
      if (outcome.kind === 'conflict') {
        res.status(409).json({ message: 'Clear the result before changing a completed match.' });
        return;
      }
      res.json(matchResponseSchema.parse(outcome.match));
    } catch (error) {
      console.error('Match update failed:', error);
      res.status(500).json({ message: 'Unable to update match.' });
    }
  });

  router.delete('/:id', requireManager, async (req, res) => {
    const actor = res.locals.matchIdentity as MatchIdentity;
    const params = matchParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid match ID.' });
      return;
    }
    try {
      const outcome = await store.delete(params.data.id, actor.id);
      if (outcome === 'missing') {
        res.status(404).json({ message: 'Match not found.' });
        return;
      }
      if (outcome === 'conflict') {
        res.status(409).json({ message: 'Clear the result before deleting a completed match.' });
        return;
      }
      res.status(204).end();
    } catch (error) {
      console.error('Match deletion failed:', error);
      res.status(500).json({ message: 'Unable to delete match.' });
    }
  });

  router.put('/:id/result', requireManager, async (req, res) => {
    const actor = res.locals.matchIdentity as MatchIdentity;
    const params = matchParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid match ID.' });
      return;
    }
    const input = matchResultUpdateSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ message: 'Invalid match result.', fieldErrors: input.error.flatten().fieldErrors });
      return;
    }
    try {
      const outcome = await store.putResult(params.data.id, actor.id, input.data);
      if (outcome.kind === 'missing') {
        res.status(404).json({ message: 'Match not found.' });
        return;
      }
      if (outcome.kind === 'conflict') {
        res.status(409).json({ message: 'Reactivate the cancelled match before setting its result.' });
        return;
      }
      res.json(matchResponseSchema.parse(outcome.match));
    } catch (error) {
      console.error('Match result update failed:', error);
      res.status(500).json({ message: 'Unable to save match result.' });
    }
  });

  router.delete('/:id/result', requireManager, async (req, res) => {
    const actor = res.locals.matchIdentity as MatchIdentity;
    const params = matchParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid match ID.' });
      return;
    }
    try {
      const outcome = await store.clearResult(params.data.id, actor.id);
      if (outcome.kind === 'missing') {
        res.status(404).json({ message: 'Match not found.' });
        return;
      }
      if (outcome.kind === 'conflict') {
        res.status(409).json({ message: 'Reactivate the cancelled match before clearing its result.' });
        return;
      }
      res.json(matchResponseSchema.parse(outcome.match));
    } catch (error) {
      console.error('Match result clearing failed:', error);
      res.status(500).json({ message: 'Unable to clear match result.' });
    }
  });
  return router;
}
