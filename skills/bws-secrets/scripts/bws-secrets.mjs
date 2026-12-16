#!/usr/bin/env node
// Bitwarden Secrets Manager helper.
// Reads the access token from BWS_ACCESS_TOKEN or ~/.config/bws/access-token,
// exchanges it for a short-lived bearer token, decrypts accessible secrets,
// and never prints the access token.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const SERVER_URL = (process.env.BWS_SERVER_URL || "https://vault.bitwarden.com").replace(/\/+$/, "");
const API_BASE = (process.env.BWS_API_URL || `${SERVER_URL}/api`).replace(/\/+$/, "");
const IDENTITY_URL = process.env.BWS_IDENTITY_URL || `${SERVER_URL}/identity/connect/token`;
const TOKEN_FILE = path.join(os.homedir(), ".config", "bws", "access-token");

function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function readAccessToken() {
  if (process.env.BWS_ACCESS_TOKEN) {
    return process.env.BWS_ACCESS_TOKEN.trim();
  }
  try {
    return fs.readFileSync(TOKEN_FILE, "utf8").trim();
  } catch {
    fail(`Could not read BWS access token from ${TOKEN_FILE}`);
  }
}

function parseEncString(enc) {
  if (typeof enc !== "string" || !enc.startsWith("2.")) {
    throw new Error("Unsupported EncString type");
  }
  const parts = enc.slice(2).split("|");
  if (parts.length !== 3) throw new Error("Malformed EncString");
  return {
    iv: Buffer.from(parts[0], "base64"),
    ct: Buffer.from(parts[1], "base64"),
    mac: Buffer.from(parts[2], "base64"),
  };
}

function decryptEncString(enc, key) {
  const { iv, ct, mac } = parseEncString(enc);
  const expected = crypto.createHmac("sha256", key.mac).update(Buffer.concat([iv, ct])).digest();
  if (mac.length !== expected.length || !crypto.timingSafeEqual(mac, expected)) {
    throw new Error("EncString MAC verification failed");
  }
  const decipher = crypto.createDecipheriv("aes-256-cbc", key.enc, iv);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

function parseToken(raw) {
  const [version, clientId, rest] = raw.split(".");
  if (version !== "0" || !clientId || !rest || !rest.includes(":")) {
    fail("BWS access token format is invalid");
  }
  const [clientSecret, seedB64] = rest.split(":");
  const seed = Buffer.from(seedB64, "base64");
  if (seed.length !== 16) fail("BWS access token seed length is invalid");
  return { clientId, clientSecret, seed };
}

async function getSession() {
  const token = parseToken(readAccessToken());
  const body = new URLSearchParams({
    scope: "api.secrets",
    client_id: token.clientId,
    client_secret: token.clientSecret,
    grant_type: "client_credentials",
  });
  const res = await fetch(IDENTITY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  let data;
  try {
    data = await res.json();
  } catch {
    fail(`Authentication failed with HTTP ${res.status}`);
  }
  if (!res.ok || !data.access_token) {
    fail(`Authentication failed with HTTP ${res.status}`);
  }

  const payload = JSON.parse(Buffer.from(data.access_token.split(".")[1], "base64url").toString("utf8"));
  const organizationId = payload.organization;
  if (!organizationId) fail("Access token does not contain an organization id");

  const tokenKeyRaw = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      token.seed,
      Buffer.from("bitwarden-accesstoken"),
      Buffer.from("sm-access-token"),
      64,
    ),
  );
  const tokenKey = { enc: tokenKeyRaw.subarray(0, 32), mac: tokenKeyRaw.subarray(32) };
  const payloadJson = JSON.parse(decryptEncString(data.encrypted_payload, tokenKey));
  const orgKeyRaw = Buffer.from(payloadJson.encryptionKey, "base64");
  if (orgKeyRaw.length !== 64) fail("Organization encryption key is invalid");
  const orgKey = { enc: orgKeyRaw.subarray(0, 32), mac: orgKeyRaw.subarray(32) };

  return { bearer: data.access_token, organizationId, orgKey };
}

async function apiGet(session, apiPath) {
  const res = await fetch(`${API_BASE}${apiPath}`, {
    headers: { Authorization: `Bearer ${session.bearer}` },
  });
  if (!res.ok) fail(`API request failed with HTTP ${res.status}`);
  return res.json();
}

async function loadSecrets({ includeValues }) {
  const session = await getSession();
  const list = await apiGet(session, `/organizations/${session.organizationId}/secrets`);
  const items = Array.isArray(list.secrets) ? list.secrets : [];
  const out = [];
  for (const item of items) {
    const name = decryptEncString(item.key, session.orgKey);
    if (!includeValues) {
      out.push({ name });
      continue;
    }
    const full = await apiGet(session, `/secrets/${item.id}`);
    const value = decryptEncString(full.value, session.orgKey);
    out.push({ name, value });
  }
  return out;
}

const [, , command, ...args] = process.argv;

if (command === "names") {
  const secrets = await loadSecrets({ includeValues: false });
  for (const secret of secrets) console.log(secret.name);
} else if (command === "get") {
  const requested = args[0];
  if (!requested) fail("Usage: bws-secrets.mjs get <secret-name>");
  const secrets = await loadSecrets({ includeValues: true });
  const found = secrets.find((s) => s.name === requested);
  if (!found) fail(`Secret not found: ${requested}`);
  process.stdout.write(found.value);
} else if (command === "run") {
  const sep = args[0] === "--" ? 1 : 0;
  const cmd = args.slice(sep);
  if (cmd.length === 0) fail("Usage: bws-secrets.mjs run -- <command> [args...]");
  const secrets = await loadSecrets({ includeValues: true });
  const env = { ...process.env };
  for (const secret of secrets) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(secret.name)) {
      env[secret.name] = secret.value;
    }
  }
  const result = spawnSync(cmd[0], cmd.slice(1), { stdio: "inherit", env });
  if (result.error) fail(`Failed to launch command: ${result.error.message}`);
  process.exit(result.status ?? 1);
} else {
  console.log("Usage:");
  console.log("  bws-secrets.mjs names");
  console.log("  bws-secrets.mjs get <secret-name>");
  console.log("  bws-secrets.mjs run -- <command> [args...]");
}
