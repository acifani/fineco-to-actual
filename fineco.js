import { randomBytes, randomInt, randomUUID } from 'node:crypto';

export const requiredEnv = ['FINECO_USER_ID', 'FINECO_PASSWORD'];

const HOME_URL = 'https://it.finecobank.com/';

const BROWSER_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
  'accept-language': 'it',
  'cache-control': 'no-cache',
  pragma: 'no-cache',
  connection: 'keep-alive',
  'sec-fetch-dest': 'empty',
  'sec-fetch-mode': 'cors',
  'sec-fetch-site': 'same-site',
  'sec-ch-ua':
    '"Google Chrome";v="147", "Not.A/Brand";v="8", "Chromium";v="147"',
  'sec-ch-ua-mobile': '?1',
  'sec-ch-ua-platform': '"Android"',
  'sec-gpc': '1',
  origin: new URL(HOME_URL).origin,
  referer: HOME_URL,
};

export async function getFinecoMovements() {
  return getPublicCookies()
    .then(login)
    .then(getMovements)
    .then(filterCardMovements)
    .catch(logErrorAndExit);
}

async function getPublicCookies() {
  const cookies = await fetch(HOME_URL, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      ...BROWSER_HEADERS,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  }).then(extractCookies);

  // Fineco can report invalid credentials when the login POST has no cookies.
  return Object.keys(cookies).length ? cookies : syntheticPublicCookies();
}

async function login(publicCookies) {
  const loginCookies = await fetch(
    'https://public-api.finecobank.com/v1/public/authentications/web/login?sca=true',
    {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...BROWSER_HEADERS,
        accept: 'application/json',
        'content-type': 'application/json',
        cookie: cookieHeader(publicCookies),
      },
      body: JSON.stringify({
        userId: process.env.FINECO_USER_ID,
        password: process.env.FINECO_PASSWORD,
      }),
    },
  )
    .then(ensureOk)
    .then(extractCookies);

  if (!loginCookies.gsessionid) {
    throw new Error('No gsessionid cookie found in login response');
  }

  return { ...publicCookies, ...loginCookies };
}

function extractCookies(res) {
  return Object.fromEntries(
    res.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0].trim())
      .filter(Boolean)
      .map((pair) => {
        const [name, ...value] = pair.split('=');
        return [name, value.join('=')];
      }),
  );
}

function cookieHeader(cookies) {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

function syntheticPublicCookies() {
  const now = Date.now();
  const digits = (count) =>
    Array.from({ length: count }, () => randomInt(0, 10)).join('');

  return {
    finecostat: `${randomUUID()}.${randomBytes(33).toString('base64url')}`,
    XID: `${now}.${digits(4)}`,
    LBM: 'pubsapipr03',
    PORTALSESSIONID: digits(8),
    gdate: now + randomInt(0, 60_000),
    'store-sessionid': randomUUID(),
    finecoLogin: randomUUID(),
  };
}

async function ensureOk(res) {
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.url} failed with status ${res.status}: ${body}`);
  }
  return res;
}

async function getMovements(cookies) {
  const today = Temporal.Now.plainDateISO('Europe/Rome');
  const dateFrom =
    process.env.FINECO_DATE_FROM || today.subtract({ days: 30 }).toString();
  const dateTo = process.env.FINECO_DATE_TO || today.toString();

  console.log(`Import transaction from ${dateFrom} to ${dateTo}`);

  return fetch(
    'https://private-api.finecobank.com/v2/private/accounts-and-cards/movements',
    {
      method: 'POST',
      redirect: 'manual',
      headers: {
        cookie: cookieHeader(cookies),
        'content-type': 'application/json',
        'x-account-index': '0',
        'x-dossier-index': '0',
      },
      body: JSON.stringify({
        dateFrom,
        dateTo,
        offset: 0,
        limit: 999,
        keyword: '',
        type: ['MOVIMENTO_CARTE', 'TRADING'],
      }),
    },
  )
    .then(ensureOk)
    .then((res) => res.json())
    .then((m) => {
      if (!m.movimenti) {
        throw new Error('No movements found in response: ' + JSON.stringify(m));
      }
      return m.movimenti;
    });
}

function filterCardMovements(movements) {
  const cardMovements = movements.filter(
    (m) => m.tipoMovimento === 'MOVIMENTO_CARTE',
  );
  const accountMovements = movements.filter(
    (m) => m.tipoMovimento === 'MOVIMENTO_CONTO',
  );

  console.log(
    `Found ${movements.length} movements, of which ${cardMovements.length} are from card`,
  );

  return { cardMovements, accountMovements };
}

function logErrorAndExit(err) {
  console.error('Error fetching Fineco movements', err);
  process.exit(1);
}
