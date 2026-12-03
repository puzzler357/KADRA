#!/usr/bin/env node
/**
 * kdr-license: the licence server's operations from the console, on the
 * seller's own computer (LICENSING.md 10.3). Same code as the server
 * (license-server/src/service.ts) and the same database format, so moving to
 * the server later means copying one file.
 *
 * One utility and one database for both applications the server sells,
 * KADRA and SALDO (license-server/src/products.ts). Which one a command is
 * about follows from what it is given: a request file by its extension
 * (.kdrreq / .saldoreq), a licence or activation by the licence in the
 * database. Only `keygen` and `license` need --product SALDO (KADRA is the
 * default); elsewhere --product is a check. SALDO's own
 * tools/saldo-license/cli.js forwards here with --product SALDO.
 *
 *   keygen   --kid kdr-2026-1
 *   customer --name "ABC Ltd." [--email ..] [--phone ..] [--contact ..]
 *   license  --customer CUST-000001 --plan ANNUAL [--mode OFFLINE] [--seats 1] [--start 2026-10-01] [--max-version 1.99.99]
 *   issue    --request client.kdrreq [--approve-transfer] [--transfer-from ACT-..] [--override-limit] [--out dir]
 *   release  --proof old-pc.kdrdeact
 *   renew    --license-id KDR-2026-000001 [--paid-on 2027-09-20] [--periods 1]
 *            [--source cash|bank_transfer|card|other] [--amount 1200 --currency TMT] [--receipt №] [--out dir]
 *   revoke   --license-id KDR-2026-000001 --reason "..."
 *   reissue  --activation ACT-.. [--out dir]
 *   clock-reset --activation ACT-.. [--high-water-to 2026-10-01] [--out dir]
 *   inspect  file.kdrlic|.kdrclock|.kdrreq|.kdrdeact
 *   list
 *
 * Signing: --kid K [--key path] with the passphrase in KDR_LICENSE_PASSPHRASE
 * (SALDO: SALDO_LICENSE_PASSPHRASE) or asked for; or --dev for the
 * application's development key, which only its debug builds accept. Keys by
 * default: ~/.kdr-license/keys (SALDO: ~/.saldo-license/keys). keygen for SALDO
 * writes the public half into --keyring (SALDO's src-tauri/license-keys.json)
 * when given, and prints it in any case.
 * Database, for both applications: --db path, default ~/.kdr-license/license.db
 * (with --dev: tools/kdr-license/dev/license.db).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { openDb } from '../../license-server/src/db.ts';
import { LicenseService } from '../../license-server/src/service.ts';
import { openEnvelope, rawPublicKey } from '../../license-server/src/core/envelope.ts';
import { DEFAULT_PRODUCT, PRODUCTS, PRODUCT_CODES, product as productOf } from '../../license-server/src/products.ts';
import { loadDevSigner } from '../../license-server/src/signer.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const HOME = path.join(os.homedir(), '.kdr-license');
/** Where each application's seller keys live; SALDO's stay where its own utility put them. */
const KEYS_DIR = { KADRA: path.join(HOME, 'keys'), SALDO: path.join(os.homedir(), '.saldo-license', 'keys') };
const KEYRING = path.join(REPO, 'src-tauri', 'license-keys.json');
const DEV_KEYRING = path.join(REPO, 'src-tauri', 'license-keys.dev.json');
const ACTOR = `cli:${os.userInfo().username}`;

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg.startsWith('--')) {
      const next = rest[i + 1];
      options[arg.slice(2)] = next === undefined || next.startsWith('--') ? true : rest[++i];
    } else {
      options._.push(arg);
    }
  }
  return { command, options };
}

function need(options, name) {
  const value = options[name];
  if (value === undefined || value === true) throw new Error(`Нужен параметр --${name}`);
  return value;
}

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The application a file belongs to, by any of its extensions; null when the name says nothing. */
function productOfFile(filename) {
  const ext = String(filename ?? '').toLowerCase().split('.').pop();
  return PRODUCT_CODES.find(code => Object.values(PRODUCTS[code].ext).includes(ext)) ?? null;
}

/**
 * Settles which application a command is about. `found` is what the input
 * itself says (a file's extension, the licence in the database); --product,
 * when given, must agree with it.
 */
function resolveProduct(options, found = null) {
  const asked = options.product === undefined || options.product === true ? null : productOf(String(options.product).toUpperCase()).code;
  if (asked && found && asked !== found) throw new Error(`Это ${found}, а указано --product ${asked}`);
  return found ?? asked ?? DEFAULT_PRODUCT;
}

async function passphrase(code = DEFAULT_PRODUCT) {
  const env = `${PRODUCTS[code].env}_LICENSE_PASSPHRASE`;
  if (process.env[env]) return process.env[env];
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Пароль ключа подписи: ');
  rl.close();
  return answer;
}

async function signer(options, code) {
  if (options.dev) return loadDevSigner(code);
  const kid = need(options, 'kid');
  const known = PRODUCTS[code].publicKeys;
  if (!(kid in known)) {
    throw new Error(`kid "${kid}" нет среди ключей ${code} (${Object.keys(known).join(', ')}): `
      + `${code} такие файлы не примет. Если ключ новый, добавьте его в KADRA: license-server/src/products.ts`);
  }
  const file = options.key ?? path.join(KEYS_DIR[code], `${kid}.key`);
  const key = crypto.createPrivateKey({ key: fs.readFileSync(file), passphrase: await passphrase(code) });
  if (rawPublicKey(key) !== known[kid]) throw new Error(`${file} — не тот ключ, что ${code} знает как "${kid}"`);
  return { kid, key };
}

function databaseFile(options) {
  return options.db ?? (options.dev ? path.join(HERE, 'dev', 'license.db') : path.join(HOME, 'license.db'));
}

/**
 * The service over the one database. `product` is whose files it may sign;
 * null when the command issues nothing. A function gets the database first,
 * to find the application by a licence in it.
 */
async function service(options, product = null) {
  const db = openDb(databaseFile(options));
  const code = typeof product === 'function' ? resolveProduct(options, product(db)) : product;
  return new LicenseService(db, code ? { [code]: await signer(options, code) } : null);
}

const productOfLicense = id => db =>
  db.prepare('SELECT product FROM licenses WHERE id = ?').get(id)?.product ?? null;
const productOfActivation = id => db =>
  db.prepare('SELECT l.product FROM activations a JOIN licenses l ON l.id = a.license_id WHERE a.id = ?').get(id)?.product ?? null;

function save(file, options) {
  const dir = options.out ?? '.';
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, file.filename);
  fs.writeFileSync(target, file.content);
  console.log(`${file.kind}: ${target} (ревизия ${file.revision})`);
}

const commands = {
  async keygen(options) {
    const code = resolveProduct(options);
    const kid = need(options, 'kid');
    const dir = options.out ?? KEYS_DIR[code];
    const file = path.join(dir, `${kid}.key`);
    if (fs.existsSync(file)) throw new Error(`${file} уже существует`);
    const secret = await passphrase(code);
    if (secret.length < 12) throw new Error('Пароль ключа — не короче 12 символов');

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: secret }),
      { mode: 0o600 });
    const publicHalf = rawPublicKey(publicKey);
    // KADRA's keyring is in this repository; SALDO's is in SALDO's, given by --keyring.
    const keyringFile = options.keyring && options.keyring !== true ? path.resolve(options.keyring) : code === 'KADRA' ? KEYRING : null;
    if (keyringFile) {
      const keyring = fs.existsSync(keyringFile) ? readJson(keyringFile) : {};
      keyring[kid] = publicHalf;
      fs.writeFileSync(keyringFile, JSON.stringify(keyring, null, 2) + '\n');
      console.log(`Публичный ключ добавлен в ${keyringFile}`);
    } else {
      console.log(`Публичный ключ ${code} (добавьте в src-tauri/license-keys.json приложения): "${kid}": "${publicHalf}"`);
    }
    console.log(`Его же добавьте в KADRA: license-server/src/products.ts (${code}.publicKeys), иначе сервер им не подпишет.`);
    console.log(`Закрытый ключ: ${file}`);
    console.log('Сделайте две резервные копии на отдельных носителях: без этого ключа');
    console.log('нельзя выпускать файлы для уже проданных копий (ТЗ 3.3).');
  },

  async customer(options) {
    const s = await service(options);
    const customer = s.createCustomer({
      name: need(options, 'name'), contact: options.contact, email: options.email, phone: options.phone
    }, ACTOR);
    console.log(`Клиент ${customer.id}: ${customer.name}`);
  },

  async license(options) {
    const s = await service(options);
    const { license, license_key } = s.createLicense({
      product: resolveProduct(options),
      customer_id: need(options, 'customer'),
      plan: need(options, 'plan'),
      activation_mode: options.mode ?? 'OFFLINE',
      seats: Number(options.seats ?? 1),
      edition: options.edition,
      features: options.features ? String(options.features).split(',') : [],
      max_version: options['max-version'] ?? '1.99.99',
      start: options.start ? new Date(options.start).toISOString() : undefined
    }, ACTOR);
    console.log(`Лицензия ${license.id}, оплачено до ${license.paid_until ?? 'бессрочно'}`);
    console.log(`Ключ лицензии (показывается один раз): ${license_key}`);
  },

  async issue(options) {
    const requestFile = options.request ?? options.proof ?? need(options, 'request');
    const request = readJson(requestFile);
    const fromFile = productOfFile(requestFile);
    // Which licence the request names decides whose key signs the answer.
    const s = await service(options, db => {
      const byLicense = request.type === 'ACTIVATE'
        ? PRODUCT_CODES.find(code => String(request.license_key ?? '').trim().toUpperCase().startsWith(`${PRODUCTS[code].prefix}-`)) ?? null
        : productOfLicense(request.license_id ?? '')(db);
      if (fromFile && byLicense && fromFile !== byLicense) return byLicense;  // refused below as WRONG_PRODUCT
      return byLicense ?? fromFile;
    });
    const processOptions = {
      actor: ACTOR,
      product: fromFile ?? (options.product && options.product !== true ? resolveProduct(options) : null),
      approveTransfer: Boolean(options['approve-transfer']),
      transferFrom: options['transfer-from'],
      overrideTransferLimit: Boolean(options['override-limit'])
    };
    const decision = s.inspectRequest(request, processOptions);
    console.log(`${decision.request.type} от ${decision.request.device_name}: ${decision.action ?? '—'}`);
    if (decision.blocked) {
      if (decision.transfer_candidates.length) {
        console.log('Действующие активации (для --transfer-from):');
        for (const a of decision.transfer_candidates) console.log(`  ${a.id}  ${a.device_name}  последняя связь ${a.last_seen}`);
      }
      throw new Error(decision.blocked.message);
    }
    if (decision.needs_approval) throw new Error('Это перенос на другой компьютер: повторите с --approve-transfer');
    const { file } = s.processRequest(request, processOptions);
    if (file) save(file, options);
    else console.log('Место освобождено.');
  },

  async release(options) {
    return commands.issue({ ...options, request: need(options, 'proof') });
  },

  async renew(options) {
    const id = need(options, 'license-id');
    const s = await service(options, productOfLicense(id));
    const { license, files } = s.renewLicense(id, {
      periods: Number(options.periods ?? 1),
      paid_on: options['paid-on'] ? new Date(options['paid-on']).toISOString() : undefined,
      amount: options.amount ? Number(options.amount) : null,
      currency: options.currency ?? null,
      source: options.source ?? 'other',
      external_id: options.receipt ?? null
    }, ACTOR);
    console.log(`Оплачено до ${license.paid_until}`);
    for (const file of files) save(file, options);
  },

  async revoke(options) {
    const s = await service(options);
    const license = s.revokeLicense(need(options, 'license-id'), String(options.reason ?? ''), ACTOR);
    console.log(`Лицензия ${license.id} отозвана. Онлайн-клиенты узнают об этом при ближайшем обновлении;`);
    console.log('офлайн-файлы работают до окончания оплаченного срока (ТЗ 7.3).');
  },

  async reissue(options) {
    const id = need(options, 'activation');
    const s = await service(options, productOfActivation(id));
    save(s.issueLicenseFile(id, ACTOR), options);
  },

  async 'clock-reset'(options) {
    const id = need(options, 'activation');
    const s = await service(options, productOfActivation(id));
    const target = options['high-water-to'] ? new Date(options['high-water-to']).toISOString() : null;
    save(s.issueClockReset(id, target, ACTOR), options);
  },

  async inspect(options) {
    const name = options._[0] ?? need(options, 'file');
    const content = readJson(name);
    if ('device_sig' in content) {
      const { verifyRequest } = await import('../../license-server/src/core/envelope.ts');
      try {
        console.log('Подпись устройства: верна');
        console.log(JSON.stringify(verifyRequest(content), null, 2));
      } catch (error) {
        console.log(`Подпись устройства: НЕВЕРНА (${error.message})`);
      }
      return;
    }
    // Each application has its own "dev" key, so the keys to check against are that application's.
    const code = resolveProduct(options, productOfFile(name));
    const keys = { ...PRODUCTS[code].publicKeys };
    if (code === 'KADRA') for (const file of [KEYRING, DEV_KEYRING]) if (fs.existsSync(file)) Object.assign(keys, readJson(file));
    const { payload, verified } = openEnvelope(content, keys);
    console.log(`${code}. Ключ: ${content.kid}; подпись: ${verified === null ? 'ключ неизвестен' : verified ? 'верна' : 'НЕВЕРНА'}`);
    console.log(JSON.stringify(payload, null, 2));
  },

  async list(options) {
    const s = await service(options);
    const product = options.product && options.product !== true ? resolveProduct(options) : undefined;
    console.table(s.listLicenses({ product }).map(l => ({
      id: l.id, приложение: l.product, клиент: l.customer_name, тариф: l.plan, режим: l.activation_mode,
      места: `${l.seats_used}/${l.seats}`, оплачено_до: l.paid_until ?? 'бессрочно', статус: l.status
    })));
  }
};

const { command, options } = parseArgs(process.argv.slice(2));
const run = commands[command];
if (!run) {
  console.log('Команды: keygen, customer, license, issue, release, renew, revoke, reissue, clock-reset, inspect, list.');
  console.log('Подробности — в начале tools/kdr-license/cli.js.');
  process.exit(command ? 1 : 0);
}
try {
  await run(options);
} catch (error) {
  console.error(`Ошибка: ${error.message}`);
  process.exit(1);
}
