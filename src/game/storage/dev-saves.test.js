import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { installTerminalStorage } from "../../tui/storage.js";
import { createSaveMiddleware, localSavePlugin } from "./dev-saves.js";
import { createDiskStorage, openCampaignStorage, projectDataDirectory } from "./disk.js";
import { getStorageAdapter, setStorageAdapter } from "./runtime.js";
import { studyKey, studyLimit } from "./study-v1.js";

/** @typedef {import('node:test').TestContext} TestContext */
/** @typedef {import('node:http').RequestListener} RequestListener */

/** @param {TestContext} t @returns {string} A directory removed even when assertions fail. */
function temporaryDirectory(t) {
  /** @type {string} Isolate the protocol from a developer's real saves. */
  const directory = mkdtempSync(join(tmpdir(), "mq-dev-saves-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** @param {TestContext} t @param {RequestListener} handler Bind an ephemeral loopback test server. */
async function listen(t, handler) {
  /** @type {import('node:http').Server} Real HTTP parsing and socket addressing for the test. */
  const server = createServer(handler);
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  /** @type {import('node:net').AddressInfo} Socket created on the loopback interface above. */
  const address = server.address();
  /** @type {string} Browser's matching host, including the actual port. */
  const authority = `127.0.0.1:${address.port}`;
  return {
    origin: `http://${authority}`,
    /**
     * @param {string} path
     * @param {import('node:http').RequestOptions} [options]
     * @param {string | Buffer[]} [body]
     */
    send(path, options = {}, body) {
      return new Promise((done, fail) => {
        /** @type {import('node:http').ClientRequest} Node HTTP allows testing literal Host headers. */
        const wire = request(`http://${authority}${path}`, options, (res) => {
          res.setEncoding("utf8");
          /** @type {string} Collect the complete protocol response. */
          let text = "";
          res.on("data", (chunk) => {
            text += chunk;
          });
          res.on("end", () => done({ status: res.statusCode, headers: res.headers, text }));
          res.on("error", fail);
        });
        wire.on("error", fail);
        if (Array.isArray(body)) {
          for (const chunk of body) wire.write(chunk);
          wire.end();
        } else {
          wire.end(body);
        }
      });
    },
  };
}

/** @param {string} name @returns {string} A recognizable, whitespace- and Unicode-sensitive record. */
function record(name) {
  return ` {"version":1,"savedAt":1,"summary":{"name":"${name}"},"state":{}}\n`;
}

/** @param {import('node:http').ServerResponse} res Distinguish real protocol responses from fallback routing. */
function missing(res) {
  res.statusCode = 404;
  res.end();
}

/** The network protocol must neither overwrite unseen data nor expose non-slot files. */
test("local save protocol handles exact paths, bounded JSON, authorization and stale writes", async (t) => {
  /** @type {string} Explicit override shared by middleware and the disk adapter. */
  const directory = temporaryDirectory(t);
  /** @type {import('./runtime.js').StorageAdapter} Model terminal reads and writes during the Web session. */
  const disk = createDiskStorage(directory);
  disk.set("mq.settings.v1", '{"difficulty":"hard"}');
  /** Only the API under test handles requests; other paths visibly fall through. */
  const middleware = createSaveMiddleware(directory, directory);
  /** Real requests supply socket metadata from Node rather than trusting input headers. */
  const client = await listen(t, (req, res) => middleware(req, res, () => missing(res)));
  /** @type {string} The exact protocol endpoint. */
  const path = "/__mq/saves";
  /** @type {import('node:http').RequestOptions} Default for valid browser-origin JSON requests. */
  const post = {
    method: "POST",
    headers: { origin: client.origin, "content-type": "application/json" },
  };
  /** @param {string} slot @param {string | null} previous @param {string | null} value */
  const write = (slot, previous, value) =>
    client.send(path, post, JSON.stringify({ slot, previous, value }));

  assert.equal((await client.send(`${path}?raw`, post)).status, 404);
  assert.equal((await client.send(`${path}/1`)).status, 404);
  assert.equal(
    (
      await client.send(path, {
        headers: { host: "example.test", "x-forwarded-host": "localhost" },
      })
    ).status,
    403,
  );
  for (const origin of [
    undefined,
    "null",
    `${client.origin}.evil`,
    "http://localhost",
    "https://127.0.0.1",
  ]) {
    /** @type {import('node:http').RequestOptions} Forwarded information cannot authorize a POST. */
    const options = {
      method: "POST",
      headers: {
        ...post.headers,
        ...(origin === undefined ? {} : { origin }),
        "x-forwarded-proto": "https",
      },
    };
    if (origin === undefined) delete options.headers.origin;
    assert.equal(
      (await client.send(path, options, '{"slot":"1","previous":null,"value":null}')).status,
      403,
    );
  }
  /** The API never opts a cross-origin preflight into CORS. */
  const preflight = await client.send(path, {
    method: "OPTIONS",
    headers: { origin: "https://elsewhere.test" },
  });
  assert.equal(preflight.status, 405);
  assert.equal(preflight.headers.allow, "GET, POST");
  assert.equal(preflight.headers["access-control-allow-origin"], undefined);
  assert.equal(
    (
      await client.send(
        path,
        { method: "POST", headers: { origin: client.origin, "content-type": "text/plain" } },
        "{}",
      )
    ).status,
    415,
  );
  for (const body of [
    "{",
    "null",
    '{"slot":"1","value":null}',
    '{"slot":"1","previous":null,"value":123}',
    '{"slot":"1","previous":null,"value":"\\ud800"}',
  ]) {
    assert.equal((await client.send(path, post, body)).status, 400);
  }
  assert.equal((await write("__proto__", null, "not allowed")).status, 400);
  assert.equal((await write("../mq.settings.v1", null, "not allowed")).status, 400);
  assert.equal(
    (
      await client.send(path, {
        ...post,
        headers: { ...post.headers, "content-length": 16 * 1024 * 1024 },
      })
    ).status,
    413,
  );
  /** Reuse a buffer while testing that chunked uploads are bounded too. */
  const block = Buffer.alloc(1024 * 1024, 32);
  assert.equal(
    (await client.send(path, post, [...Array(8).fill(block), Buffer.from(" ")])).status,
    413,
  );

  /** Only fixed slot keys are visible; settings never leave disk. */
  const empty = await client.send(path);
  assert.equal(empty.status, 200);
  assert.match(empty.headers["content-type"], /^application\/json/);
  assert.equal(empty.headers["cache-control"], "no-store");
  assert.equal(empty.headers["access-control-allow-origin"], undefined);
  assert.deepEqual(JSON.parse(empty.text), { slots: { auto: null, 1: null, 2: null, 3: null } });

  /** @type {string} Exact first Web save. */
  const browser = record("网页旅人");
  /** @type {string} Concurrent change visible only when the next Web request reads the disk. */
  const terminal = record("终端旅人");
  assert.equal((await write("1", null, browser)).status, 204);
  assert.equal(disk.get("mq.save.v1.1"), browser);
  disk.set("mq.save.v1.1", terminal);
  for (const value of [record("无意覆盖"), null]) {
    /** A stale replacement and a stale deletion must each report the same winning value. */
    const conflict = await write("1", browser, value);
    assert.equal(conflict.status, 409);
    assert.deepEqual(JSON.parse(conflict.text), { value: terminal });
  }
  assert.equal(disk.get("mq.save.v1.1"), terminal);
  assert.equal(JSON.parse((await client.send(path)).text).slots["1"], terminal);
  assert.equal((await write("1", terminal, null)).status, 204);
  assert.equal(disk.get("mq.save.v1.1"), null);
  assert.equal(disk.get("mq.settings.v1"), '{"difficulty":"hard"}');
});

/** A terminal and a development server may both have the same profile open for learning. */
test("study updates reject stale writes in both runtimes and bound each UTF-8 record", async (t) => {
  /** Use one explicit data root for both clients, never the player's actual directories. */
  const directory = temporaryDirectory(t);
  /** Restore the original environment before the first asynchronous request. */
  const previousDirectory = process.env.MQ_TUI_DATA_DIR;
  /** The test installs the real terminal adapter only for this session. */
  const original = getStorageAdapter();
  t.after(() => setStorageAdapter(original));
  process.env.MQ_TUI_DATA_DIR = directory;
  try {
    installTerminalStorage();
  } finally {
    if (previousDirectory === undefined) delete process.env.MQ_TUI_DATA_DIR;
    else process.env.MQ_TUI_DATA_DIR = previousDirectory;
  }
  /** Synchronous terminal reads establish the profile baseline. */
  const terminal = getStorageAdapter();
  /** Same loopback protocol used by development Web. */
  const middleware = createSaveMiddleware(directory, directory);
  /** Real requests exercise wire escaping and HTTP status handling. */
  const client = await listen(t, (req, res) => middleware(req, res, () => missing(res)));
  /** @param {string | null} previous @param {string | null} value */
  const write = (previous, value) =>
    client.send(
      "/__mq/saves",
      {
        method: "POST",
        headers: { origin: client.origin, "content-type": "application/json" },
      },
      JSON.stringify({ slot: "study", previous, value }),
    );
  assert.equal((await write(null, "初始词库")).status, 204);
  assert.equal(terminal.get(studyKey), "初始词库");
  terminal.set(studyKey, "终端进度");
  assert.equal((await write("初始词库", null)).status, 409);
  assert.equal(JSON.parse((await client.send("/__mq/saves")).text).slots.study, "终端进度");
  assert.equal((await write("终端进度", "网页进度")).status, 204);
  assert.throws(() => terminal.set(studyKey, "过期答案"), /未覆盖/);
  assert.throws(() => terminal.remove(studyKey), /未覆盖/);

  /** A serialized JSON string at the limit can nearly double in the POST envelope. */
  const escaped = JSON.stringify("\\".repeat(studyLimit / 2 - 1));
  assert.equal((await write("网页进度", escaped)).status, 204);
  assert.equal((await write(escaped, escaped)).status, 204);
  /** Fewer UTF-16 code units than the limit, but too many UTF-8 bytes. */
  const tooLarge = "词".repeat(Math.ceil(studyLimit / 3));
  assert.equal((await write(escaped, tooLarge)).status, 413);
  assert.equal((await write(escaped, null)).status, 204);
});

/** Even if a proxy forwards a loopback Host, a non-loopback peer is not trusted. */
test("local save protocol rejects a non-loopback socket before touching files", async () => {
  /** @type {number | undefined} Captured response status for the deliberately nonlocal socket. */
  let status;
  /** No request body or real file access is necessary to exercise denial. */
  const handle = createSaveMiddleware();
  await handle(
    /** @type {import('node:http').IncomingMessage} */ ({
      url: "/__mq/saves",
      method: "GET",
      headers: { host: "localhost", "x-forwarded-for": "127.0.0.1" },
      socket: { remoteAddress: "192.0.2.1" },
    }),
    /** @type {import('node:http').ServerResponse} */ ({
      setHeader() {},
      /** @type {number} Read back the denial chosen by the handler. */
      set statusCode(value) {
        status = value;
      },
      end() {},
    }),
    () => assert.fail("Denied requests must not fall through"),
  );
  assert.equal(status, 403);
});

/** The first local Web read must complete migration before it can delete an imported terminal slot. */
test("legacy terminal migration fills empty slots once and retains private settings", async (t) => {
  /** @type {string} Both new and legacy paths are isolated from player data. */
  const directory = temporaryDirectory(t);
  /** @type {string} Terminal files from before shared storage was introduced. */
  const legacyDirectory = join(directory, "old");
  /** @type {string} Shared saves as selected by the new runtime. */
  const sharedDirectory = join(directory, "shared");
  /** @type {import('./runtime.js').StorageAdapter} Original terminal adapter, before migration. */
  const old = createDiskStorage(legacyDirectory);
  /** @type {import('./runtime.js').StorageAdapter} Existing shared storage, before the first API request. */
  const shared = createDiskStorage(sharedDirectory);
  /** @type {string} Original terminal record that will fill an empty slot. */
  const original = record("旧存档");
  /** @type {string} Existing shared record that wins over the terminal's old copy. */
  const occupied = record("共享存档");
  old.set("mq.save.v1.auto", original);
  old.set("mq.save.v1.1", original);
  old.set("mq.settings.v1", '{"difficulty":"hard"}');
  old.set("mq.meta.v1", '{"quests":7}');
  shared.set("mq.save.v1.1", occupied);
  /** Starting only the Web adapter must be enough to complete migration. */
  const middleware = createSaveMiddleware(sharedDirectory, legacyDirectory);
  /** The Web API opens the directories using the same migration path as the terminal. */
  const client = await listen(t, (req, res) => middleware(req, res, () => missing(res)));
  assert.deepEqual(JSON.parse((await client.send("/__mq/saves")).text).slots, {
    auto: original,
    1: occupied,
    2: null,
    3: null,
  });
  assert.equal(
    (
      await client.send(
        "/__mq/saves",
        {
          method: "POST",
          headers: { origin: client.origin, "content-type": "application/json" },
        },
        JSON.stringify({ slot: "auto", previous: original, value: null }),
      )
    ).status,
    204,
  );
  old.set("mq.save.v1.2", original);
  /** A later terminal startup must not re-import a deleted slot or a previously absent one. */
  const reopened = openCampaignStorage(sharedDirectory, legacyDirectory);
  assert.deepEqual(reopened.list(), { auto: null, 1: occupied, 2: null, 3: null });
  assert.equal(old.get("mq.save.v1.auto"), original);
  assert.equal(old.get("mq.settings.v1"), '{"difficulty":"hard"}');
  assert.equal(old.get("mq.meta.v1"), '{"quests":7}');
  assert.equal(shared.get("mq.settings.v1"), null);
  assert.equal(shared.get("mq.meta.v1"), null);
});

/** Public-dir requests sometimes bypass Vite's regular deny list. */
test("dev guards cover default and overridden disk directories, including public paths", async (t) => {
  /** @type {string} Treat a temporary directory as Vite's public asset root. */
  const publicDir = temporaryDirectory(t);
  /** @type {string} Actual data directory behind a configured symlink. */
  const actual = join(publicDir, "other");
  /** @type {string} Deliberately put the override inside the public root. */
  const override = join(publicDir, "save [files]");
  createDiskStorage(actual).set("mq.save.v1.1", record("不公开"));
  symlinkSync(actual, override, "junction");
  /** @type {string | undefined} Restore the caller's environment before yielding to other work. */
  const previousDirectory = process.env.MQ_TUI_DATA_DIR;
  process.env.MQ_TUI_DATA_DIR = override;
  /** Plugins capture the same directory for file protection and the API. */
  const plugin = localSavePlugin();
  if (previousDirectory === undefined) delete process.env.MQ_TUI_DATA_DIR;
  else process.env.MQ_TUI_DATA_DIR = previousDirectory;
  plugin.config({}, { isPreview: false });
  /** @type {Array<(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => void>} Early middleware stack. */
  const handlers = [];
  plugin.configureServer({
    config: { root: dirname(projectDataDirectory), publicDir },
    middlewares: { use: (handler) => handlers.push(handler) },
  });
  /** Other requests visibly pass through to the otherwise public asset handler. */
  const client = await listen(t, (req, res) =>
    handlers[0](req, res, () => handlers[1](req, res, () => missing(res))),
  );
  for (const path of [
    "/data/mq.save.v1.1.json",
    "/%64ata/mq.save.v1.1.json?raw",
    "/save%20%5Bfiles%5D/mq.save.v1.1.json",
    "/other/mq.save.v1.1.json",
    `/@fs${encodeURI(override)}/mq.save.v1.1.json`,
    `/@fs${encodeURI(actual)}/mq.save.v1.1.json`,
    `/@fs${encodeURI(projectDataDirectory)}/mq.save.v1.1.json`,
  ]) {
    assert.equal((await client.send(path)).status, 403, path);
  }
  assert.equal((await client.send("/data-elsewhere/mq.save.v1.1.json")).status, 404);
});
