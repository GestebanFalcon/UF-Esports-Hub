import { Router, type ErrorRequestHandler } from 'express';
import {
  tournamentCreateSchema,
  tournamentListQuerySchema,
  tournamentParamsSchema,
  tournamentPaths,
  tournamentUpdateSchema,
  type Tournament,
  type TournamentCreate,
  type TournamentSummary,
  type TournamentUpdate,
  type UserRole,
} from '@uf-esports-hub/shared';
import { requireAuth } from '../../middleware/require-auth.js';

export interface TournamentStore {
  findRole(userId: string): Promise<UserRole | null>;
  list(): Promise<TournamentSummary[]>;
  detail(id: string): Promise<Tournament | null>;
  create(organizerId: string, input: TournamentCreate): Promise<Tournament>;
  update(id: string, organizerId: string, input: TournamentUpdate): Promise<Tournament | null>;
}

class TournamentAccessError extends Error {
  constructor(readonly reason: 'missing-account' | 'manager-required') {
    super(reason);
  }
}

export function requireTournamentAccess(role: UserRole | null, operation: 'read' | 'write') {
  if (role === null) throw new TournamentAccessError('missing-account');
  if (operation === 'write' && role !== 'manager') throw new TournamentAccessError('manager-required');
}

export class TournamentDateRangeError extends Error {}

const handleTournamentError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof TournamentAccessError) {
    if (error.reason === 'missing-account') {
      res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({ message: 'User no longer exists.' });
    } else {
      res.status(403).json({ message: 'Manager access required.' });
    }
    return;
  }
  if (error instanceof TournamentDateRangeError) {
    res.status(400).json({ message: 'Invalid tournament', fieldErrors: { endsAt: ['End must be later than start'] } });
    return;
  }
  next(error);
};

export function createTournamentRouter({ store }: { store: TournamentStore }) {
  const router = Router();
  router.use(requireAuth);
  router.use(async (req, res, next) => {
    const role = await store.findRole(res.locals.userId);
    const write = req.method === 'POST' || req.method === 'PATCH';
    requireTournamentAccess(role, write ? 'write' : 'read');
    next();
  });

  router.param('id', (req, res, next) => {
    const params = tournamentParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid tournament ID.', fieldErrors: params.error.flatten().fieldErrors });
      return;
    }
    next();
  });

  router.get('/', async (req, res) => {
    const query = tournamentListQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ message: 'Invalid tournament list query.' });
      return;
    }
    res.json({ tournaments: await store.list() });
  });

  router.get('/:id', async (req, res) => {
    const tournament = await store.detail(req.params.id);
    if (!tournament) {
      res.status(404).json({ message: 'Tournament not found' });
      return;
    }
    res.json(tournament);
  });

  router.post('/', async (req, res) => {
    const input = tournamentCreateSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ message: 'Invalid tournament', fieldErrors: input.error.flatten().fieldErrors });
      return;
    }
    const tournament = await store.create(res.locals.userId, input.data);
    res.location(tournamentPaths.detail(tournament.id)).status(201).json(tournament);
  });

  router.patch('/:id', async (req, res) => {
    const input = tournamentUpdateSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ message: 'Invalid tournament', fieldErrors: input.error.flatten().fieldErrors });
      return;
    }
    const tournament = await store.update(req.params.id, res.locals.userId, input.data);
    if (!tournament) {
      res.status(404).json({ message: 'Tournament not found' });
      return;
    }
    res.json(tournament);
  });

  router.use(handleTournamentError);
  return router;
}
