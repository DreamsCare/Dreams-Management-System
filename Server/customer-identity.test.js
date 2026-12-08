import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateCustomer } from './customer-identity.js';

const customers = [
  { id: 'one', name: 'Made For Mums Ltd', phone: '+254 712 345 678', email: 'sales@example.com', shop_name: 'Made For Mums' },
  { id: 'two', name: 'Amina Wanjiku', phone: '', email: '', shop_name: '' }
];

test('matches phone numbers despite formatting differences', () => {
  assert.equal(findDuplicateCustomer(customers, { name: 'Different name', phone: '0712-345-678' }).id, 'one');
});

test('matches email case-insensitively and ignores surrounding whitespace', () => {
  assert.equal(findDuplicateCustomer(customers, { name: 'Different name', email: ' SALES@example.com ' }).id, 'one');
});

test('matches normalized name and shop while allowing the existing record to be edited', () => {
  assert.equal(findDuplicateCustomer(customers, { name: ' made   for mums ltd ', shopName: 'Made For Mums' }).id, 'one');
  assert.equal(findDuplicateCustomer(customers, { name: 'Made For Mums Ltd', shopName: 'Made For Mums' }, 'one'), null);
});

test('allows a different customer identity', () => {
  assert.equal(findDuplicateCustomer(customers, { name: 'Amina Wanjiku', phone: '0711111111', shopName: 'New Shop' }), null);
});
