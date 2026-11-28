import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Checks whether any of the given Windows executable names (e.g. "msedge.exe") are running.
 */
export async function isAnyProcessRunning(processNames: string[]): Promise<boolean> {
  if (process.platform !== 'win32' || processNames.length === 0) {
    return false;
  }

  for (const proc of processNames) {
    try {
      const { stdout } = await execFileAsync('tasklist', ['/FI', `IMAGENAME eq ${proc}`, '/NH'], {
        windowsHide: true,
        timeout: 5000,
      });
      if (stdout.toLowerCase().includes(proc.toLowerCase())) {
        return true;
      }
    } catch {
      // Ignore transient tasklist errors
    }
  }
  return false;
}

/**
 * Gracefully attempts to close browser processes on Windows, then force-closes if still running.
 */
export async function closeProcesses(processNames: string[]): Promise<boolean> {
  if (process.platform !== 'win32' || processNames.length === 0) {
    return true;
  }

  for (const proc of processNames) {
    try {
      await execFileAsync('taskkill', ['/IM', proc, '/T'], {
        windowsHide: true,
        timeout: 5000,
      });
    } catch {
      // Process may not be running or may resist graceful close
    }
  }

  await waitUntilStopped(processNames, 2000);

  if (await isAnyProcessRunning(processNames)) {
    for (const proc of processNames) {
      try {
        await execFileAsync('taskkill', ['/IM', proc, '/F', '/T'], {
          windowsHide: true,
          timeout: 5000,
        });
      } catch {
        // Ignore if already exited
      }
    }
    await waitUntilStopped(processNames, 3000);
  }

  // Brief extra pause so Windows releases lingering SQLite file locks
  await delay(500);
  return !(await isAnyProcessRunning(processNames));
}

async function waitUntilStopped(processNames: string[], maxMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (!(await isAnyProcessRunning(processNames))) return;
    await delay(300);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
