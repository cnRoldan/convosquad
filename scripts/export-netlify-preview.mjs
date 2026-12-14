import { spawnSync } from 'node:child_process';
import { netlifyPreviewEnvironment } from './netlify-preview-config.mjs';

const env = netlifyPreviewEnvironment(process.env);
const isFixture = env.EXPO_PUBLIC_SUPABASE_URL === 'https://preview.invalid';
console.log(isFixture ? 'Deploy Preview: isolated demo' : 'Deploy Preview: ConvoSquad sign-in enabled');
const build = spawnSync(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'web'], {
  env,
  stdio: 'inherit',
});
if (build.error) throw build.error;
process.exitCode = build.status ?? 1;
