import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth/index.js';
import { handleError } from './middleware/error-handler.js';
import { createProfileRouter, profilePaths } from './routes/profile/index.js';
import { profileStore } from './routes/profile/store.js';
import { createTeamRouter } from './routes/teams/index.js';
import { teamStore } from './routes/teams/store.js';
import { createMatchRouter } from './routes/matches/index.js';
import { matchStore } from './routes/matches/store.js';
import { createTournamentRouter } from './routes/tournaments/index.js';
import { tournamentStore } from './routes/tournaments/store.js';
import { matchPaths, teamPaths, tournamentPaths } from '@uf-esports-hub/shared';

export const app = express();

app.disable('x-powered-by');

// Allow our frontend to communicate with the backend
app.use(cors({
  origin: 'http://localhost:5173',
}));

app.use(express.json({ limit: '10kb' }));

// Check if the backend is running
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use(profilePaths.self, createProfileRouter({ store: profileStore }));
app.use(teamPaths.list, createTeamRouter({ store: teamStore }));
app.use(matchPaths.list, createMatchRouter({ store: matchStore }));
app.use(tournamentPaths.list, createTournamentRouter({ store: tournamentStore }));

app.use(handleError);
