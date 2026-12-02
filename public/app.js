'use strict';

(() => {
  const {tabs, fields, number, pageSize, makeSampleRecords, makeIndex, findPage} = RepairRecords;
  const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), element => [element.id, element]));
  const config = window.repairConfig || {demo: location.protocol === 'file:'};
  window.Telegram?.WebApp?.ready?.();

  let localIndex;
  let listRequest;
  let listTimer;
  let toastTimer;
  let detailRequest = 0;
  let page = 1;
  let staffMode = config.demo;

  function node(tag, content, className) {
    const element = document.createElement(tag);
    if (content !== undefined) element.textContent = content;
    if (className) element.className = className;
    return element;
  }

  async function api(path, signal) {
    const response = await fetch('/api' + path, {
      signal, headers: {Authorization: 'tma ' + (window.Telegram?.WebApp?.initData || '')}
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      throw new Error(result?.error || 'The server returned an unexpected response (HTTP ' + response.status + ').');
    }
    return result;
  }

  function showSearchHint() {
    ui.results.textContent = staffMode
      ? 'Enter a Maintenance ID, product, serial number, or contact number.'
      : 'Enter the full Maintenance ID to check a repair.';
    ui.records.replaceChildren();
    ui.records.setAttribute('aria-busy', 'false');
    ui.pagination.hidden = true;
  }

  function recordCard(record) {
    const button = node('button', undefined, 'case');
    button.type = 'button';
    const title = node('span');
    const identity = record.id ? 'ID ' + record.id : 'No Maintenance ID';
    title.append(node('strong', record.product), node('small', identity + ' · ' + record.category));
    const side = node('span', undefined, 'case-side');
    if (record.count > 1) side.append(node('span', record.count + ' products', 'badge'));
    if (record.received) side.append(node('span', record.received, 'case-date'));
    button.append(title, side);
    button.addEventListener('click', () => openRepair(record.key));
    return button;
  }

  async function loadList() {
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    const query = ui.search.value.trim();
    const category = ui.category.value;
    if (!query && (!staffMode || !category)) {
      showSearchHint();
      return;
    }
    ui.records.setAttribute('aria-busy', 'true');
    if (!ui.records.childElementCount) ui.results.textContent = 'Searching repair cases…';
    try {
      const filters = {query, category, page};
      if (config.demo) localIndex ||= makeIndex(makeSampleRecords());
      const data = config.demo ? findPage(localIndex, filters) :
        await api('/repairs?' + new URLSearchParams(filters), request.signal);
      if (request.signal.aborted) return;
      page = data.page;
      const offset = (page - 1) * pageSize;
      ui.results.textContent = data.total === 1 ? '1 repair case found' : data.total ?
        'Showing ' + number.format(offset + 1) + '–' + number.format(offset + data.items.length) +
        ' of ' + number.format(data.total) + ' cases' : 'No repairs match your search.';
      ui.records.replaceChildren(...data.items.map(recordCard));
      ui.pagination.hidden = data.pages <= 1;
      ui.page.textContent = 'Page ' + page + ' of ' + number.format(data.pages);
      ui.previous.disabled = page <= 1;
      ui.next.disabled = page >= data.pages;
    } catch (error) {
      if (request.signal.aborted) return;
      ui.results.textContent = error.message;
      const retry = node('button', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', loadList);
      ui.records.replaceChildren(retry);
      ui.pagination.hidden = true;
    } finally {
      if (!request.signal.aborted) ui.records.setAttribute('aria-busy', 'false');
    }
  }

  function resetList() {
    clearTimeout(listTimer);
    page = 1;
    loadList();
  }

  ui['repair-search'].addEventListener('submit', event => {
    event.preventDefault();
    resetList();
  });
  ui.search.addEventListener('input', () => {
    clearTimeout(listTimer);
    listRequest?.abort();
    if (staffMode) listTimer = setTimeout(resetList, 220);
    else showSearchHint();
  });
  ui.category.addEventListener('change', resetList);
  async function turnPage(delta) {
    page += delta;
    await loadList();
    ui.results.scrollIntoView({block: 'nearest'});
  }
  ui.previous.addEventListener('click', () => turnPage(-1));
  ui.next.addEventListener('click', () => turnPage(1));
  ui['show-repairs'].addEventListener('click', () => ui.search.focus());

  async function openRepair(key) {
    const request = ++detailRequest;
    try {
      const repair = config.demo ? localIndex.byKey.get(key) : await api('/repairs/' + encodeURIComponent(key));
      if (request !== detailRequest) return;
      ui['case-id'].textContent = (repair.id ? 'Maintenance ID ' + repair.id + ' · ' : '') + repair.category;
      ui.fields.replaceChildren(...repair.items.map(item => {
        const section = node('section', undefined, 'detail-product');
        section.append(node('h3', item.product));
        const list = node('dl', undefined, 'detail-fields');
        if (config.demo || Object.hasOwn(item, 'price')) {
          const price = node('div', undefined, 'repair-price wide');
          price.append(node('dt', 'Repair Price'), node('dd', item.price || 'Not recorded'));
          list.append(price);
        }
        for (const [key, label] of fields) {
          if (['id', 'product', 'price'].includes(key) || !item[key]) continue;
          const value = key === 'check' ? ({TRUE: 'Checked', FALSE: 'Unchecked'}[item[key].toUpperCase()] || item[key]) : item[key];
          const field = node('div', undefined, ['problem', 'solution', 'result', 'update'].includes(key) ? 'wide' : '');
          field.append(node('dt', label), node('dd', value));
          list.append(field);
        }
        section.append(list);
        return section;
      }));
      if (!ui['repair-dialog'].open) ui['repair-dialog'].showModal();
    } catch (error) {
      if (request !== detailRequest) return;
      ui.toast.textContent = error.message;
      ui.toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 4500);
    }
  }

  ui.close.addEventListener('click', () => ui['repair-dialog'].close());
  function setSearchMode() {
    const category = ui.category.value;
    ui.mode.textContent = config.demo ? 'Demo data' : staffMode ? 'Staff access' : 'Public lookup';
    ui['search-description'].textContent = staffMode
      ? 'Search repair records across categories.'
      : 'Check repair status and pickup details.';
    ui.search.placeholder = staffMode ? 'ID, product, serial or phone' : 'Maintenance ID';
    ui.category.replaceChildren(new Option('All categories', ''));
    for (const [, name] of tabs) {
      if (staffMode || name !== 'Internal Products') ui.category.add(new Option(name, name));
    }
    if (category) ui.category.value = category;
    if (!listRequest && !ui.search.value) showSearchHint();
  }
  setSearchMode();
  ui.search.disabled = ui.category.disabled = ui['submit-search'].disabled = false;
  if (!config.demo) {
    // Search is available during the access check. The server authorizes every request.
    api('/access').then(access => {
      if (access.staff === true) {
        staffMode = true;
        setSearchMode();
        if (listRequest) resetList();
      }
    }).catch(() => {});
  }
})();
