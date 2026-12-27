import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { getFinecoMovements, requiredEnv } from './fineco.js';

const HOME_URL = 'https://it.finecobank.com/';
const LOGIN_URL =
  'https://public-api.finecobank.com/v1/public/authentications/web/login?sca=true';
const MOVEMENTS_URL =
  'https://private-api.finecobank.com/v2/private/accounts-and-cards/movements';

const ENV_KEYS = [
  'FINECO_USER_ID',
  'FINECO_PASSWORD',
  'FINECO_DATE_FROM',
  'FINECO_DATE_TO',
];
let savedEnv;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.FINECO_USER_ID = 'user';
  process.env.FINECO_PASSWORD = 'pass';
  process.env.FINECO_DATE_FROM = '2023-12-01';
  process.env.FINECO_DATE_TO = '2023-12-31';
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

function mockFetch(t, { home = {}, login = {}, movements = [] }) {
  const calls = [];
  const responses = {
    [HOME_URL]: home,
    [LOGIN_URL]: login,
    [MOVEMENTS_URL]: { body: { movimenti: movements } },
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    if (!Object.hasOwn(responses, url)) {
      throw new Error(`Unexpected fetch to ${url}`);
    }
    const { status = 200, setCookies = [], body = {} } = responses[url];
    return {
      url,
      status,
      ok: status >= 200 && status < 300,
      headers: { getSetCookie: () => setCookies },
      text: async () => body,
      json: async () => body,
    };
  });
  return calls;
}

function stubLogsAndExit(t) {
  t.mock.method(console, 'log', () => {});
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args));
  const exitCodes = [];
  t.mock.method(process, 'exit', (code) => exitCodes.push(code));
  return { errors, exitCodes };
}

test('exports keep the existing contract', () => {
  assert.deepEqual(requiredEnv, ['FINECO_USER_ID', 'FINECO_PASSWORD']);
});

test('replays preflight cookies on login and merges session cookies for movements', async (t) => {
  const { errors, exitCodes } = stubLogsAndExit(t);
  const card = { tipoMovimento: 'MOVIMENTO_CARTE', descrizione: 'card' };
  const bank = { tipoMovimento: 'MOVIMENTO_CONTO', descrizione: 'bank' };

  const calls = mockFetch(t, {
    home: { setCookies: ['a=1; Path=/; HttpOnly', 'b=1; Path=/'] },
    login: {
      setCookies: [
        'b=2; Path=/',
        'gsessionid=abc=def; HttpOnly; Path=/',
        'c=3; Path=/',
      ],
    },
    movements: [card, bank],
  });

  const result = await getFinecoMovements();

  assert.equal(calls.length, 3);
  assert.equal(exitCodes.length, 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(result, {
    cardMovements: [card],
    accountMovements: [bank],
  });

  const [preflight, login, movements] = calls;

  assert.equal(preflight.url, HOME_URL);
  assert.equal(preflight.options.method, 'GET');
  assert.equal(preflight.options.redirect, 'manual');
  const preflightHeaders = new Headers(preflight.options.headers);
  assert.equal(
    preflightHeaders.get('accept'),
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  );
  assert.equal(preflightHeaders.get('origin'), 'https://it.finecobank.com');
  assert.equal(preflightHeaders.get('referer'), 'https://it.finecobank.com/');
  assert.match(preflightHeaders.get('user-agent'), /Chrome\/147/);

  assert.equal(login.url, LOGIN_URL);
  assert.equal(login.options.method, 'POST');
  assert.equal(login.options.redirect, 'manual');
  const loginHeaders = new Headers(login.options.headers);
  assert.equal(loginHeaders.get('cookie'), 'a=1; b=1');
  assert.equal(loginHeaders.get('accept'), 'application/json');
  assert.equal(loginHeaders.get('content-type'), 'application/json');
  assert.equal(loginHeaders.get('origin'), 'https://it.finecobank.com');
  assert.equal(loginHeaders.get('referer'), 'https://it.finecobank.com/');
  assert.deepEqual(JSON.parse(login.options.body), {
    userId: 'user',
    password: 'pass',
  });

  assert.equal(movements.url, MOVEMENTS_URL);
  assert.equal(movements.options.method, 'POST');
  assert.equal(movements.options.redirect, 'manual');
  const movementsHeaders = new Headers(movements.options.headers);
  assert.equal(
    movementsHeaders.get('cookie'),
    'a=1; b=2; gsessionid=abc=def; c=3',
  );
  assert.equal(movementsHeaders.get('x-account-index'), '0');
  assert.equal(movementsHeaders.get('x-dossier-index'), '0');
  assert.deepEqual(JSON.parse(movements.options.body), {
    dateFrom: '2023-12-01',
    dateTo: '2023-12-31',
    offset: 0,
    limit: 999,
    keyword: '',
    type: ['MOVIMENTO_CARTE', 'TRADING'],
  });
});

test('mints fresh synthetic public cookies when preflight sets none', async (t) => {
  const { exitCodes } = stubLogsAndExit(t);
  const calls = mockFetch(t, {
    home: { setCookies: [''] },
    login: { setCookies: ['gsessionid=s1; Path=/'] },
  });

  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await getFinecoMovements(), {
      cardMovements: [],
      accountMovements: [],
    });
  }
  assert.deepEqual(exitCodes, []);
  const cookiesFor = (url) =>
    calls
      .filter((call) => call.url === url)
      .map(({ options }) => new Headers(options.headers).get('cookie'));
  const loginCookies = cookiesFor(LOGIN_URL);
  const movementCookies = cookiesFor(MOVEMENTS_URL);
  assert.equal(loginCookies.length, 2);

  const cookies = Object.fromEntries(
    loginCookies[0].split('; ').map((pair) => {
      const index = pair.indexOf('=');
      return [pair.slice(0, index), pair.slice(index + 1)];
    }),
  );
  assert.deepEqual(Object.keys(cookies), [
    'finecostat',
    'XID',
    'LBM',
    'PORTALSESSIONID',
    'gdate',
    'store-sessionid',
    'finecoLogin',
  ]);

  const uuidV4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  assert.match(
    cookies.finecostat,
    new RegExp(`^${uuidV4.source.slice(1, -1)}\\.[A-Za-z0-9_-]{44}$`),
  );
  assert.equal(cookies.LBM, 'pubsapipr03');
  assert.match(cookies.XID, /^\d+\.\d{4}$/);
  assert.match(cookies.PORTALSESSIONID, /^\d{8}$/);
  assert.match(cookies.gdate, /^\d+$/);
  assert.match(cookies['store-sessionid'], uuidV4);
  assert.match(cookies.finecoLogin, uuidV4);

  const xidNow = Number(cookies.XID.split('.')[0]);
  const gdate = Number(cookies.gdate);
  assert.ok(gdate >= xidNow && gdate - xidNow < 60_000);

  assert.equal(movementCookies[0], `${loginCookies[0]}; gsessionid=s1`);
  assert.notEqual(loginCookies[0], loginCookies[1]);
  assert.notEqual(movementCookies[0], movementCookies[1]);
});

test('uses non-empty preflight cookies even when the home request fails', async (t) => {
  const { exitCodes } = stubLogsAndExit(t);
  const calls = mockFetch(t, {
    home: { status: 403, setCookies: ['pre=1; Path=/'] },
    login: { setCookies: ['gsessionid=s1; Path=/'] },
  });

  await getFinecoMovements();
  assert.deepEqual(exitCodes, []);
  assert.equal(calls[1].url, LOGIN_URL);
  assert.equal(new Headers(calls[1].options.headers).get('cookie'), 'pre=1');
});

test('preflight transport failure aborts before login', async (t) => {
  const { errors, exitCodes } = stubLogsAndExit(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    throw new Error('network down');
  });

  assert.equal(await getFinecoMovements(), undefined);
  assert.equal(calls, 1);
  assert.deepEqual(exitCodes, [1]);
  assert.match(errors[0][1].message, /network down/);
});

test('login failure preserves status error and skips movements', async (t) => {
  const { errors, exitCodes } = stubLogsAndExit(t);
  const calls = mockFetch(t, {
    home: { setCookies: ['a=1; Path=/'] },
    login: { status: 401, body: 'bad' },
  });

  assert.equal(await getFinecoMovements(), undefined);
  assert.equal(calls.length, 2);
  assert.deepEqual(exitCodes, [1]);
  assert.equal(
    errors[0][1].message,
    `${LOGIN_URL} failed with status 401: bad`,
  );
});

test('login response without a usable gsessionid aborts before movements', async (t) => {
  const { errors, exitCodes } = stubLogsAndExit(t);
  const calls = mockFetch(t, {
    // Neither the homepage's gsessionid nor an empty one counts as a session.
    home: { setCookies: ['gsessionid=old; Path=/'] },
    login: { setCookies: ['tracking=1; Path=/', 'gsessionid=; Max-Age=0'] },
  });

  assert.equal(await getFinecoMovements(), undefined);
  assert.equal(calls.length, 2);
  assert.deepEqual(exitCodes, [1]);
  assert.equal(
    errors[0][1].message,
    'No gsessionid cookie found in login response',
  );
});
