import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLegacyCustomerSalesCsv } from './legacy-customer-import.js';

test('parses the legacy spreadsheet headers and quoted commas', () => {
  const rows = parseLegacyCustomerSalesCsv([
    'Customer Name,Location,Mobile Number,Shop,Contact Person Name,Quantiy(Products Purchased),Amount(Total Cost),Amount Paid,Balance,Payment Date',
    '"Amina, Wanjiku","Westlands, Nairobi",0712345678,Sunrise Shop,Peter,12,2400,1000,1400,03/12/2026'
  ].join('\r\n'));

  assert.deepEqual(rows[0], {
    rowNumber: 2,
    name: 'Amina, Wanjiku',
    location: 'Westlands, Nairobi',
    phone: '0712345678',
    shop: 'Sunrise Shop',
    contactPerson: 'Peter',
    quantity: '12',
    total: '2400',
    amountPaid: '1000',
    balance: '1400',
    paymentDate: '03/12/2026'
  });
});

test('rejects CSVs missing required columns', () => {
  assert.throws(() => parseLegacyCustomerSalesCsv('Customer Name,Amount\nAmina,100'), /missing the required "location" column/);
});

test('rejects unclosed quoted fields', () => {
  const csv = 'Customer Name,Location,Quantity,Amount,Amount Paid,Balance,Payment Date\n"Amina,Nairobi,1,100,100,0,2026-12-01';
  assert.throws(() => parseLegacyCustomerSalesCsv(csv), /unclosed quoted field/);
});
