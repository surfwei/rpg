import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import {
  openCampaignStorage,
  projectDataDirectory,
  sharedDataDirectory,
  terminalDataDirectory,
} from "./disk.js";
import { Store } from "./save-v1.js";
import { studyLimit } from "./study-v1.js";

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */
/** @typedef {import('vite').Plugin} Plugin */

/** This path is reserved only in the local development server. */
const endpoint = "/__mq/saves";
/** Preserve the campaign request limit, including the previous record. */
const maxBodyBytes = 8 * 1024 * 1024;
/** Two serialized profiles can each double in size when JSON escapes quotes and backslashes. */
const maxWireBytes = Math.max(maxBodyBytes, studyLimit * 4 + 128);
/** Decode only real UTF-8 so the wire cannot silently change a save. */
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** @param {Request} req @returns {string | null} Origin derived from the socket and literal Host. */
function localOrigin(req) {
  /** @type {string | undefined} Direct peer address; forwarded headers are not trusted. */
  const address = req.socket.remoteAddress;
  if (address !== "127.0.0.1" && address !== "::1" && address !== "::ffff:127.0.0.1") return null;
  /** @type {string | undefined} Allow only the canonical loopback names, optionally with a port. */
  const host = req.headers.host?.toLowerCase();
  /** @type {RegExpExecArray | null} A loopback name with a legal port, not a URL or domain suffix. */
  const authority = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?$/.exec(host ?? "");
  if (!authority || Number(authority[1]) > 65535) return null;
  /** @type {boolean} In HTTPS mode the actual connection is a TLS socket. */
  const tls = "encrypted" in req.socket && req.socket.encrypted === true;
  return `${tls ? "https" : "http"}://${host}`;
}

/** @param {Response} res @param {number} status @param {object} value JSON endpoint response. */
function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

/** @param {Request} req @returns {Promise<Uint8Array | null>} Null denotes a body over the size limit. */
async function readBody(req) {
  if (Number(req.headers["content-length"]) > maxWireBytes) return null;
  /** @type {Buffer[]} Request chunks are only retained up to the size limit. */
  const chunks = [];
  /** @type {number} Actual bytes received, independent of advertised Content-Length. */
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxWireBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

/** @param {Uint8Array} bytes Decode the bounded envelope before applying the slot-specific limit. */
function decodeBody(bytes) {
  try {
    return JSON.parse(utf8.decode(bytes));
  } catch {
    return undefined;
  }
}

/** @param {unknown} value @returns {value is string | null} A slot value round-trippable in UTF-8. */
function isSlotValue(value) {
  return value === null || (typeof value === "string" && value.isWellFormed());
}

/**
 * Handle only the save protocol, and initialize disk access after an authorized request.
 * @param {string} [directory]
 * @param {string} [legacyDirectory]
 */
export function createSaveMiddleware(
  directory = sharedDataDirectory(),
  legacyDirectory = terminalDataDirectory(),
) {
  /** @type {ReturnType<typeof openCampaignStorage> | undefined} Shared, initialized storage for this server. */
  let saves;
  return async (
    /** @type {Request} */ req,
    /** @type {Response} */ res,
    /** @type {() => void} */ next,
  ) => {
    if (req.url !== endpoint) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    /** @type {string | null} Trust only a direct loopback connection. */
    const origin = localOrigin(req);
    if (!origin || (req.method === "POST" && req.headers.origin !== origin)) {
      sendJson(res, 403, { error: "Local same-origin access required" });
      return;
    }
    try {
      if (req.method === "GET") {
        saves ??= openCampaignStorage(directory, legacyDirectory);
        sendJson(res, 200, { slots: saves.list() });
        return;
      }
      if (req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      if (
        req.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase() !== "application/json"
      ) {
        sendJson(res, 415, { error: "Expected application/json" });
        return;
      }
      /** @type {Uint8Array | null} Don't parse or access files until a complete body is available. */
      const bytes = await readBody(req);
      /** Untrusted envelope; only a study write may use the extra JSON framing allowance. */
      const body = bytes && decodeBody(bytes);
      if (bytes === null || (bytes.length > maxBodyBytes && body?.slot !== "study")) {
        res.setHeader("Connection", "close");
        sendJson(res, 413, { error: "Save request is too large" });
        return;
      }
      if (body === undefined) {
        sendJson(res, 400, { error: "Invalid JSON" });
        return;
      }
      if (
        !body ||
        (body.slot !== "study" && !Store.SLOTS.includes(body.slot)) ||
        !isSlotValue(body.previous) ||
        !isSlotValue(body.value)
      ) {
        sendJson(res, 400, { error: "Invalid slot or slot value" });
        return;
      }
      saves ??= openCampaignStorage(directory, legacyDirectory);
      /** @type {import('./disk.js').SlotWriteResult} Compare against storage, not against the last GET. */
      const result = saves.compareAndSet(body.slot, body.previous, body.value);
      if (!result.ok) {
        if ("tooLarge" in result) sendJson(res, 413, { error: "Study profile is too large" });
        else sendJson(res, 409, { value: result.value });
        return;
      }
      res.statusCode = 204;
      res.end();
    } catch (error) {
      if (!res.destroyed) {
        console.error("Shared save storage is unavailable:", error);
        sendJson(res, 500, { error: "Shared save storage is unavailable" });
      }
    }
  };
}

/** @param {string} path @returns {string} Resolve symlinks even if the last directories don't exist yet. */
function canonicalPath(path) {
  try {
    return realpathSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    /** @type {string} Find the nearest existing ancestor. */
    const parent = dirname(path);
    if (parent === path) return path;
    return join(canonicalPath(parent), basename(path));
  }
}

/** @param {string} path @returns {string} A slash-separated absolute glob matching this folder only. */
function denyPattern(path) {
  return `${path
    .split(sep)
    .join("/")
    .replace(/[*?[\]{}()!+@]/g, "\\$&")}/**`;
}

/** @param {string} url @returns {string | null} Decode a Vite URL before testing filesystem containment. */
function requestPath(url) {
  try {
    return decodeURIComponent(new URL(url, "http://localhost").pathname).replaceAll("\\", "/");
  } catch {
    return null;
  }
}

/** @returns {Plugin} Install the save API and file protections in Vite dev, not preview or builds. */
export function localSavePlugin() {
  /** @type {string} Resolve the override once so the API and guards refer to the same directory. */
  const directory = sharedDataDirectory();
  /** @type {string[]} Block both ordinary paths and the real paths of configured symlinks. */
  let protectedDirectories;
  return {
    name: "medieval-quest-local-saves",
    apply: "serve",
    /** @param {import('vite').UserConfig} config Preserve Vite's default private file patterns. */
    config(config, { isPreview }) {
      if (isPreview) return;
      protectedDirectories = Array.from(
        new Set([
          projectDataDirectory,
          directory,
          canonicalPath(projectDataDirectory),
          canonicalPath(directory),
        ]),
      );
      /** @type {string[]} server.fs.deny replaces, rather than appends to, Vite's defaults. */
      const defaults = [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
      ];
      return {
        server: {
          // Vite registers CORS before configureServer, so it would handle our preflights first.
          cors: false,
          fs: {
            deny: [
              ...(config.server?.fs?.deny ? [] : defaults),
              ...protectedDirectories.map(denyPattern),
            ],
          },
        },
      };
    },
    /** @param {import('vite').ViteDevServer} server Register the checks before public assets. */
    configureServer(server) {
      server.middlewares.use(createSaveMiddleware(directory));
      /** @type {string[]} Vite's deny patterns are case-insensitive, including on macOS and Windows. */
      const roots = protectedDirectories.map((root) => root.toLowerCase());
      /** Canonical roots account for system aliases such as macOS /var. */
      const appRoot = canonicalPath(server.config.root);
      /** Public assets are addressed relative to this separate root. */
      const publicRoot = server.config.publicDir ? canonicalPath(server.config.publicDir) : null;
      /** @param {string} path @returns {boolean} Directory boundaries exclude similarly named siblings. */
      const isProtected = (path) => {
        /** @type {string} Compare case-insensitively once per candidate path. */
        const candidate = path.toLowerCase();
        return roots.some(
          (root) =>
            candidate === root || candidate.startsWith(root.endsWith(sep) ? root : root + sep),
        );
      };
      /** @param {string} path Decoded Vite filesystem request path. */
      function isPrivateFsPath(path) {
        /** Strip the Vite URL prefix while preserving the platform's filesystem root. */
        const file = resolve(path.slice("/@fs".length).replace(/^\/([a-z]:\/)/i, "$1"));
        return isProtected(file) || isProtected(canonicalPath(file));
      }
      server.middlewares.use((req, res, next) => {
        // Public assets bypass Vite's fs.deny; intercept direct URLs for both roots first.
        /** @type {string | null} Normalize path/query forms the Vite file middlewares understand. */
        const path = requestPath(req.url);
        if (path !== null) {
          /** @type {boolean} Direct public/root paths or the explicit Vite filesystem path. */
          const blocked = path.startsWith("/@fs/")
            ? isPrivateFsPath(path)
            : isProtected(resolve(appRoot, `.${path}`)) ||
              (publicRoot !== null && isProtected(resolve(publicRoot, `.${path}`))) ||
              isProtected(resolve(server.config.root, `.${path}`)) ||
              (server.config.publicDir !== "" &&
                isProtected(resolve(server.config.publicDir, `.${path}`)));
          if (blocked) {
            res.setHeader("Cache-Control", "no-store");
            sendJson(res, 403, { error: "Shared save files are private" });
            return;
          }
        }
        next();
      });
    },
  };
}
