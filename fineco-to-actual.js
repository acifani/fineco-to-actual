import { addToActual, requiredEnv as actualEnv } from './actual.js';
import { getFinecoMovements, requiredEnv as finecoEnv } from './fineco.js';

// Each entry is either a variable name or a list of alternatives, one of which must be set
const missing = [...finecoEnv, ...actualEnv]
  .map((entry) => [entry].flat())
  .filter((names) => !names.some((name) => process.env[name]));
if (missing.length > 0) {
  const description = missing.map((names) => names.join(' or ')).join(', ');
  console.error(`Missing environment variables: ${description}`);
  process.exit(1);
}

await getFinecoMovements().then(addToActual);
