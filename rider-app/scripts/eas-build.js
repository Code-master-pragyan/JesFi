const { spawnSync } = require('child_process');
const path = require('path');

const args = process.argv.slice(2);
const easCmd = process.platform === 'win32' ? 'eas.cmd' : 'eas';
const riderRoot = path.resolve(__dirname, '..');

console.log(`[eas-build] Running with EAS_NO_VCS=1 and EAS_PROJECT_ROOT=${riderRoot}`);
console.log(`[eas-build] Command: ${easCmd} build ${args.join(' ')}`);

const result = spawnSync(easCmd, ['build', ...args], {
  cwd: riderRoot,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    EAS_NO_VCS: '1',
    EAS_PROJECT_ROOT: riderRoot,
  },
});

if (result.error) {
  console.error('[eas-build] Failed to start EAS CLI:', result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
