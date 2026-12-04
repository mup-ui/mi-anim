import { execSync } from 'node:child_process';

execSync('npx esbuild tests/test-core.mjs --bundle --platform=node --outfile=/tmp/mianim-test.cjs', { stdio: 'inherit' });
execSync('node /tmp/mianim-test.cjs', { stdio: 'inherit' });
