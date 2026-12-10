import test from 'node:test';
import assert from 'node:assert/strict';
import { orderCreditValidationError, outstandingCustomerCredit } from './order-credit.js';

test('counts existing customer sale and order balances but excludes cancelled and current orders', () => {
  const sales = [
    { customerId: 'customer-1', balanceDue: 120 },
    { customerId: 'customer-2', balanceDue: 900 }
  ];
  const orders = [
    { id: 'existing', customerId: 'customer-1', total: 250, amount_paid: 50, status: 'Completed' },
    { id: 'current', customerId: 'customer-1', total: 300, amount_paid: 0, status: 'Ready for collection' },
    { id: 'cancelled', customerId: 'customer-1', total: 600, amount_paid: 0, status: 'Cancelled' }
  ];

  assert.equal(outstandingCustomerCredit('customer-1', sales, orders, 'current'), 320);
});

test('returns no exposure for a walk-in customer', () => {
  assert.equal(outstandingCustomerCredit(null, [{ balanceDue: 20 }], [{ total: 30 }]), 0);
});

test('requires a registered customer and available credit for unpaid fulfilment', () => {
  const order = { total: 500, amount_paid: 100 };
  assert.match(orderCreditValidationError(order, null, 0), /registered customer/);
  assert.match(orderCreditValidationError(order, { credit_limit: 700 }, 301), /credit limit/);
  assert.equal(orderCreditValidationError(order, { credit_limit: 700 }, 200), null);
});

test('allows fully paid walk-in orders to be fulfilled', () => {
  assert.equal(orderCreditValidationError({ total: 500, amount_paid: 500 }, null, 0), null);
});
