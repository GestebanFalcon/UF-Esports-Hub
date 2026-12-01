import { Router } from 'express';
import {
  teamCreateSchema,
  teamUpdateSchema,
  teamResponseSchema,
  teamListSchema,
  teamParamsSchema,
  teamPaths,
  type TeamCreate,
  type TeamUpdate,
  type TeamResponse,
  type UserRole,
} from '@uf-esports-hub/shared';
import { requireAuth } from '../../middleware/require-auth.js';
import { canManageTeams } from '../../auth/permissions.js';

export interface VerifiedTeamIdentity {
  id: string;
  role: UserRole;
}

export interface TeamStore {
  /** Look up an existing account and its current role from trusted server data. */
  findIdentity(userId: string): Promise<VerifiedTeamIdentity | null>;
  list(): Promise<TeamResponse[]>;
  detail(id: string): Promise<TeamResponse | null>;
  create(managerId: string, data: TeamCreate): Promise<TeamResponse>;
  update(id: string, managerId: string, data: TeamUpdate): Promise<TeamResponse | null>;
}

export interface TeamRouteDependencies {
  store: TeamStore;
}

export class TeamConflictError extends Error {}

export function createTeamRouter({ store }: TeamRouteDependencies) {
  const router = Router();
  router.use(requireAuth);
  router.use(async (_req, res, next) => {
    try {
      const userId: string = res.locals.userId;
      const identity = await store.findIdentity(userId);
      if (!identity || identity.id !== userId) {
        res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
        res.status(401).json({ message: 'User no longer exists.' });
        return;
      }
      res.locals.teamIdentity = identity;
      next();
    } catch (error) {
      console.error('Loading team account failed:', error);
      res.status(500).json({ message: 'Unable to load your account right now.' });
    }
  });

  router.get('/', async (_req, res) => {
    try {
      res.json(teamListSchema.parse({ teams: await store.list() }));
    } catch (error) {
      console.error('Team list failure:', error);
      res.status(500).json({ message: 'Unable to list teams.' });
    }
  });

  router.get('/:id', async (req, res) => {
    const params = teamParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid team ID.' });
      return;
    }
    try {
      const team = await store.detail(params.data.id);
      if (!team) {
        res.status(404).json({ message: 'Team not found.' });
        return;
      }
      res.json(teamResponseSchema.parse(team));
    } catch (error) {
      console.error('Team detail failure:', error);
      res.status(500).json({ message: 'Unable to retrieve team.' });
    }
  });

  router.post('/', async (req, res) => {
    const identity = res.locals.teamIdentity as VerifiedTeamIdentity;
    if (!canManageTeams(identity.role)) {
      res.status(403).json({ message: 'Manager access required.' });
      return;
    }
    const data = teamCreateSchema.safeParse(req.body);
    if (!data.success) {
      res.status(400).json({ message: 'Invalid team fields.', fieldErrors: data.error.flatten().fieldErrors });
      return;
    }
    try {
      const team = teamResponseSchema.parse(await store.create(identity.id, data.data));
      res.location(teamPaths.detail(team.id)).status(201).json(team);
    } catch (error) {
      if (error instanceof TeamConflictError) {
        res.status(409).json({ message: 'Team conflicts with an existing record.' });
        return;
      }
      console.error('Team creation failure:', error);
      res.status(500).json({ message: 'Unable to create team.' });
    }
  });

  router.patch('/:id', async (req, res) => {
    const identity = res.locals.teamIdentity as VerifiedTeamIdentity;
    if (!canManageTeams(identity.role)) {
      res.status(403).json({ message: 'Manager access required.' });
      return;
    }
    const params = teamParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ message: 'Invalid team ID.' });
      return;
    }
    const data = teamUpdateSchema.safeParse(req.body);
    if (!data.success) {
      res.status(400).json({ message: 'Invalid team fields.', fieldErrors: data.error.flatten().fieldErrors });
      return;
    }
    try {
      const updated = await store.update(params.data.id, identity.id, data.data);
      if (!updated) {
        res.status(404).json({ message: 'Team not found.' });
        return;
      }
      res.json(teamResponseSchema.parse(updated));
    } catch (error) {
      if (error instanceof TeamConflictError) {
        res.status(409).json({ message: 'Team conflicts with an existing record.' });
        return;
      }
      console.error('Team update failure:', error);
      res.status(500).json({ message: 'Unable to update team.' });
    }
  });
  return router;
}
