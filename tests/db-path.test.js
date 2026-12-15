// The default database file after the rename to Music: data/music.sqlite,
// unless only the pre-rename data/marusic.sqlite exists, which is then used
// where it is (never moved, so an older image still finds it on rollback).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defaultDbPath } from "../lib/config.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "music-dbpath-test-"));

test("fresh install: data/music.sqlite", () => {
  const dir = tmp();
  assert.equal(defaultDbPath(dir), path.join(dir, "music.sqlite"));
});

test("pre-rename install: keeps data/marusic.sqlite in place", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "marusic.sqlite"), "");
  assert.equal(defaultDbPath(dir), path.join(dir, "marusic.sqlite"));
  assert.ok(fs.existsSync(path.join(dir, "marusic.sqlite")), "old file not moved");
  assert.ok(!fs.existsSync(path.join(dir, "music.sqlite")), "no new file created");
});

test("both present: data/music.sqlite wins", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "marusic.sqlite"), "");
  fs.writeFileSync(path.join(dir, "music.sqlite"), "");
  assert.equal(defaultDbPath(dir), path.join(dir, "music.sqlite"));
});

// End to end through lib/db.js: a library written to the old file is read
// back with DB_PATH unset. Runs in a child process against a copy of lib/ so
// the repo's own data/ directory is never touched.
test("lib/db.js opens an existing data/marusic.sqlite and keeps its data", () => {
  const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const root = tmp();
  fs.cpSync(path.join(repo, "lib"), path.join(root, "lib"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ type: "module" }));
  fs.mkdirSync(path.join(root, "data"));

  const run = (code) => {
    const env = { ...process.env };
    delete env.DB_PATH;
    delete env.NODE_ENV;
    return execFileSync(process.execPath, ["--experimental-sqlite", "--no-warnings", "--input-type=module", "-e", code], {
      cwd: root, env, encoding: "utf8",
    }).trim();
  };
  // Seed the old file directly, the way a pre-rename install left it.
  run(`import { DatabaseSync } from "node:sqlite";
       const d = new DatabaseSync("data/marusic.sqlite");
       d.exec("CREATE TABLE marker (v TEXT); INSERT INTO marker VALUES ('kept')");
       d.close();`);
  const out = run(`const db = await import("./lib/db.js");
       const { DatabaseSync } = await import("node:sqlite");
       const d = new DatabaseSync("data/marusic.sqlite");
       const users = d.prepare("SELECT name FROM sqlite_master WHERE name = 'users'").get();
       console.log(d.prepare("SELECT v FROM marker").get().v + " " + (users ? "schema" : "none"));`);
  // "schema": lib/db.js created its tables in the old file, so it opened it.
  assert.equal(out.split(/\r?\n/).pop(), "kept schema");
  assert.ok(!fs.existsSync(path.join(root, "data", "music.sqlite")), "no data/music.sqlite created");
  assert.deepEqual(fs.readdirSync(path.join(root, "data")).filter((f) => f.endsWith(".sqlite")), ["marusic.sqlite"]);
});
