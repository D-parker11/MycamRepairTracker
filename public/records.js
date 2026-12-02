'use strict';

(() => {
  const tabs = [
    ['General Product', 'General Product'], ['BMD', 'Blackmagic Design'], ['DJI', 'DJI'],
    ['Hollyland', 'Hollyland'], ['RODE', 'RØDE'], ['Lighting', 'Lighting'],
    ['Internal Products', 'Internal Products']
  ];
  const fields = [
    ['id', 'Maintenance ID'], ['received', 'Received Date'], ['purchased', 'Purchased Date'],
    ['product', 'Product'], ['serial', 'Serial Number'], ['phone', 'Contact Number'],
    ['problem', 'Problem'], ['solution', 'Solution'], ['rep', 'Sales Representatives'],
    ['update', 'Received Update'], ['resource', 'Resource'], ['price', 'Price'],
    ['vendorPayment', 'Payment Paid to Vendor'], ['result', 'Result'],
    ['pickup', 'Customer Pickup Date'], ['check', 'Check'], ['status', 'Status']
  ];
  const headerKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const headerAliases = {
    purchased: ['purchasedate'], rep: ['salesrepresentative'],
    resource: ['resoure', 'resouce'], pickup: ['customerpickingupdate', 'customerpickupdate']
  };
  const pageSize = 20;
  const number = new Intl.NumberFormat('en');
  const normalize = value => value.toLowerCase().replaceAll('ø', 'o').normalize('NFKD').replace(/\p{M}/gu, '');
  const digits = value => value.replace(/[^0-9]/g, '');

  function dateKey(value) {
    const date = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value);
    if (date) return [date[3], date[2].padStart(2, '0'), date[1].padStart(2, '0')].join('-');
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  }

  function groupTab(name, category, values, merges = []) {
    const headers = (values[0] || []).map(headerKey);
    const indexes = fields.map(([key, label]) =>
      headers.findIndex(header => header === headerKey(label) || headerAliases[key]?.includes(header)));
    if (indexes[0] === -1 || indexes[3] === -1) {
      throw new Error('Check the Maintenance ID and Product headers in row 2 of ' + name + '.');
    }
    const rows = values.slice(1).map(row => row.map(value => String(value ?? '').trim()));
    // The input starts at sheet row 2. Expand only confirmed single-column vertical merges.
    for (const merge of merges) {
      const {startRowIndex, endRowIndex, startColumnIndex = 0, endColumnIndex} = merge;
      if (startRowIndex < 2 || endColumnIndex !== startColumnIndex + 1) continue;
      const value = rows[startRowIndex - 2]?.[startColumnIndex];
      if (!value) continue;
      for (let i = startRowIndex - 1; i < Math.min(endRowIndex - 2, rows.length); i++) {
        if (!rows[i][startColumnIndex]) rows[i][startColumnIndex] = value;
      }
    }
    const cases = new Map();
    rows.forEach((row, i) => {
      const record = Object.fromEntries(fields.map(([key], index) => [key, row[indexes[index]] || '']));
      if (!record.product) return;
      const key = JSON.stringify([name, record.id || null, record.id ? null : i + 3]);
      if (!cases.has(key)) cases.set(key, {key, category, id: record.id, items: []});
      cases.get(key).items.push(record);
    });
    return Array.from(cases.values());
  }

  function makeSampleRecords() {
    const products = ['Tripod', 'ATEM Mini Pro', 'DJI Mic 2', 'Hollyland LARK M2',
      'RØDE Wireless PRO', 'LED panel', 'Workshop monitor'];
    return Array.from({length: 10000}, (_, i) => {
      const [tab, category] = tabs[i % tabs.length];
      const id = 'DEMO-' + String(10000 - i).padStart(5, '0');
      const day = new Date(Date.UTC(2026, 11, 2 - Math.floor(i / 24))).toISOString().slice(0, 10);
      const row = {
        id, received: day.split('-').reverse().join('.'), purchased: i % 5 ? '' : 'NFU',
        product: products[i % products.length], serial: 'SAMPLE-' + (10000 - i),
        phone: '010 000 ' + String(i % 1000).padStart(3, '0'), problem: 'Intermittent power',
        solution: i % 3 ? '' : 'Checked power supply and cable.', rep: 'Demo staff',
        price: ['0', '', '$35.00'][i % 3],
        result: i % 3 ? '' : 'បានទទួលរួចរាល់', pickup: '', check: i % 3 ? '' : 'TRUE'
      };
      const items = i === 0 ? [row, {...row, product: 'Tripod quick-release plate', serial: 'SAMPLE-PLATE'}] : [row];
      return {key: JSON.stringify([tab, id, null]), category, id, items};
    });
  }

  function makeIndex(records) {
    const rows = records.map(record => {
      const dates = record.items.map(item => dateKey(item.received)).sort();
      return {
        record,
        date: dates.at(-1) || '',
        text: normalize([record.id, ...record.items.flatMap(item => [item.product, item.serial, item.phone])].join(' ')),
        phones: record.items.map(item => digits(item.phone))
      };
    }).sort((a, b) => b.date.localeCompare(a.date) || b.record.id.localeCompare(a.record.id, 'en', {numeric: true}));
    return {rows, byKey: new Map(records.map(record => [record.key, record]))};
  }

  const publicStatuses = new Map([
    ['received', 'Received'],
    ['pending', 'Pending'],
    ['under inspection', 'Under inspection'],
    ['in progress', 'In progress'],
    ['in repair', 'In repair'],
    ['repairing', 'In repair'],
    ['waiting for parts', 'Waiting for parts'],
    ['ready for pickup', 'Ready for pickup'],
    ['ready', 'Ready for pickup'],
    ['complete', 'Complete'],
    ['completed', 'Complete'],
    ['picked up', 'Picked up'],
    ['collected', 'Picked up'],
    ['cancelled', 'Cancelled'],
    ['canceled', 'Cancelled']
  ]);
  const isPublicCase = record => Boolean(record?.id) && record.category !== 'Internal Products';

  function publicRepair(record) {
    if (!isPublicCase(record)) return undefined;
    const {key, id, category} = record;
    return {
      key, id, category,
      items: record.items.map(item => ({
        product: item.product,
        status: publicStatuses.get(normalize(item.status || '')) || 'Contact MYCAM for an update',
        pickup: /^\d{1,2}[./-]\d{1,2}[./-](?:\d{2}|\d{4})$/.test(item.pickup) ||
          /^\d{4}-\d{2}-\d{2}$/.test(item.pickup) ? item.pickup : ''
      }))
    };
  }

  function paginate(matches, page) {
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    const current = Math.max(1, Math.min(pages, Math.trunc(Number(page)) || 1));
    const offset = (current - 1) * pageSize;
    const items = matches.slice(offset, offset + pageSize).map(({key, id, category, items}) =>
      ({key, id, category, product: items[0].product, received: items[0].received, count: items.length}));
    return {items, total: matches.length, page: current, pages};
  }

  function findPublicPage(index, {query, category = '', page = 1}) {
    const id = typeof query === 'string' ? normalize(query.trim()) : '';
    if (!id || id.length > 140) return paginate([], 1);
    return paginate(index.rows
      .filter(({record}) => isPublicCase(record) && normalize(record.id) === id &&
        (!category || record.category === category))
      .map(({record}) => publicRepair(record)), page);
  }

  function findPage(index, {query = '', category = '', page = 1}) {
    const phrase = normalize(String(query).trim().slice(0, 140));
    const phone = /^\+?[\d().\s-]+$/.test(phrase) ? digits(phrase) : '';
    const matches = index.rows.filter(({record, text, phones}) =>
      (!category || record.category === category) &&
      (!phrase || text.includes(phrase) || (phone && phones.some(number => number.includes(phone)))));
    return paginate(matches.map(({record}) => record), page);
  }

  const records = {tabs, fields, pageSize, number, groupTab, makeSampleRecords, makeIndex, findPage, findPublicPage, publicRepair};
  if (typeof module !== 'undefined') module.exports = records;
  else window.RepairRecords = records;
})();
