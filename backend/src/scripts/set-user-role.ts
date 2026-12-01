import 'dotenv/config';
import { parseArgs } from 'node:util';
import { userRoleSchema, userSchema } from '@uf-esports-hub/shared';
import { setUserRole } from '../auth/roles.js';

const { values } = parseArgs({
  options: {
    'user-id': { type: 'string' },
    role: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log('Usage: bun run users:set-role --user-id <UUID> --role <player|manager|admin>');
} else if (process.env.NODE_ENV === 'production') {
  console.error('This command is for development accounts. Use the controlled production role-management workflow.');
  process.exitCode = 1;
} else {
  const id = userSchema.shape.id.safeParse(values['user-id']);
  const role = userRoleSchema.safeParse(values.role);
  if (!id.success || !role.success) {
    console.error('Provide a valid --user-id UUID and --role player, manager, or admin.');
    process.exitCode = 1;
  } else {
    const { db, pool } = await import('../db/index.js');
    try {
      const user = await setUserRole(db, id.data, role.data);
      console.log(`${user.id} (${user.username}): ${user.role}${user.changed ? '' : ' (unchanged)'}`);
    } catch (error) {
      console.error(error instanceof Error && error.message.startsWith('No account exists')
        ? error.message : 'Unable to set the role. Check the database connection and apply migrations first.');
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  }
}
