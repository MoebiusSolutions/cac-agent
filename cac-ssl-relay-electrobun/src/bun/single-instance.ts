import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, unlinkSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadWindowsKoffi } from "./windows-ffi";

export function instanceDirectory(): string {
  let base: string;
  if (process.platform === "win32") base = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
  else if (process.platform === "darwin") base = join(homedir(), "Library", "Caches");
  else base = process.env.XDG_RUNTIME_DIR || process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  return join(base, "com.moesol.cac.sslrelay", "instance");
}

function allowForeground(pidFile: string): void {
  if (process.platform !== "win32") return;
  try {
    const pid = Number(readFileSync(pidFile, "utf8"));
    if (Number.isInteger(pid) && pid > 0 && pid < 0xffffffff) {
      loadWindowsKoffi().load("user32.dll").func("int __stdcall AllowSetForegroundWindow(uint32_t)")(pid);
    }
  } catch {
    // Foreground permission is best effort. The owner can still restore its window.
  }
}

/** Only the lock holder starts the desktop. Other launches wait for it to acknowledge a reopen. */
export async function runSingleInstance(directory: string, start: () => Promise<() => boolean>): Promise<boolean> {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = new Database(join(directory, "instance.lock"), { create: true });
  const pidFile = join(directory, "owner.pid");
  const request = join(directory, "reopen");
  let watcher: FSWatcher | undefined;
  let requested = false;
  try {
    // SQLite's OS file lock is also released if the application crashes. Keep the lock file in place.
    lock.exec("PRAGMA busy_timeout = 0");
    const deadline = Date.now() + 15000;
    for (;;) {
      try {
        lock.exec("BEGIN IMMEDIATE");
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
      }
      if (requested && !existsSync(request)) {
        lock.close();
        return false;
      }
      if (!requested) {
        allowForeground(pidFile);
        writeFileSync(request, "open", { mode: 0o600 });
        requested = true;
      }
      if (Date.now() >= deadline) throw new Error("The running CAC SSL Relay did not respond to the reopen request.");
      await Bun.sleep(50);
    }

    writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
    const reopen = await start();
    const handleRequest = () => {
      // A quitting owner leaves the request pending so the new launch can take over after exit.
      try {
        if (existsSync(request) && reopen()) unlinkSync(request);
      } catch (error) {
        console.warn("Could not restore the relay window:", error);
      }
    };
    watcher = watch(directory, (_event, file) => {
      if (file === "reopen" || file === null) handleRequest();
    });
    handleRequest(); // Includes launches that arrived while the window was being created.
    process.once("exit", () => {
      watcher?.close();
      lock.close();
    });
    return true;
  } catch (error) {
    watcher?.close();
    lock.close();
    throw error;
  }
}
