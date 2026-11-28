const { spawn } = require('node:child_process');
const path = require('node:path');

const isWin = process.platform === 'win32';
const electronBin = path.resolve(
  __dirname,
  '..',
  'node_modules',
  '.bin',
  isWin ? 'electron.cmd' : 'electron',
);

const child = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  shell: isWin,
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: 'http://localhost:5173',
  },
});

child.on('exit', (code) => process.exit(code ?? 0));
