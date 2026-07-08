import { config as loadEnv } from 'dotenv';
import path from 'node:path';

// Load private, gitignored env first (real credentials for local dev)
loadEnv({ path: path.resolve(__dirname, '../.env.test.local') });
// Fall back to shared, checked-in defaults (must NOT contain secrets)
loadEnv({ path: path.resolve(__dirname, '../.env.test') });
