import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dirname, "../../../deploy/healthcheck.sh");
const options = { skip: process.platform === "win32" ? "needs a Linux shell" : false };

/** Runs the script with stand-ins for every command that touches the server. */
function setup(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "health-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  // Answers per URL come from a list; the last one repeats.
  command("curl", `f="$DIR/outside"; [[ "\${@: -1}" == *localhost* ]] && f="$DIR/inside"
head -1 "$f" | tr -d '\\n'; [ "$(wc -l < "$f")" -gt 1 ] && (tail -n +2 "$f" > "$f.next" && mv "$f.next" "$f"); exit 0`);
  // macOS has no flock. Each test has its own lock file and runs sequentially.
  if (process.platform === "darwin") command("flock", "exit 0");
  command("sleep", "exit 0");
  command("pm2", 'echo "pm2 $1" >> "$DIR/calls"');
  command("systemctl", 'echo "systemctl $*" >> "$DIR/calls"');
  command("node", 'cat > /dev/null; echo "mail: ${@: -1}" >> "$DIR/calls"');
  const state = join(dir, "state");
  return {
    state,
    run(inside: number[], outside: number[]) {
      writeFileSync(join(dir, "inside"), inside.map((c) => `${c}\n`).join(""));
      writeFileSync(join(dir, "outside"), outside.map((c) => `${c}\n`).join(""));
      writeFileSync(join(dir, "calls"), "");
      const result = spawnSync("bash", [script], {
        env: { DIR: dir, PATH: `${dir}:${process.env.PATH}`, WOHNLY_REPO_DIR: dir, WOHNLY_HEALTH_STATE: state },
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      return readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean);
    },
  };
}

test("a healthy or briefly missing API causes no action", options, (t) => {
  const { run, state } = setup(t);
  assert.deepEqual(run([200], [200]), []);
  assert.deepEqual(run([502, 200], [502, 200]), []);
  assert.equal(existsSync(state), false);
});

test("a stopped API is restarted and reported once, then its return", options, (t) => {
  const { run } = setup(t);
  assert.deepEqual(run([0], [502]), ["pm2 restart", "pm2 save", "mail: The API is down"]);
  assert.deepEqual(run([0], [502]), ["pm2 restart", "pm2 save"]);
  assert.deepEqual(run([200], [200]), ["mail: The API is back"]);
  assert.deepEqual(run([200], [200]), []);
});

test("an outside problem never restarts the API and mails twice an hour at most", options, (t) => {
  const { run, state } = setup(t);
  const report = ["systemctl restart caddy", "mail: The API can't be reached from outside"];
  assert.deepEqual(run([200], [0]), report);
  assert.deepEqual(run([200], [0]), []);
  writeFileSync(state, `${Math.floor(Date.now() / 1000) - 1801} open\n`);
  assert.deepEqual(run([200], [0]), report);
});

test("a restart that helps is reported once, and a relapse that lasts is reported at once", options, (t) => {
  const { run, state } = setup(t);
  assert.deepEqual(run([0, 0, 200], [502, 502, 200]), ["pm2 restart", "pm2 save", "mail: The API was down and is running again"]);
  assert.deepEqual(run([200], [200]), []);
  assert.deepEqual(run([0, 0, 200], [502, 502, 200]), ["pm2 restart", "pm2 save"]);
  assert.deepEqual(run([0], [502]), ["pm2 restart", "pm2 save", "mail: The API is down"]);
  assert.deepEqual(run([200], [200]), ["mail: The API is back"]);
  assert.equal(existsSync(state), false);
});
