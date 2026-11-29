import { pathToFileURL } from 'node:url';
import { runTriage } from './run.js';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const triageDir = process.env.SUPPORT_ANALYST_TRIAGE_DIR?.trim() || undefined;
  runTriage(process.argv.slice(2), { env: process.env, triageDir }).then((code) => {
    process.exitCode = code;
  });
}
