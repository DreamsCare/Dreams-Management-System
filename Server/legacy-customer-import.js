const requiredColumns = {
  name: ['customer name', 'name'],
  location: ['location', 'customer location'],
  phone: ['mobile number', 'mobile', 'phone', 'phone number'],
  shop: ['shop', 'shop name', 'business name'],
  contactPerson: ['contact person name', 'contact person'],
  quantity: ['quantity products purchased', 'quantiy products purchased', 'quantity', 'products purchased'],
  total: ['amount total cost', 'amount', 'total cost', 'total amount'],
  amountPaid: ['amount paid', 'paid'],
  balance: ['balance', 'balance due'],
  paymentDate: ['payment date', 'date']
};

function parseCsv(csv) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (character === '\n' || character === '\r') {
      row.push(cell.trim());
      cell = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
    } else {
      cell += character;
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field');
  row.push(cell.trim());
  if (row.some(value => value !== '')) rows.push(row);
  return rows;
}

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function parseLegacyCustomerSalesCsv(csv) {
  if (typeof csv !== 'string' || !csv.trim()) throw new Error('Choose a non-empty CSV file');
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw new Error('CSV must contain a header row and at least one data row');

  const headers = rows[0].map(normalizeHeader);
  const columns = {};
  for (const [field, aliases] of Object.entries(requiredColumns)) {
    columns[field] = headers.findIndex(header => aliases.includes(header));
    if (columns[field] < 0 && !['phone', 'shop', 'contactPerson'].includes(field)) {
      throw new Error(`CSV is missing the required "${aliases[0]}" column`);
    }
  }

  return rows.slice(1).map((cells, index) => ({
    rowNumber: index + 2,
    name: cells[columns.name] || '',
    location: cells[columns.location] || '',
    phone: columns.phone < 0 ? '' : cells[columns.phone] || '',
    shop: columns.shop < 0 ? '' : cells[columns.shop] || '',
    contactPerson: columns.contactPerson < 0 ? '' : cells[columns.contactPerson] || '',
    quantity: cells[columns.quantity] || '',
    total: cells[columns.total] || '',
    amountPaid: cells[columns.amountPaid] || '',
    balance: cells[columns.balance] || '',
    paymentDate: cells[columns.paymentDate] || ''
  }));
}

export { parseLegacyCustomerSalesCsv };
