import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fixture = `
  import { runSingleInstance } from ${JSON.stringify(new URL("../src/bun/single-instance.ts", import.meta.url).href)};
  import { appendFileSync, existsSync, readFileSync } from "node:fs";
  import { join } from "node:path";
  const file = name => join(process.env.TEST_INSTANCE_DIR, name);
  const owner = await runSingleInstance(file("instance"), async () => {
    appendFileSync(file("starts"), process.pid + "\\n");
    while (!existsSync(file("ready"))) await Bun.sleep(15);
    return () => {
      if (existsSync(file("quitting")) && readFileSync(file("quitting"), "utf8") === String(process.pid)) return false;
      appendFileSync(file("activations"), process.pid + "\\n");
      return true;
    };
  });
  if (!owner) process.exit(0);
`;
let directory: string;
const processes: Bun.Subprocess[] = [];
function file(name: string) { return join(directory, name); }
function start() {
  const child = Bun.spawn([process.execPath, "-e", fixture], {
    env: { ...process.env, TEST_INSTANCE_DIR: directory }, stderr: "inherit", stdout: "pipe",
  });
  processes.push(child);
  return child;
}
async function waitFor(check: () => boolean) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for the test instance");
    await Bun.sleep(15);
  }
}

beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "relay-instance-")); });
afterEach(async () => {
  for (const child of processes) if (child.exitCode === null) child.kill();
  await Promise.all(processes.splice(0).map(child => child.exited));
  rmSync(directory, { recursive: true, force: true });
});

test("concurrent launches share one desktop, including requests before its window is ready", async () => {
  const launches = [start(), start(), start(), start()];
  await waitFor(() => existsSync(file("starts")) && existsSync(file("instance/reopen")));
  writeFileSync(file("ready"), "");
  const owner = Number(readFileSync(file("starts"), "utf8").trim());
  expect(launches.some(child => child.pid === owner)).toBe(true);
  for (const child of launches) if (child.pid !== owner) expect(await child.exited).toBe(0);
  expect(await start().exited).toBe(0);
  expect(readFileSync(file("starts"), "utf8").trim()).toBe(String(owner));
  const activations = readFileSync(file("activations"), "utf8").trim().split("\n");
  expect(activations.length).toBeGreaterThanOrEqual(2);
  expect(new Set(activations)).toEqual(new Set([String(owner)]));
}, 10000);

test("a relaunch takes ownership if the previous process exits with a reopen pending", async () => {
  writeFileSync(file("ready"), "");
  const first = start();
  await waitFor(() => existsSync(file("starts")));
  writeFileSync(file("quitting"), String(first.pid));
  const next = start();
  await waitFor(() => existsSync(file("instance/reopen")));
  first.kill();
  await first.exited;
  await waitFor(() => existsSync(file("activations")));
  expect(readFileSync(file("starts"), "utf8").trim().split("\n")).toEqual([String(first.pid), String(next.pid)]);
  expect(readFileSync(file("activations"), "utf8").trim()).toBe(String(next.pid));
}, 10000);
