"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("./server");

async function startApp(t) {
  const app = createApp({ databasePath: ":memory:" });
  await new Promise((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen(0, "127.0.0.1", resolve);
  });

  const address = app.server.address();
  t.after(async () => {
    await new Promise((resolve, reject) => {
      app.server.close((error) => (error ? reject(error) : resolve()));
    });
    app.database.close();
  });

  return { app, baseUrl: `http://127.0.0.1:${address.port}` };
}

test("serves the site and reports API health", async (t) => {
  const { baseUrl } = await startApp(t);

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Sandriinha/);
  assert.match(html, /Queijinhos de amêndoa/);
  assert.equal((html.match(/Bancas 140 e 141/g) || []).length, 1);
  assert.equal((html.match(/Avenida 5 de Outubro/g) || []).length, 1);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const brandAsset = await fetch(`${baseUrl}/assets/brand/padrao-arcos.svg`);
  assert.equal(brandAsset.status, 200);
  assert.match(brandAsset.headers.get("content-type"), /image\/svg\+xml/);

  const portrait = await fetch(`${baseUrl}/assets/photos/chef-sandriinha.png`);
  assert.equal(portrait.status, 200);
  assert.match(portrait.headers.get("content-type"), /image\/png/);
});

test("valid contact requests are saved to SQLite", async (t) => {
  const { app, baseUrl } = await startApp(t);
  const response = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Ana Silva",
      email: "ana@example.pt",
      phone: "",
      message: "Gostaria de saber mais sobre os bolos de celebração.",
      consent: true,
    }),
  });

  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /Pedido guardado/);
  const saved = app.database.prepare("SELECT name, email, consented_at FROM contact_requests").get();
  assert.equal(saved.name, "Ana Silva");
  assert.equal(saved.email, "ana@example.pt");
  assert.ok(saved.consented_at);
});

test("rejects invalid contact data and unsupported content types", async (t) => {
  const { baseUrl } = await startApp(t);

  const invalid = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", email: "não-é-email", message: "Olá", consent: false }),
  });
  assert.equal(invalid.status, 422);
  assert.ok((await invalid.json()).fields.consent);

  const unsupported = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "pedido",
  });
  assert.equal(unsupported.status, 415);
});

test("does not expose backend files as static assets", async (t) => {
  const { baseUrl } = await startApp(t);
  const response = await fetch(`${baseUrl}/server.js`);
  assert.equal(response.status, 404);
});
