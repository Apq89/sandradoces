"use strict";

const http = require("node:http");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const ROOT = __dirname;
const ASSET_ROOT = path.join(ROOT, "Sandra marca 2027_1");
const DEFAULT_DATABASE = path.join(ROOT, "data", "sandra.sqlite");
const MAX_BODY_BYTES = 12 * 1024;
const ROOT_FILES = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/script.js", "script.js"],
]);
const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; " +
      "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; " +
      "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
}

function createDatabase(databasePath) {
  if (databasePath !== ":memory:") {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TABLE IF NOT EXISTS contact_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      consented_at TEXT NOT NULL
    )
  `);

  return database;
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new HttpError(415, "Envie os dados no formato JSON.");
  }

  const contentLength = Number(request.headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new HttpError(413, "O pedido é demasiado grande.");
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, "O pedido é demasiado grande.");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "O corpo do pedido não contém JSON válido.");
  }
}

function validateContact(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { errors: { form: "Preencha os campos do formulário." } };
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const errors = {};

  if (name.length < 2 || name.length > 80) {
    errors.name = "O nome deve ter entre 2 e 80 caracteres.";
  }
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  ) {
    errors.email = "Indique um endereço de email válido.";
  }
  if (phone.length > 30 || (phone && !/^[+\d\s().-]+$/.test(phone))) {
    errors.phone = "Indique um número de telefone válido.";
  }
  if (message.length < 10 || message.length > 2000) {
    errors.message = "A mensagem deve ter entre 10 e 2000 caracteres.";
  }
  if (body.consent !== true) {
    errors.consent = "É necessário autorizar o uso dos dados para responder ao pedido.";
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    data: {
      name,
      email,
      phone: phone || null,
      message,
    },
  };
}

function getStaticFile(pathname) {
  const rootFile = ROOT_FILES.get(pathname);
  if (rootFile) {
    return path.join(ROOT, rootFile);
  }

  const assetPrefix = "/Sandra marca 2027_1/";
  if (!pathname.startsWith(assetPrefix)) {
    return null;
  }

  const relativePath = pathname.slice(assetPrefix.length);
  if (
    relativePath.includes("\\") ||
    relativePath.split("/").some((part) => part === "" || part === "." || part === "..") ||
    !/^(Logotipo|Padroes|Selo e icones)\/[\p{L}\p{N} _.-]+\.(svg|png)$/u.test(relativePath)
  ) {
    return null;
  }

  const resolvedPath = path.resolve(ASSET_ROOT, relativePath);
  const relativeToAssets = path.relative(ASSET_ROOT, resolvedPath);
  if (relativeToAssets.startsWith("..") || path.isAbsolute(relativeToAssets)) {
    return null;
  }
  return resolvedPath;
}

async function serveStaticFile(request, response, pathname) {
  const filePath = getStaticFile(pathname);
  if (!filePath) {
    sendJson(response, 404, { error: "Página não encontrada." });
    return;
  }

  let file;
  try {
    file = await fsPromises.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      sendJson(response, 404, { error: "Página não encontrada." });
      return;
    }
    throw error;
  }

  response.writeHead(200, {
    "Content-Type": CONTENT_TYPES.get(path.extname(filePath)) || "application/octet-stream",
    "Content-Length": file.length,
    "Cache-Control": "no-cache",
  });
  response.end(request.method === "HEAD" ? undefined : file);
}

function createApp({ databasePath = DEFAULT_DATABASE } = {}) {
  const database = createDatabase(databasePath);
  const insertContact = database.prepare(`
    INSERT INTO contact_requests (name, email, phone, message, created_at, consented_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const server = http.createServer(async (request, response) => {
    setSecurityHeaders(response);

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    } catch {
      sendJson(response, 400, { error: "O endereço do pedido é inválido." });
      return;
    }

    try {
      if (pathname === "/api/health") {
        if (request.method !== "GET") {
          response.setHeader("Allow", "GET");
          sendJson(response, 405, { error: "Método não permitido." });
          return;
        }
        sendJson(response, 200, { status: "ok" });
        return;
      }

      if (pathname === "/api/contact") {
        if (request.method !== "POST") {
          response.setHeader("Allow", "POST");
          sendJson(response, 405, { error: "Método não permitido." });
          return;
        }

        const body = await readJsonBody(request);
        const result = validateContact(body);
        if (result.errors) {
          sendJson(response, 422, { error: "Verifique os campos do formulário.", fields: result.errors });
          return;
        }

        const timestamp = new Date().toISOString();
        const insertResult = insertContact.run(
          result.data.name,
          result.data.email,
          result.data.phone,
          result.data.message,
          timestamp,
          timestamp,
        );
        sendJson(response, 201, {
          id: Number(insertResult.lastInsertRowid),
          message: "Recebemos o seu pedido. Obrigado!",
        });
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(response, 404, { error: "Rota da API não encontrada." });
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("Allow", "GET, HEAD");
        sendJson(response, 405, { error: "Método não permitido." });
        return;
      }

      await serveStaticFile(request, response, pathname);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      console.error("Erro ao processar o pedido:", error);
      if (!response.headersSent) {
        sendJson(response, 500, { error: "Ocorreu um erro interno. Tente novamente." });
      } else {
        response.destroy(error);
      }
    }
  });

  return { server, database };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  const app = createApp();

  app.server.listen(port, host, () => {
    console.log(`Sandra site/API disponível em http://${host}:${port}`);
  });

  const shutdown = () => {
    app.server.close(() => {
      app.database.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { createApp, validateContact };
