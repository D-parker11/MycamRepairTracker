'use strict';

const {createHmac, timingSafeEqual} = require('node:crypto');
const path = require('node:path');
const express = require('express');
const {GoogleAuth} = require('google-auth-library');
const {tabs, groupTab, makeIndex, findPage, findPublicPage, publicRepair} = require('./public/records');

const sheetId = process.env.SHEETS_ID;
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const staff = new Set((process.env.TELEGRAM_STAFF_IDS || '').split(',').map(id => id.trim()).filter(Boolean));
const demo = !sheetId;
if (!demo && !botToken) {
  throw new Error('Set TELEGRAM_BOT_TOKEN to use Google Sheets.');
}
const auth = demo ? null : new GoogleAuth({scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']});
const sheetUrl = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(sheetId);
const tabKey = name => name.trim().toLowerCase().replaceAll('ø', 'o');
const categories = new Map(tabs.flatMap(([tab, category]) =>
  [[tabKey(tab), category], [tabKey(category), category]]));
const app = express();
app.disable('x-powered-by');

function fail(status, message) {
  return Object.assign(new Error(message), {status});
}

function authorizeTelegram(req, res, next) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('tma ')) return next(fail(401, 'Open Repair Tracker from your Telegram bot.'));
  const params = new URLSearchParams(header.slice(4));
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return next(fail(401, 'Reopen the app in Telegram.'));
  params.delete('hash');
  const check = [...params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => key + '=' + value).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const signature = createHmac('sha256', secret).update(check).digest();
  const ageSeconds = Math.floor(Date.now() / 1000) - Number(params.get('auth_date'));
  if (!timingSafeEqual(signature, Buffer.from(hash, 'hex')) || !Number.isFinite(ageSeconds) ||
      ageSeconds < -60 || ageSeconds > 12 * 3600) {
    return next(fail(401, 'Your Telegram session expired. Reopen the app from the bot.'));
  }
  let user;
  try { user = JSON.parse(params.get('user')); } catch {}
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) return next(fail(401, 'Reopen the app in Telegram.'));
  res.locals.staff = staff.has(String(user.id));
  next();
}

app.get('/config.js', (req, res) => {
  res.set('Cache-Control', 'no-store').type('application/javascript')
    .send('window.repairConfig = ' + JSON.stringify({demo}) + ';');
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  return demo ? next(fail(404, 'The repair API is available in Google Sheets mode.')) : authorizeTelegram(req, res, next);
});

app.get('/api/access', (req, res) => res.json({staff: res.locals.staff}));

async function readSheets(suffix, parameters) {
  try {
    const client = await auth.getClient();
    const url = sheetUrl + suffix + '?' + new URLSearchParams(parameters);
    return (await client.request({url, method: 'GET', timeout: 15000, retry: false})).data;
  } catch (error) {
    const status = error.response?.status;
    console.error('Sheets read failed', status || error.code || error.name);
    throw fail(503, status === 429 ? 'Google Sheets is busy. Try again in a moment.' :
      'Google Sheets is temporarily unavailable. Check the connection or try again.');
  }
}

let snapshot;
let refresh;
let expires = 0;

async function loadSnapshot() {
  const data = await readSheets('', {fields: 'sheets(properties(title),merges)'});
  const metadata = new Map((data.sheets || []).map(sheet => [sheet.properties.title, sheet]));
  const selected = [...metadata.keys()]
    .map(tab => [tab, categories.get(tabKey(tab))])
    .filter(([, category]) => category);
  if (!selected.length) throw fail(503, 'No repair tabs were found. Check their names in the setup guide.');
  const params = new URLSearchParams({valueRenderOption: 'FORMATTED_VALUE'});
  for (const [tab] of selected) {
    params.append('ranges', "'" + tab.replaceAll("'", "''") + "'!A2:Q");
  }
  const {valueRanges = []} = await readSheets('/values:batchGet', params);
  try {
    const records = selected.flatMap(([name, category], i) =>
      groupTab(name, category, valueRanges[i]?.values || [], metadata.get(name).merges));
    return makeIndex(records);
  } catch (error) {
    throw fail(503, error.message);
  }
}

function readSnapshot() {
  if (snapshot && Date.now() < expires) return Promise.resolve(snapshot);
  refresh ||= loadSnapshot().then(result => {
    snapshot = result;
    expires = Date.now() + 60000;
    return result;
  }).catch(error => {
    if (snapshot) expires = Date.now() + 15000;
    throw error;
  }).finally(() => { refresh = undefined; });
  if (!snapshot) return refresh;
  refresh.catch(() => {});
  return Promise.resolve(snapshot);
}

app.get('/api/repairs', async (req, res) => {
  const {query, category, page} = req.query;
  const hasQuery = typeof query === 'string' && Boolean(query.trim());
  if (!hasQuery && (!res.locals.staff || !category)) {
    return res.json({items: [], total: 0, page: 1, pages: 1});
  }
  const search = res.locals.staff ? findPage : findPublicPage;
  res.json(search(await readSnapshot(), {query, category, page}));
});
app.get('/api/repairs/:key', async (req, res) => {
  const index = await readSnapshot();
  const record = index.byKey.get(req.params.key);
  const details = res.locals.staff ? record : publicRepair(record);
  if (!details) throw fail(404, 'That repair could not be found.');
  res.json(details);
});
app.all(['/api/repairs', '/api/repairs/:key'], (req, res, next) => {
  res.set('Allow', 'GET, HEAD');
  next(fail(405, 'Repair records are updated in Google Sheets.'));
});

app.use('/api', (req, res, next) => next(fail(404, 'This action was not found.')));
app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status === 500) console.error(error.name);
  res.status(status).json({error: status === 500 ? 'Something went wrong. Try again.' : error.message});
});
app.listen(process.env.PORT || 3000, () => console.log('Repair Tracker started in ' + (demo ? 'demo' : 'staff') + ' mode.'));
