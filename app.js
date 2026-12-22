'use strict';

const $ = (id) => document.getElementById(id);
const historyKey = 'klt-billing-history-v1';
const draftKey = 'klt-billing-draft-v1';
const maxRows = 200;
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const formatMoney = (paise) => rupees.format(paise / 100);
const formatQty = (quantity) => (quantity / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function parseDecimal(value, places, digits) {
  const source = String(value ?? '').trim();
  if (!source) return 0;
  const match = source.match(new RegExp('^(\\d{1,' + digits + '})(?:\\.(\\d{0,' + places + '}))?$'));
  if (!match) return null;
  return Number(match[1]) * 10 ** places + Number((match[2] ?? '').padEnd(places, '0'));
}

function lineValue(quantity, rate) {
  return Number((BigInt(quantity) * BigInt(rate) + 500n) / 1000n);
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function showDate(date) {
  return validDate(date) ? date.split('-').reverse().join('/') : '—';
}

function currentDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', year:'numeric',month:'2-digit',day:'2-digit'})
    .format(new Date()).split('/');
  return parts.reverse().join('-');
}

function weekStart(value) {
  if (!validDate(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function calculate(bill) {
  const entries = bill.rows.map((row) => {
    const quantity = parseDecimal(row.qty, 3, 5);
    const rate = parseDecimal(row.rate, 2, 6);
    const deduction = parseDecimal(row.deduction, 3, 5);
    const amount = lineValue(quantity ?? 0, rate ?? 0);
    const less = lineValue(Math.min(deduction ?? 0, quantity ?? 0), rate ?? 0);
    return { ...row, quantity, rate, deduction, amount, less };
  });
  const original = entries.reduce((sum, row) => sum + row.amount, 0);
  const less = entries.reduce((sum, row) => sum + row.less, 0);
  const paid = parseDecimal(bill.paid, 2, 11);
  return { entries, original, less, total: original - less,
    paid, balance: original - less - (paid ?? 0) };
}

function makeRow(date, name = '', qty = '', rate = '') {
  return { date, name, qty, rate, deduction: '' };
}

const demo = {
  id: null, number: 'KLT-DEMO-001', customer: 'Demo account', date: '2026-11-22', paid: '49000',
  rows: [180, 210, 220, 220, 250, 335].map((quantity, index) =>
    makeRow('2026-11-' + (15 + index), 'Pudhina (Mint)', String(quantity), '35'))
};

let bill = readLocal(draftKey, demo);
if (!bill?.rows?.length) bill = structuredClone(demo);
let dirty = false;

function persistDraft() {
  try { localStorage.setItem(draftKey, JSON.stringify(bill)); } catch { /* Save reports storage errors. */ }
}

function setMessage(value, error = false) {
  $('formMessage').textContent = value;
  $('formMessage').classList.toggle('error', error);
}

function updateTotals() {
  const figures = calculate(bill);
  const present = bill.rows.length;
  $('rowCount').textContent = present + (present === 1 ? ' entry' : ' entries');
  $('add').disabled = present >= maxRows;
  for (const [i, row] of figures.entries.entries()) {
    $('amount-' + i).textContent = row.quantity === null || row.rate === null ? '—' : formatMoney(row.amount);
    $('less-' + i).textContent = row.deduction === null ? '—' : formatMoney(row.less);
    $('deductionLabel-' + i).textContent = [showDate(row.date), row.name.trim() || 'Item ' + (i + 1)].join(' · ');
    const deductionInput = $('deductions').querySelector('[data-index="' + i + '"]');
    deductionInput.setAttribute('aria-invalid', String(row.deduction === null || row.deduction > row.quantity));
  }
  $('original').textContent = formatMoney(figures.original);
  $('less').textContent = formatMoney(figures.less);
  $('final').textContent = formatMoney(figures.total);
  $('paid').setAttribute('aria-invalid', String(figures.paid === null));
  $('balanceLabel').textContent = figures.balance < 0 ? 'Overpayment' : 'Balance to be paid';
  $('balance').textContent = figures.paid === null ? '—' : formatMoney(Math.abs(figures.balance));
}

function renderRows() {
  $('items').innerHTML = bill.rows.map((row, i) => {
    const field = (key, label, options = '') => '<input data-index="' + i + '" data-key="' + key +
      '" aria-label="' + label + ', item ' + (i + 1) + '" value="' + escapeHtml(row[key]) + '" ' + options + '>';
    return '<tr><td>' + field('date', 'Purchase date', 'type="date" required') + '</td><td>' +
      field('name', 'Item name', 'maxlength="64" placeholder="Item name" required') + '</td><td>' +
      field('qty', 'Quantity', 'class="numeric" inputmode="decimal" maxlength="9" placeholder="0" required') +
      '</td><td>' + field('rate', 'Rate in rupees', 'class="numeric" inputmode="decimal" maxlength="9" placeholder="0" required') +
      '</td><td class="amount" id="amount-' + i + '"></td><td><button class="remove" type="button" data-remove="' +
      i + '" aria-label="Remove item ' + (i + 1) + '"' + (bill.rows.length === 1 ? ' disabled' : '') + '>×</button></td></tr>';
  }).join('');
  $('deductions').innerHTML = bill.rows.map((row, i) =>
    '<tr><td id="deductionLabel-' + i + '"></td><td><input class="numeric" inputmode="decimal" maxlength="9" placeholder="0" data-index="' +
    i + '" data-key="deduction" aria-label="Deducted quantity, item ' + (i + 1) + '" value="' +
    escapeHtml(row.deduction) + '"></td><td class="amount" id="less-' + i + '"></td></tr>').join('');
  updateTotals();
}

function renderEditor() {
  $('number').value = bill.number;
  $('customer').value = bill.customer;
  $('billDate').value = bill.date;
  $('paid').value = bill.paid;
  $('deductionsBox').open = bill.rows.some((row) => Number(row.deduction) > 0);
  setMessage('');
  renderRows();
}

function changed() {
  dirty = true;
  setMessage('');
  updateTotals();
  persistDraft();
}

for (const [id, key] of Object.entries({ number: 'number', customer: 'customer', billDate: 'date', paid: 'paid' })) {
  $(id).addEventListener('input', (event) => {
    bill[key] = event.target.value;
    changed();
  });
}

function updateRow(event) {
  const { index, key } = event.target.dataset;
  if (key === undefined) return;
  bill.rows[Number(index)][key] = event.target.value;
  changed();
}

$('items').addEventListener('input', updateRow);
$('deductions').addEventListener('input', updateRow);
$('items').addEventListener('click', (event) => {
  const button = event.target.closest('[data-remove]');
  if (!button || bill.rows.length === 1) return;
  const index = Number(button.dataset.remove);
  bill.rows.splice(index, 1);
  renderRows();
  $('items').querySelector('[data-index="' + Math.min(index, bill.rows.length - 1) + '"][data-key="name"]').focus();
  changed();
});
$('add').addEventListener('click', () => {
  if (bill.rows.length >= maxRows) return;
  bill.rows.push(makeRow(bill.rows.at(-1)?.date || bill.date || currentDate()));
  renderRows();
  $('items').querySelector('[data-index="' + (bill.rows.length - 1) + '"][data-key="name"]').focus();
  changed();
});

function validateBill() {
  if (!$('billForm').reportValidity()) return false;
  if (!bill.number.trim() || !bill.customer.trim() || !validDate(bill.date)) {
    setMessage('Enter a bill number, name, and valid bill date.', true);
    return false;
  }
  const figures = calculate(bill);
  const badRow = figures.entries.findIndex((row) => !validDate(row.date) || !row.name.trim() ||
    row.quantity === null || row.quantity <= 0 || row.rate === null || row.rate <= 0 ||
    row.deduction === null || row.deduction > row.quantity);
  if (badRow >= 0) {
    setMessage('Check item ' + (badRow + 1) + '. Enter a valid date and item, a positive quantity and rate, and a deduction within the purchased quantity.', true);
    return false;
  }
  if (figures.paid === null) {
    setMessage('Enter a valid amount paid with up to two decimal places.', true);
    $('paid').focus();
    return false;
  }
  return true;
}

function records() { return readLocal(historyKey, []); }

$('billForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!validateBill()) return;
  const saved = records();
  if (saved.some((entry) => entry.id !== bill.id && entry.number.toLowerCase() === bill.number.trim().toLowerCase())) {
    setMessage('This bill number already exists. Open it from Bill history or enter a different number.', true);
    return;
  }
  const entry = { ...bill, number: bill.number.trim(), customer: bill.customer.trim(), id: bill.id || crypto.randomUUID() };
  try {
    localStorage.setItem(historyKey, JSON.stringify([entry, ...saved.filter((other) => other.id !== entry.id)]));
  } catch {
    setMessage('The browser could not save this bill. You can still preview or print it.', true);
    return;
  }
  bill = entry;
  dirty = false;
  persistDraft();
  setMessage('Bill saved. You can reopen it from Bill history.');
});

function renderHistory() {
  const saved = records();
  $('empty').hidden = saved.length > 0;
  $('historyTable').hidden = !saved.length;
  $('saved').innerHTML = saved.map((entry) => {
    const totals = calculate(entry);
    return '<tr><td>' + escapeHtml(entry.number) + '</td><td>' + escapeHtml(entry.customer) + '</td><td>' +
      showDate(entry.date) + '</td><td>' + formatMoney(totals.total) + '</td><td>' +
      (totals.balance < 0 ? 'Overpaid ' : '') + formatMoney(Math.abs(totals.balance)) +
      '</td><td><button class="secondary" type="button" data-open="' + escapeHtml(entry.id) +
      '" aria-label="Open bill ' + escapeHtml(entry.number) + '">Open</button></td></tr>';
  }).join('');
}

function summarizeBills(bills) {
  const totals = { net: 0, paid: 0, due: 0, overpaid: 0 };
  const months = new Map();
  const accounts = new Map();
  const items = new Map();
  for (const entry of bills) {
    const figures = calculate(entry);
    totals.net += figures.total;
    totals.paid += figures.paid;
    totals.due += Math.max(figures.balance, 0);
    totals.overpaid += Math.max(-figures.balance, 0);
    const month = entry.date.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + figures.total);
    if (figures.balance > 0) {
      const name = entry.customer.trim();
      const key = name.toLocaleLowerCase('en-IN');
      const account = accounts.get(key) ?? { name, count: 0, due: 0 };
      account.count++;
      account.due += figures.balance;
      accounts.set(key, account);
    }
    for (const row of figures.entries) {
      const name = row.name.trim();
      const key = name.toLocaleLowerCase('en-IN');
      const item = items.get(key) ?? { name, quantity: 0, net: 0 };
      item.quantity += row.quantity - row.deduction;
      item.net += row.amount - row.less;
      items.set(key, item);
    }
  }
  return { totals, months, accounts, items };
}

const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function renderAnalytics() {
  const all = records();
  const from = $('reportFrom').value;
  const to = $('reportTo').value;
  const invalid = Boolean(from && to && from > to);
  const selected = invalid ? [] : all.filter((entry) =>
    (!from || entry.date >= from) && (!to || entry.date <= to));
  $('reportTo').setAttribute('aria-invalid', String(invalid));
  $('reportCount').textContent = invalid ? 'Enter an end date on or after the start date.' :
    selected.length + (selected.length === 1 ? ' saved bill' : ' saved bills');
  $('reportEmpty').hidden = Boolean(invalid || selected.length);
  $('reportData').hidden = !selected.length;
  if (!selected.length) {
    $('reportEmpty').textContent = all.length ? 'No saved bills match these dates.' :
      'Save a bill in the Bill editor to see its analytics here.';
    return;
  }
  const { totals, months, accounts, items } = summarizeBills(selected);
  $('reportNet').textContent = formatMoney(totals.net);
  $('reportPaid').textContent = formatMoney(totals.paid);
  $('reportDue').textContent = formatMoney(totals.due);
  $('reportOverpaid').textContent = formatMoney(totals.overpaid);
  const scale = [...months.values()].reduce((maximum, value) => Math.max(maximum, value), 1);
  $('reportMonths').innerHTML = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, net]) =>
    '<li><span>' + monthLabel.format(new Date(month + '-01T00:00:00Z')) +
    '</span><span class="bar-track" aria-hidden="true"><span style="width:' + (net / scale * 100) +
    '%"></span></span><strong>' + formatMoney(net) + '</strong></li>').join('');
  $('reportAccountsTable').hidden = !accounts.size;
  $('reportNoDue').hidden = Boolean(accounts.size);
  $('reportAccounts').innerHTML = [...accounts.values()].sort((a, b) => b.due - a.due || a.name.localeCompare(b.name))
    .map(({ name, count, due }) => '<tr><td>' + escapeHtml(name) + '</td><td>' + count +
      '</td><td>' + formatMoney(due) + '</td></tr>').join('');
  $('reportItems').innerHTML = [...items.values()].sort((a, b) => b.net - a.net || a.name.localeCompare(b.name))
    .map(({ name, quantity, net }) => '<tr><td>' + escapeHtml(name) + '</td><td>' + formatQty(quantity) +
      '</td><td>' + formatMoney(net) + '</td></tr>').join('');
}

function showSection() {
  const history = location.hash === '#history';
  const analytics = location.hash === '#analytics';
  $('history').hidden = !history;
  $('analytics').hidden = !analytics;
  $('editor').hidden = history || analytics;
  $('historyTab').setAttribute('aria-current', history ? 'page' : 'false');
  $('analyticsTab').setAttribute('aria-current', analytics ? 'page' : 'false');
  $('billTab').setAttribute('aria-current', history || analytics ? 'false' : 'page');
  if (history) renderHistory();
  if (analytics) renderAnalytics();
}

function canSwitchBill() {
  return !dirty || window.confirm('Discard unsaved edits to this bill?');
}

function startNewBill() {
  if (!canSwitchBill()) return;
  const used = new Set(records().map((entry) => entry.number.toUpperCase()));
  let sequence = 1;
  while (used.has('KLT-' + String(sequence).padStart(3, '0'))) sequence++;
  bill = { id: null, number: 'KLT-' + String(sequence).padStart(3, '0'), customer: '',
    date: currentDate(), paid: '', rows: [makeRow(currentDate())] };
  dirty = false;
  renderEditor();
  persistDraft();
  location.hash = 'new-bill';
  showSection();
  $('customer').focus();
}

$('startNew').addEventListener('click', startNewBill);
$('newFromHistory').addEventListener('click', startNewBill);
$('saved').addEventListener('click', (event) => {
  const button = event.target.closest('[data-open]');
  if (!button || !canSwitchBill()) return;
  const saved = records().find((record) => record.id === button.dataset.open);
  if (!saved) return;
  bill = saved;
  dirty = false;
  renderEditor();
  persistDraft();
  location.hash = 'new-bill';
  showSection();
  $('number').focus();
});

function numberWords(value) {
  const units = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  if (value < 20) return units[value];
  if (value < 100) return tens[Math.floor(value / 10)] + (value % 10 ? '-' + units[value % 10] : '');
  const [size, label] = [[10000000, 'crore'], [100000, 'lakh'], [1000, 'thousand'], [100, 'hundred']]
    .find(([limit]) => value >= limit);
  return numberWords(Math.floor(value / size)) + ' ' + label + (value % size ? ' ' + numberWords(value % size) : '');
}

function paymentWords(paise) {
  const whole = Math.floor(paise / 100);
  const fraction = paise % 100;
  const result = numberWords(whole) + (whole === 1 ? ' rupee' : ' rupees') +
    (fraction ? ' and ' + numberWords(fraction) + ' paise' : '') + ' only';
  return result.charAt(0).toUpperCase() + result.slice(1);
}

function addReceiptRows(table, entries) {
  const weeks = new Map();
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const start = weekStart(entry.date);
    if (!weeks.has(start)) weeks.set(start, []);
    weeks.get(start).push(entry);
  }
  let rowNumber = 1;
  for (const [start, rows] of weeks) {
    const body = table.createTBody();
    const sums = { quantity: 0, deduction: 0, amount: 0, less: 0 };
    for (const entry of rows) {
      const row = body.insertRow();
      for (const value of [rowNumber++, showDate(entry.date), entry.name, formatQty(entry.quantity),
        formatMoney(entry.rate), formatMoney(entry.amount)]) row.insertCell().textContent = value;
      for (const key of Object.keys(sums)) sums[key] += entry[key];
    }
    if (weeks.size > 1 || sums.deduction) {
      const summary = body.insertRow();
      summary.className = 'week';
      const cell = summary.insertCell();
      cell.colSpan = 6;
      cell.textContent = 'Week of ' + showDate(start) + ' · Original ' + formatQty(sums.quantity) + ' / ' +
        formatMoney(sums.amount) + ' · Less ' + formatQty(sums.deduction) + ' / ' + formatMoney(sums.less) +
        ' · Final ' + formatQty(sums.quantity - sums.deduction) + ' / ' + formatMoney(sums.amount - sums.less);
    }
  }
}

function previewBill() {
  if (!validateBill()) return;
  const figures = calculate(bill);
  const receipt = $('receipt').content.cloneNode(true);
  receipt.querySelector('.receipt-meta').innerHTML =
    '<span><strong>Bill No.</strong> ' + escapeHtml(bill.number.trim()) + '</span><span><strong>Name</strong> ' +
    escapeHtml(bill.customer.trim()) + '</span><span><strong>Date</strong> ' + showDate(bill.date) + '</span>';
  addReceiptRows(receipt.querySelector('table'), figures.entries);
  const rows = [['Original Total', figures.original], ['Less', figures.less], ['Final Total', figures.total],
    ['Amount Paid', figures.paid], [figures.balance < 0 ? 'Overpayment' : 'Balance to Be Paid', Math.abs(figures.balance)]];
  receipt.querySelector('.receipt-totals').innerHTML = rows.map(([label, amount], index) =>
    '<div' + (index === rows.length - 1 ? ' class="due"' : '') + '><dt>' + label + '</dt><dd>' +
    formatMoney(amount) + '</dd></div>').join('');
  receipt.querySelector('.paid-words').textContent = 'Paid in words: ' + paymentWords(figures.paid);
  $('challan').replaceChildren(receipt);
  $('preview').showModal();
}

$('previewButton').addEventListener('click', previewBill);
$('closePreview').addEventListener('click', () => $('preview').close());
$('print').addEventListener('click', () => window.print());
$('analyticsFilters').addEventListener('input', renderAnalytics);
$('analyticsFilters').addEventListener('reset', (event) => {
  event.preventDefault();
  $('reportFrom').value = '';
  $('reportTo').value = '';
  renderAnalytics();
});
$('analyticsFilters').addEventListener('submit', (event) => event.preventDefault());
window.addEventListener('hashchange', showSection);
window.addEventListener('storage', (event) => {
  if (event.key !== historyKey && event.key !== null) return;
  if (!$('history').hidden) renderHistory();
  if (!$('analytics').hidden) renderAnalytics();
});
renderEditor();
showSection();
