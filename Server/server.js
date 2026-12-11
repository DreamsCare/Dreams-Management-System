import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { parseLegacyCustomerSalesCsv } from './legacy-customer-import.js';
import { findDuplicateCustomer } from './customer-identity.js';
import { orderCreditValidationError, outstandingCustomerCredit } from './order-credit.js';
import { allocateReceiptNumber, initializeReceiptNumberStorage } from './receipt-number.js';
import { allocateOrderNumber, initializeOrderNumberStorage } from './order-number.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const legacyUploadDir = path.resolve(__dirname, '..', 'uploads');
const distDir = path.resolve(__dirname, '..', 'dist');
const { Pool, Client } = pg;
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Business records and uploaded documents are stored in PostgreSQL.');
}
const database = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
database.on('error', error => console.error('Database pool error:', error));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'text/plain', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'];
    cb(allowed.includes(file.mimetype) ? null : new Error('Unsupported document type'), allowed.includes(file.mimetype));
  }
});

function seed() {
  const passwordHash = bcrypt.hashSync('Admin@123', 10);
  return {
    users: [{ id: 'USR-1', name: 'System Administrator', email: 'admin@dreams.co.ke', personalEmail: 'admin@dreams.co.ke', passwordHash, role: 'System Administrator', locationId: '', active: true }],
    locations: [],
    products: [],
    cartons: [],
    inventory: [],
    customers: [], sales: [], transfers: [], orders: [], expenses: [], tasks: [], events: [], announcements: [],
    documents: [], stockAdjustments: [], stocktaking: [], returns: [], refunds: [], attendance: [], leave: [],
    priceHistory: [], customerPricing: [], projects: [], rolePermissions: [],
    notifications: [], audit: []
  };
}

function defaultPaymentMethods() {
  return [
    { id: 'PAY-CASH', name: 'Cash', active: true },
    { id: 'PAY-MPESA', name: 'M-Pesa', active: true },
    { id: 'PAY-BANK', name: 'Bank transfer', active: true },
    { id: 'PAY-CARD', name: 'Card', active: true },
    { id: 'PAY-CREDIT', name: 'Credit', active: true }
  ];
}

let db = seed();
await database.query(`CREATE TABLE IF NOT EXISTS dreams_runtime_state (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 )`);
await database.query(`CREATE TABLE IF NOT EXISTS dreams_runtime_files (
  filename TEXT PRIMARY KEY,
  content BYTEA NOT NULL,
  content_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
let stored = await database.query('SELECT state, updated_at::text AS updated_at FROM dreams_runtime_state WHERE id = 1');
if (!stored.rowCount) {
  await database.query(
    'INSERT INTO dreams_runtime_state (id, state) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING',
    [JSON.stringify(db)]
  );
  stored = await database.query('SELECT state, updated_at::text AS updated_at FROM dreams_runtime_state WHERE id = 1');
}
db = stored.rows[0].state;
let dbUpdatedAt = stored.rows[0].updated_at;
let stateRevision = 0;
let persistenceBlocked = false;
if (!Array.isArray(db.paymentMethods)) db.paymentMethods = [];
for (const key of ['rolePermissions', 'events', 'announcements', 'tasks', 'locations', 'products', 'cartons', 'users', 'documents', 'notifications', 'chatConversations', 'chatPresence', 'notificationPreferences', 'communityAttachments']) {
  if (!Array.isArray(db[key])) db[key] = [];
}
for (const user of db.users) {
  if (!user.personalEmail) user.personalEmail = user.email;
  if (!Number.isInteger(user.tokenVersion)) user.tokenVersion = 0;
}
if (db.reservationExpiryHours === undefined) db.reservationExpiryHours = 24;
if (!db.paymentMethods.length) db.paymentMethods.push(...defaultPaymentMethods());
await initializeReceiptNumberStorage(database, db.sales);
await initializeOrderNumberStorage(database, db.orders);
let saveQueue = Promise.resolve();
let latestSave = saveQueue;
async function reloadRuntimeState() {
  const current = await database.query('SELECT state, updated_at::text AS updated_at FROM dreams_runtime_state WHERE id = 1');
  if (!current.rowCount) throw new Error('The PostgreSQL runtime-state row is missing.');
  db = current.rows[0].state;
  for (const key of ['chatConversations', 'chatPresence', 'notificationPreferences', 'communityAttachments', 'notifications', 'announcements']) {
    if (!Array.isArray(db[key])) db[key] = [];
  }
  dbUpdatedAt = current.rows[0].updated_at;
  stateRevision += 1;
}
function save() {
  const snapshot = JSON.stringify(db);
  const revision = stateRevision;
  const write = saveQueue.catch(() => {}).then(async () => {
    if (persistenceBlocked || revision !== stateRevision) {
      throw new Error('Database state changed while this save was queued; retry the operation.');
    }
    const result = await database.query(
      `UPDATE dreams_runtime_state
       SET state = $1::jsonb, updated_at = NOW()
       WHERE id = 1 AND updated_at = $2::timestamptz
       RETURNING updated_at::text AS updated_at`,
      [snapshot, dbUpdatedAt]
    );
    if (!result.rowCount) {
      persistenceBlocked = true;
      try {
        await reloadRuntimeState();
        persistenceBlocked = false;
      } catch (error) {
        persistenceBlocked = true;
        throw error;
      }
      throw new Error('Database state changed outside this server; local state was refreshed. Retry the operation.');
    }
    dbUpdatedAt = result.rows[0].updated_at;
  });
  saveQueue = write;
  latestSave = write;
  latestSave.catch(error => console.error('Failed to persist business data:', error));
  return latestSave;
}
const PACKS_PER_CARTON = 24;
function syncInventory(row) {
  row.carton_quantity = Number(row.carton_quantity || 0);
  row.loose_pack_quantity = Number(row.loose_pack_quantity || 0);
  row.reserved_cartons = Number(row.reserved_cartons || 0);
  row.reserved_packs = Number(row.reserved_packs || 0);
  row.quantity = row.carton_quantity * PACKS_PER_CARTON + row.loose_pack_quantity;
  row.reserved_quantity = row.reserved_cartons * PACKS_PER_CARTON + row.reserved_packs;
  return row;
}
for (const row of db.inventory || []) {
  if (row.carton_quantity === undefined && row.loose_pack_quantity === undefined) {
    row.carton_quantity = 0;
    row.loose_pack_quantity = Number(row.quantity || 0);
    const legacyReserved = Number(row.reserved_quantity || 0);
    row.reserved_packs = Math.min(row.loose_pack_quantity, legacyReserved);
    row.reserved_cartons = Math.ceil(Math.max(0, legacyReserved - row.reserved_packs) / PACKS_PER_CARTON);
  }
  syncInventory(row);
}
if (Array.isArray(db.documents)) {
  let migratedDocuments = false;
  const legacyFilesToRemove = [];
  for (const document of db.documents) {
    if (!document.filename) continue;
    const storedFile = await database.query('SELECT 1 FROM dreams_runtime_files WHERE filename = $1', [document.filename]);
    if (storedFile.rowCount) {
      if (document.storage !== 'database') {
        document.storage = 'database';
        migratedDocuments = true;
      }
      continue;
    }
    const filePath = path.join(legacyUploadDir, path.basename(document.filename));
    if (fs.existsSync(filePath)) {
      const content = await fs.promises.readFile(filePath);
      await database.query(
        'INSERT INTO dreams_runtime_files (filename, content, content_type, original_name) VALUES ($1, $2, $3, $4)',
        [document.filename, content, document.mimetype || 'application/octet-stream', document.originalName || document.filename]
      );
      document.storage = 'database';
      migratedDocuments = true;
      legacyFilesToRemove.push(filePath);
    } else {
      throw new Error(`Uploaded document "${document.originalName || document.filename}" is missing from PostgreSQL and legacy storage.`);
    }
  }
  if (migratedDocuments) {
    await database.query('UPDATE dreams_runtime_state SET state = $1::jsonb, updated_at = NOW() WHERE id = 1', [JSON.stringify(db)]);
  }
  for (const filePath of legacyFilesToRemove) await fs.promises.unlink(filePath);
}
function inventoryRow(locationId, productId) {
  return db.inventory.find(row => row.location_id === locationId && row.product_id === productId);
}
function newInventoryRow(locationId, productId) {
  const row = {
    location_id: locationId, product_id: productId, quantity: 0, reserved_quantity: 0,
    carton_quantity: 0, loose_pack_quantity: 0, reserved_cartons: 0, reserved_packs: 0,
    reorder_level: db.products.find(product => product.id === productId)?.reorder_level || 0
  };
  db.inventory.push(row);
  return row;
}
function canConsumeStock(row, demand) {
  if (!row) return false;
  syncInventory(row);
  const cartons = Number(demand.cartons || 0);
  const packs = Number(demand.packs || 0);
  const availableCartons = row.carton_quantity - row.reserved_cartons;
  const availablePacks = row.loose_pack_quantity - row.reserved_packs;
  return cartons <= availableCartons
    && packs <= availablePacks + (availableCartons - cartons) * PACKS_PER_CARTON;
}
function consumeStock(row, demand) {
  if (!canConsumeStock(row, demand)) throw new Error('Insufficient stock in the required unit');
  const cartons = Number(demand.cartons || 0);
  let packs = Number(demand.packs || 0);
  row.carton_quantity -= cartons;
  const looseAvailable = row.loose_pack_quantity - row.reserved_packs;
  const cartonsToOpen = Math.ceil(Math.max(0, packs - looseAvailable) / PACKS_PER_CARTON);
  row.carton_quantity -= cartonsToOpen;
  row.loose_pack_quantity += cartonsToOpen * PACKS_PER_CARTON;
  row.loose_pack_quantity -= packs;
  syncInventory(row);
}
function addStock(row, addition) {
  row.carton_quantity += Number(addition.cartons || 0);
  row.loose_pack_quantity += Number(addition.packs || 0);
  syncInventory(row);
}
function setStockTotal(row, total) {
  syncInventory(row);
  if (!Number.isInteger(total) || total < row.reserved_quantity) return false;
  row.carton_quantity = Math.min(row.carton_quantity, Math.floor(total / PACKS_PER_CARTON));
  row.loose_pack_quantity = total - row.carton_quantity * PACKS_PER_CARTON;
  syncInventory(row);
  return true;
}
function id(prefix) { return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }
function ref(prefix) {
  const year = new Date().getFullYear();
  const count = db.audit.filter(x => x.reference && x.reference.startsWith(prefix)).length + 1;
  return `${prefix}-${year}-${String(count).padStart(5, '0')}`;
}
function audit(req, type, reference, details = {}) {
  db.audit.push({
    id: id('AUD'), userId: req.user?.id, type, reference, details,
    location: req.body?.locationId || req.body?.fromLocationId || req.body?.toLocationId || req.user?.locationId || null,
    createdAt: new Date().toISOString()
  });
  save();
}
const supervisorRoles = ['System Administrator', 'Managing Director', 'Shareholder-Director', 'Operations Manager', 'Finance Officer'];
const permissionCatalog = [
  'dashboard.read', 'pos.use', 'inventory.read', 'stock-adjustments.read', 'stocktaking.read',
  'transfers.read', 'orders.read', 'customers.read', 'finance.read', 'employees.read',
  'attendance.read', 'leave.read', 'calendar.read', 'tasks.read', 'projects.read',
  'announcements.read', 'documents.read', 'reports.read', 'receipts.read', 'pricing.read', 'settings.manage',
  'sales.credit'
];
const defaultRolePermissions = {
  'System Administrator': permissionCatalog,
  'Managing Director': permissionCatalog,
  'Shareholder-Director': permissionCatalog,
  'Operations Manager': permissionCatalog,
  'Finance Officer': ['dashboard.read', 'pos.use', 'orders.read', 'customers.read', 'finance.read', 'calendar.read', 'tasks.read', 'announcements.read', 'reports.read', 'receipts.read', 'pricing.read', 'settings.manage', 'sales.credit'],
  'Warehouse Manager': ['dashboard.read', 'inventory.read', 'stock-adjustments.read', 'stocktaking.read', 'transfers.read', 'orders.read', 'calendar.read', 'tasks.read', 'announcements.read', 'documents.read'],
  'Warehouse Employee': ['dashboard.read', 'inventory.read', 'stocktaking.read', 'transfers.read', 'calendar.read', 'tasks.read', 'announcements.read'],
  'Sales Employee': ['dashboard.read', 'pos.use', 'inventory.read', 'orders.read', 'customers.read', 'calendar.read', 'tasks.read', 'announcements.read', 'receipts.read'],
  'HR Officer': ['dashboard.read', 'employees.read', 'attendance.read', 'leave.read', 'calendar.read', 'tasks.read', 'announcements.read'],
  'Marketing Officer': ['dashboard.read', 'customers.read', 'calendar.read', 'tasks.read', 'projects.read', 'announcements.read', 'reports.read'],
  'Department Manager': ['dashboard.read', 'inventory.read', 'employees.read', 'calendar.read', 'tasks.read', 'projects.read', 'announcements.read', 'reports.read', 'receipts.read']
};
function hasPermission(user, permission) {
  if (user.role === 'System Administrator') return true;
  const override = db.rolePermissions.find(entry => entry.role === user.role && entry.permission === permission);
  if (override) return override.enabled !== false;
  return (defaultRolePermissions[user.role] || ['dashboard.read', 'calendar.read', 'tasks.read', 'announcements.read']).includes(permission);
}
async function sendTaskEmail(task) {
  const assignee = db.users.find(user => user.id === task.assignedTo && user.active !== false);
  if (!assignee) throw new Error('The task assignee is no longer active.');
  const recipient = String(assignee.personalEmail || assignee.email || '').trim();
  if (!recipient) throw new Error('The task assignee does not have a personal email address.');
  const host = String(process.env.SMTP_HOST || '').trim();
  const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Email delivery is not configured. Set SMTP_HOST, SMTP_PORT and SMTP_FROM (and SMTP_USER/SMTP_PASS if required).');
  }
  const transporter = nodemailer.createTransport({
    host, port, secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
    ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } } : {})
  });
  await transporter.sendMail({
    from, to: recipient, subject: `New task assigned: ${task.title}`,
    text: `Hello ${assignee.name},\n\nA task has been assigned to you.\n\nTask: ${task.title}\nPriority: ${task.priority}\nDeadline: ${task.deadline || 'Not specified'}\n\n${task.description || ''}\n`
  });
  task.emailStatus = 'Sent';
  task.emailRecipient = recipient;
  delete task.emailError;
  save();
  return recipient;
}
const orderStatuses = ['New', 'Pending confirmation', 'Confirmed', 'Awaiting payment', 'Partially paid', 'Paid', 'Processing', 'Ready for collection', 'Ready for dispatch', 'Dispatched', 'Delivered', 'Completed', 'Cancelled'];
const canAuthorizeCredit = user => hasPermission(user, 'sales.credit');
const canManageSettings = user => hasPermission(user, 'settings.manage');
const canManageAccounts = user => ['System Administrator', 'Managing Director', 'Shareholder-Director'].includes(user.role);
const isSystemAdministrator = user => user.role === 'System Administrator';
const canAccessLocation = (user, locationId) => isSystemAdministrator(user) || !user.locationId || user.locationId === locationId;
const officeLocation = () => db.locations.find(location => String(location.code || '').toUpperCase() === 'OFF')
  || db.locations.find(location => String(location.name || '').trim().toLowerCase() === 'office');
const isOfficeEmployee = user => isSystemAdministrator(user) || Boolean(officeLocation() && user.locationId === officeLocation().id);
const isOfficeLocation = locationId => Boolean(officeLocation() && locationId === officeLocation().id);
const locationScope = user => rows => rows.filter(row => canAccessLocation(user, row.locationId || row.location_id));
const has24Packs = carton => Array.isArray(carton?.items)
  && carton.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0) === 24;
const isProductCarton = carton => has24Packs(carton) && carton.items.length === 1 && Number(carton.items[0].quantity) === PACKS_PER_CARTON;
function paymentMethod(name) {
  return db.paymentMethods.find(m => m.active && m.name.toLowerCase() === String(name || '').trim().toLowerCase());
}
function requiresPaymentReference(methodName) {
  const normalized = String(methodName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.includes('mpesa') || normalized.includes('banktransfer');
}
function paymentReference(body, methodName) {
  const referenceCode = String(body.referenceCode || '').trim();
  return requiresPaymentReference(methodName) && !referenceCode ? null : referenceCode;
}
function logOrder(order, req, action, details = {}) {
  order.transactionHistory.push({ id: id('TXN'), action, details, employeeId: req.user.id, employeeName: db.users.find(u => u.id === req.user.id)?.name || '', createdAt: new Date().toISOString() });
}
function orderStockRequirements(items) {
  const needed = {};
  for (const item of items) {
    if (item.cartonId) {
      const carton = db.cartons.find(c => c.id === item.cartonId);
      if (!carton) throw new Error('Carton not found');
      if (carton.items.length === 1 && Number(carton.items[0].quantity) === PACKS_PER_CARTON) {
        const productId = carton.items[0].productId;
        needed[productId] ||= { packs: 0, cartons: 0 };
        needed[productId].cartons += Number(item.quantity);
      } else {
        for (const component of carton.items) {
          needed[component.productId] ||= { packs: 0, cartons: 0 };
          needed[component.productId].packs += Number(component.quantity) * Number(item.quantity);
        }
      }
    } else {
      needed[item.productId] ||= { packs: 0, cartons: 0 };
      needed[item.productId].packs += Number(item.quantity);
    }
  }
  return needed;
}
function changeOrderReservation(order, release = false) {
  const requirements = orderStockRequirements(order.items || []);
  if (!release) {
    const plan = {};
    for (const [productId, demand] of Object.entries(requirements)) {
      const row = inventoryRow(order.locationId, productId);
      if (!row) throw new Error(`Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}`);
      syncInventory(row);
      const freePacks = row.loose_pack_quantity - row.reserved_packs;
      const packs = Math.min(demand.packs, freePacks);
      const cartonsForPacks = Math.ceil(Math.max(0, demand.packs - packs) / PACKS_PER_CARTON);
      const cartons = demand.cartons + cartonsForPacks;
      if (cartons > row.carton_quantity - row.reserved_cartons) throw new Error(`Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}`);
      plan[productId] = { packs, cartons, cartonsForPacks, directCartons: demand.cartons };
    }
    order.reservedStockBreakdown = plan;
    for (const [productId, reserved] of Object.entries(plan)) {
      const row = inventoryRow(order.locationId, productId);
      row.reserved_packs += reserved.packs;
      row.reserved_cartons += reserved.cartons;
      syncInventory(row);
    }
  } else {
    for (const [productId, demand] of Object.entries(requirements)) {
      const row = inventoryRow(order.locationId, productId);
      if (!row) continue;
      const reserved = order.reservedStockBreakdown?.[productId];
      if (reserved) {
        row.reserved_packs = Math.max(0, row.reserved_packs - reserved.packs);
        row.reserved_cartons = Math.max(0, row.reserved_cartons - reserved.cartons);
      } else {
        const packs = Math.min(demand.packs, row.reserved_packs);
        row.reserved_packs -= packs;
        const cartons = demand.cartons + Math.ceil(Math.max(0, demand.packs - packs) / PACKS_PER_CARTON);
        row.reserved_cartons = Math.max(0, row.reserved_cartons - cartons);
      }
      syncInventory(row);
    }
    delete order.reservedStockBreakdown;
  }
}
function fulfillOrderStock(order) {
  const requirements = orderStockRequirements(order.items || []);
  const reserved = order.reservationStatus === 'Reserved';
  const plans = {};
  for (const [productId, demand] of Object.entries(requirements)) {
    const row = inventoryRow(order.locationId, productId);
    if (!row) throw new Error(`Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}`);
    syncInventory(row);
    if (!reserved && !canConsumeStock(row, demand)) throw new Error(`Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}`);
    let allocation = order.reservedStockBreakdown?.[productId];
    if (reserved && !allocation) {
      const packs = Math.min(demand.packs, row.reserved_packs);
      const cartonsForPacks = Math.ceil(Math.max(0, demand.packs - packs) / PACKS_PER_CARTON);
      allocation = {
        packs, directCartons: demand.cartons, cartonsForPacks,
        cartons: demand.cartons + cartonsForPacks
      };
    }
    if (reserved && (allocation.directCartons < demand.cartons || allocation.packs + allocation.cartonsForPacks * PACKS_PER_CARTON < demand.packs || allocation.cartons > row.reserved_cartons || allocation.cartons > row.carton_quantity)) {
      throw new Error('Reserved stock is no longer available');
    }
    plans[productId] = { row, demand, allocation };
  }
  for (const { row, demand, allocation } of Object.values(plans)) {
    if (!reserved) {
      consumeStock(row, demand);
      continue;
    }
    row.carton_quantity -= allocation.directCartons;
    row.reserved_cartons -= allocation.directCartons;
    const packsFromLoose = Math.min(demand.packs, allocation.packs);
    row.loose_pack_quantity -= packsFromLoose;
    row.reserved_packs -= packsFromLoose;
    const remainingPacks = demand.packs - packsFromLoose;
    const cartonsToOpen = Math.ceil(remainingPacks / PACKS_PER_CARTON);
    row.carton_quantity -= cartonsToOpen;
    row.reserved_cartons -= cartonsToOpen;
    row.loose_pack_quantity += cartonsToOpen * PACKS_PER_CARTON - remainingPacks;
    row.reserved_cartons = Math.max(0, row.reserved_cartons);
    row.reserved_packs = Math.max(0, row.reserved_packs);
    syncInventory(row);
  }
}
function releaseExpiredReservations() {
  if (db.reservationExpiryHours === null) return false;
  const now = Date.now();
  let changed = false;
  for (const order of db.orders || []) {
    if (order.reservationStatus !== 'Reserved' || order.payment_status === 'Paid' || !order.reservationExpiresAt) continue;
    if (new Date(order.reservationExpiresAt).getTime() > now) continue;
    changeOrderReservation(order, true);
    order.reservationStatus = 'Released';
    order.transactionHistory = order.transactionHistory || [];
    order.transactionHistory.push({ id: id('TXN'), action: 'Stock reservation expired', details: {}, employeeId: null, employeeName: 'System', createdAt: new Date().toISOString() });
    changed = true;
  }
  if (changed) save();
  return changed;
}
function validateOrderCredit(order) {
  const customer = db.customers.find(entry => entry.id === order.customerId && !entry.archivedAt && entry.active !== false);
  const existingCredit = customer ? outstandingCustomerCredit(customer.id, db.sales, db.orders, order.id) : 0;
  return orderCreditValidationError(order, customer, existingCredit);
}

const app = express();
const deletionSubscribers = new Set();
const notificationSubscribers = new Map();
const chatPresence = new Map();
let deletionListener;
let deletionReconnectTimer;
let deletionListenerConnecting = false;
let deletionSyncQueue = Promise.resolve();

function broadcastDeletion(payload) {
  const message = `event: deletion\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const response of deletionSubscribers) {
    try {
      response.write(message);
    } catch (error) {
      console.error('Could not notify an app session about a database deletion:', error);
      deletionSubscribers.delete(response);
    }
  }
}

function broadcastNotification(notification) {
  const subscribers = notificationSubscribers.get(notification.userId);
  if (!subscribers) return;
  const message = `event: notification\ndata: ${JSON.stringify(notification)}\n\n`;
  for (const response of subscribers) {
    try {
      response.write(message);
    } catch (error) {
      console.error('Could not deliver a live notification to an app session:', error);
      subscribers.delete(response);
    }
  }
}

function broadcastCommunityUpdate(payload) {
  const message = `event: community\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const subscribers of notificationSubscribers.values()) {
    for (const response of subscribers) {
      try {
        response.write(message);
      } catch (error) {
        console.error('Could not deliver a live community update:', error);
        subscribers.delete(response);
      }
    }
  }
}

function createNotification(userId, title, body, announcementId, href = '/announcements', category = 'announcements') {
  const preference = (db.notificationPreferences || []).find(entry => entry.userId === userId);
  if (preference?.[category] === false) return null;
  const notification = {
    id: id('NOTIF'), userId, title, body, announcementId, category,
    href, read: false, createdAt: new Date().toISOString()
  };
  db.notifications.push(notification);
  return notification;
}

async function sendAnnouncementEmails(notifications) {
  const host = String(process.env.SMTP_HOST || '').trim();
  const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) return;

  const transporter = nodemailer.createTransport({
    host, port, secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
    ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } } : {})
  });
  const deliveries = await Promise.allSettled(notifications.map(notification => {
    const user = db.users.find(entry => entry.id === notification.userId && entry.active !== false);
    const recipient = String(user?.personalEmail || user?.email || '').trim();
    if (!recipient) return Promise.resolve();
    return transporter.sendMail({
      from, to: recipient, subject: notification.title,
      text: `${notification.body}\n\nOpen Dreams BMS and visit Announcements to join the conversation.`
    });
  }));
  for (const delivery of deliveries) {
    if (delivery.status === 'rejected') console.error('Announcement email notification could not be delivered:', delivery.reason);
  }
}

function syncAfterDatabaseDeletion(payload, broadcast = true, onlyIfUpdated = false) {
  deletionSyncQueue = deletionSyncQueue.catch(() => {}).then(async () => {
    persistenceBlocked = true;
    try {
      await saveQueue.catch(() => {});
      const previousUpdatedAt = dbUpdatedAt;
      if (onlyIfUpdated) {
        const current = await database.query('SELECT updated_at::text AS updated_at FROM dreams_runtime_state WHERE id = 1');
        if (!current.rowCount) throw new Error('The PostgreSQL runtime-state row is missing.');
        if (current.rows[0].updated_at === previousUpdatedAt) {
          persistenceBlocked = false;
          return;
        }
      }
      await reloadRuntimeState();
      persistenceBlocked = false;
      if (broadcast && (!onlyIfUpdated || previousUpdatedAt !== dbUpdatedAt)) broadcastDeletion(payload);
    } catch (error) {
      persistenceBlocked = true;
      throw error;
    }
  });
  return deletionSyncQueue;
}

function scheduleDeletionListenerReconnect() {
  if (deletionReconnectTimer) return;
  deletionReconnectTimer = setTimeout(() => {
    deletionReconnectTimer = undefined;
    void connectDeletionListener();
  }, 5000);
  deletionReconnectTimer.unref?.();
}

async function connectDeletionListener() {
  if (deletionListenerConnecting || deletionListener) return;
  deletionListenerConnecting = true;
  const listener = new Client({
    connectionString: process.env.DATABASE_LISTEN_URL || process.env.DATABASE_URL,
    application_name: 'dreams-bms-delete-listener'
  });
  listener.on('notification', notification => {
    if (notification.channel !== 'dreams_runtime_state_deleted') return;
    try {
      const payload = JSON.parse(notification.payload || '{}');
      void syncAfterDatabaseDeletion({
        collection: payload.collection,
        deletedCount: payload.deleted_count
      }).catch(error => {
        console.error('Failed to refresh app state after a database deletion:', error);
        if (deletionListener === listener) deletionListener = undefined;
        void listener.end().catch(() => {});
        scheduleDeletionListenerReconnect();
      });
    } catch (error) {
      console.error('Invalid database deletion notification:', error);
    }
  });
  listener.on('error', error => {
    console.error('Database deletion listener error:', error);
    if (deletionListener === listener) deletionListener = undefined;
    void listener.end().catch(() => {});
    scheduleDeletionListenerReconnect();
  });
  listener.on('end', () => {
    if (deletionListener !== listener) return;
    deletionListener = undefined;
    scheduleDeletionListenerReconnect();
  });

  try {
    await listener.connect();
    await listener.query('LISTEN dreams_runtime_state_deleted');
    deletionListener = listener;
    console.log('Listening for direct database deletions.');
    await syncAfterDatabaseDeletion({}, true, true);
  } catch (error) {
    console.error('Could not start the database deletion listener:', error);
    if (deletionListener === listener) deletionListener = undefined;
    void listener.end().catch(() => {});
    scheduleDeletionListenerReconnect();
  } finally {
    deletionListenerConnecting = false;
  }
}

const allowedOrigins = new Set(
  String(process.env.CORS_ORIGINS || 'https://portal.dreamsanitary.com')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, PATCH, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  const originalEnd = res.end;
  let endPromise;
  res.end = function (...args) {
    if (endPromise) return endPromise;
    if (req.user && req.path !== '/api/chat/presence' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const location = req.body?.locationId || req.body?.fromLocationId || req.body?.toLocationId || req.query?.locationId || req.user.locationId || null;
      db.audit.push({
        id: id('ACT'), userId: req.user.id, type: 'API_ACTIVITY',
        reference: `${req.method} ${req.path}`,
        details: { method: req.method, path: req.path, statusCode: res.statusCode },
        location, createdAt: new Date().toISOString()
      });
      save();
    }
    endPromise = Promise.resolve(latestSave).then(() => {
      if (res.statusCode < 400 && req.path !== '/api/chat/presence' && /^\/api\/(announcements|chat)(\/|$)/.test(req.path)) {
        broadcastCommunityUpdate({ path: req.path, userId: req.user.id });
      }
      return originalEnd.apply(res, args);
    }).catch(error => {
      console.error('Request could not be completed because persistence failed:', error);
      if (res.headersSent) return originalEnd.apply(res, args);
      res.statusCode = 503;
      res.removeHeader('Content-Length');
      res.removeHeader('ETag');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return originalEnd.call(res, JSON.stringify({ error: 'The system could not confirm this save. Check whether the change was recorded before retrying.' }));
    });
    return endPromise;
  };
  next();
});
const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : randomBytes(32).toString('hex'));
if (!jwtSecret) throw new Error('JWT_SECRET is required in production.');

app.post('/api/auth/login', (req, res) => {
  const user = db.users.find(u => u.email.toLowerCase() === String(req.body.email || '').toLowerCase());
  if (!user || user.active === false || !bcrypt.compareSync(req.body.password || '', user.passwordHash)) return res.status(401).json({ error: 'Invalid email or password' });
  const token = jwt.sign({ id: user.id, role: user.role, tokenVersion: user.tokenVersion }, jwtSecret, { expiresIn: '12h' });
  db.audit.push({ id: id('ACT'), userId: user.id, type: 'USER_LOGIN', reference: user.email, details: {}, location: user.locationId || null, createdAt: new Date().toISOString() });
  save();
  res.json({ token, user: { id: user.id, name: user.name, role: user.role, locationId: user.locationId || '' } });
});

app.use('/api', (req, res, next) => {
  if (req.path === '/auth/login') return next();
  const token = String(req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const claims = jwt.verify(token, jwtSecret);
    const currentUser = db.users.find(user => user.id === claims.id && user.active !== false);
    if (!currentUser) return res.status(401).json({ error: 'User account is inactive or no longer exists' });
    if ((claims.tokenVersion || 0) !== currentUser.tokenVersion) return res.status(401).json({ error: 'Password has changed; sign in again' });
    req.user = { id: currentUser.id, role: currentUser.role, locationId: currentUser.locationId || '' };
  } catch { return res.status(401).json({ error: 'Session expired' }); }
  releaseExpiredReservations();
  next();
});
app.get('/api/database/changes', (req, res) => {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(': connected\n\n');
  deletionSubscribers.add(res);
  if (!notificationSubscribers.has(req.user.id)) notificationSubscribers.set(req.user.id, new Set());
  notificationSubscribers.get(req.user.id).add(res);

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(': keep-alive\n\n');
  }, 25000);

  res.on('close', () => {
    clearInterval(heartbeat);
    deletionSubscribers.delete(res);
    const subscribers = notificationSubscribers.get(req.user.id);
    subscribers?.delete(res);
    if (!subscribers?.size) notificationSubscribers.delete(req.user.id);
  });
});
app.get('/api/me', (req, res) => {
  const user = db.users.find(entry => entry.id === req.user.id);
  res.json({ id: req.user.id, name: user?.name || '', role: req.user.role, locationId: req.user.locationId || '' });
});
app.get('/api/me/permissions', (req, res) => res.json(permissionCatalog.filter(permission => hasPermission(req.user, permission))));
app.get('/api/notifications', (req, res) => {
  res.json(db.notifications.filter(notification => notification.userId === req.user.id).slice().reverse().slice(0, 100));
});
app.patch('/api/notifications/:id', (req, res) => {
  const notification = db.notifications.find(entry => entry.id === req.params.id && entry.userId === req.user.id);
  if (!notification) return res.status(404).json({ error: 'Notification not found' });
  notification.read = true;
  save();
  res.json(notification);
});
app.post('/api/notifications/read-all', (req, res) => {
  for (const notification of db.notifications) {
    if (notification.userId === req.user.id) notification.read = true;
  }
  save();
  res.json({ message: 'Notifications marked as read' });
});
app.get('/api/notifications/preferences', (req, res) => {
  const saved = (db.notificationPreferences || []).find(entry => entry.userId === req.user.id) || {};
  res.json({ mentions: true, replies: true, messages: true, announcements: true, reactions: true, ...saved });
});
app.patch('/api/notifications/preferences', (req, res) => {
  const allowed = ['mentions', 'replies', 'messages', 'announcements', 'reactions'];
  let preference = (db.notificationPreferences || []).find(entry => entry.userId === req.user.id);
  if (!preference) {
    preference = { userId: req.user.id };
    db.notificationPreferences.push(preference);
  }
  for (const key of allowed) {
    if (typeof req.body[key] === 'boolean') preference[key] = req.body[key];
  }
  save();
  res.json({ mentions: true, replies: true, messages: true, announcements: true, reactions: true, ...preference });
});
app.get('/api/search', (req, res) => {
  const query = String(req.query.q || '').trim().toLocaleLowerCase().slice(0, 100);
  if (query.length < 2) return res.json([]);

  const results = [];
  const addMatches = (rows, permission, matches, makeResult) => {
    const requiredPermissions = Array.isArray(permission) ? permission : [permission];
    if (!requiredPermissions.some(value => hasPermission(req.user, value))) return;
    let added = 0;
    for (const row of rows) {
      if (matches(row)) {
        results.push(makeResult(row));
        added += 1;
      }
      if (added >= 8 || results.length >= 30) return;
    }
  };
  const includesQuery = value => String(value || '').toLocaleLowerCase().includes(query);

  addMatches(db.customers.filter(customer => !customer.archivedAt), 'customers.read',
    customer => [customer.name, customer.customer_number, customer.phone, customer.email, customer.shop_name].some(includesQuery),
    customer => ({ type: 'Customer', title: customer.name, detail: [customer.customer_number, customer.phone].filter(Boolean).join(' · '), href: `/customers?search=${encodeURIComponent(customer.customer_number)}` }));
  addMatches(db.products.filter(product => !product.archivedAt), ['inventory.read', 'pos.use'],
    product => [product.name, product.code, product.size].some(includesQuery),
    product => ({ type: 'Product', title: product.name, detail: [product.code, product.size].filter(Boolean).join(' · '), href: hasPermission(req.user, 'inventory.read') ? `/inventory?search=${encodeURIComponent(product.code)}` : `/pos?search=${encodeURIComponent(product.code)}` }));
  addMatches(locationScope(req.user)(db.orders).filter(order => !order.archivedAt), 'orders.read',
    order => [order.order_number, db.customers.find(customer => customer.id === order.customerId)?.name, order.source, order.status].some(includesQuery),
    order => ({ type: 'Order', title: order.order_number, detail: db.customers.find(customer => customer.id === order.customerId)?.name || order.source || '', href: `/orders?search=${encodeURIComponent(order.order_number)}` }));

  const receiptPermission = ['receipts.read', 'pos.use', 'reports.read']
    .some(permission => hasPermission(req.user, permission));
  if (receiptPermission) {
    addMatches(locationScope(req.user)(db.sales), ['receipts.read', 'pos.use', 'reports.read', 'finance.read'],
      sale => [sale.receipt_number, sale.customer_name, sale.customerName].some(includesQuery),
      sale => ({
        type: 'Receipt',
        title: sale.receipt_number,
        detail: sale.customer_name || sale.customerName || 'Walk-in customer',
        href: hasPermission(req.user, 'receipts.read') ? `/receipts?search=${encodeURIComponent(sale.receipt_number)}` : hasPermission(req.user, 'pos.use') ? '/pos' : `/reports?search=${encodeURIComponent(sale.receipt_number)}`
      }));
  }
  res.json(results.slice(0, 30));
});
app.use('/api', (req, res, next) => {
  const method = req.method;
  const route = req.path;
  let required = null;
  if (/^\/dashboard$/.test(route)) required = ['dashboard.read'];
  else if (/^\/receipts(\/|$)/.test(route)) required = ['receipts.read'];
  else if (/^\/sales(\/|$)/.test(route)) required = method === 'GET' ? ['pos.use', 'reports.read', 'finance.read'] : ['pos.use'];
  else if (/^\/inventory(\/|$)/.test(route)) required = ['inventory.read'];
  else if (/^\/(stock-adjustments)(\/|$)/.test(route)) required = ['stock-adjustments.read'];
  else if (/^\/stocktaking(\/|$)/.test(route)) required = ['stocktaking.read'];
  else if (/^\/transfers(\/|$)/.test(route)) required = ['transfers.read'];
  else if (/^\/orders(\/|$)/.test(route)) required = ['orders.read'];
  else if (/^\/customers(\/|$)/.test(route)) required = ['customers.read'];
  else if (/^\/(expenses|finance|accounting|refunds|returns)(\/|$)/.test(route)) required = ['finance.read'];
  else if (/^\/(attendance)(\/|$)/.test(route)) required = ['attendance.read'];
  else if (/^\/leave(\/|$)/.test(route)) required = ['leave.read'];
  else if (/^\/events(\/|$)/.test(route)) required = ['calendar.read'];
  else if (/^\/tasks(\/|$)/.test(route)) required = ['tasks.read'];
  else if (/^\/projects(\/|$)/.test(route)) required = ['projects.read'];
  else if (/^\/announcements(\/|$)/.test(route)) required = ['announcements.read'];
  else if (/^\/(chat|community)(\/|$)/.test(route)) required = ['announcements.read'];
  else if (/^\/documents(\/|$)/.test(route)) required = ['documents.read'];
  else if (/^\/reports(\/|$)/.test(route)) required = ['reports.read'];
  else if (/^\/(price-history|customer-pricing)(\/|$)/.test(route)) required = ['pricing.read'];
  else if (/^\/users(\/|$)/.test(route)) required = ['settings.manage', 'employees.read', 'tasks.read', 'orders.read', 'projects.read'];
  else if (/^\/(products|cartons)(\/|$)/.test(route)) {
    required = method === 'GET' ? ['settings.manage', 'inventory.read', 'pos.use', 'orders.read', 'pricing.read'] : ['settings.manage'];
  } else if (/^\/locations(\/|$)/.test(route)) {
    required = method === 'GET' ? ['settings.manage', 'inventory.read', 'pos.use', 'orders.read', 'transfers.read'] : ['settings.manage'];
  }   else if (/^\/(role-permissions|audit)(\/|$)/.test(route)) required = ['settings.manage'];
  else if (/^\/(company-profile|reservation-policy|payment-methods|email-settings)(\/|$)/.test(route)) {
    required = method === 'GET' ? ['settings.manage', 'pos.use', 'orders.read'] : ['settings.manage'];
  }
  if (required && !required.some(permission => hasPermission(req.user, permission))) {
    return res.status(403).json({ error: 'You do not have permission to access this area' });
  }
  next();
});
app.post('/api/admin/reset-data', async (req, res, next) => {
  if (req.user.role !== 'System Administrator') return res.status(403).json({ error: 'Only a System Administrator can reset system data' });
  if (req.body.confirmation !== 'DELETE ALL DATA') return res.status(400).json({ error: 'Explicit reset confirmation is required' });

  const administrators = db.users.filter(user => user.role === 'System Administrator');
  if (!administrators.some(user => user.id === req.user.id && user.active !== false)) {
    return res.status(403).json({ error: 'Active System Administrator account not found' });
  }

  const reset = seed();
  for (const key of Object.keys(reset)) {
    if (Array.isArray(reset[key]) && key !== 'users') reset[key] = [];
  }
  for (const key of Object.keys(db)) {
    if (Array.isArray(db[key]) && key !== 'users') reset[key] = [];
  }
  reset.users = administrators.map(user => ({ ...user, locationId: '' }));
  reset.paymentMethods = defaultPaymentMethods();
  reset.reservationExpiryHours = 24;
  reset.companyProfile = { name: '', phone: '', email: '', address: '' };
  db = reset;
  save();

  try {
    await database.query('DELETE FROM dreams_runtime_files');
  } catch (error) {
    return next(error);
  }
  audit(req, 'SYSTEM_DATA_RESET', 'system-data-reset', { preservedAdministratorCount: administrators.length });
  res.json({ message: 'System data was cleared; administrator login was preserved.' });
});
const userResponse = (user, currentUser) => {
  const safeUser = { ...user };
  delete safeUser.passwordHash;
  delete safeUser.tokenVersion;
  if (!canManageAccounts(currentUser)) delete safeUser.personalEmail;
  return { ...safeUser, location_name: db.locations.find(location => location.id === user.locationId)?.name || '' };
};
app.get('/api/users', (req, res) => {
  const users = db.users.filter(user => canAccessLocation(req.user, user.locationId)
    && (req.query.includeArchived === 'true' || !user.archivedAt));
  res.json(users.map(user => userResponse(user, req.user)));
});
app.post('/api/users', (req, res) => {
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator, Managing Director, or Shareholder-Director may manage user accounts' });
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const personalEmail = String(req.body.personalEmail || email).trim().toLowerCase();
  const role = String(req.body.role || '').trim();
  const locationId = String(req.body.locationId || '');
  if (!name) return res.status(400).json({ error: 'Employee name is required' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid username/email address' });
  if (personalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) return res.status(400).json({ error: 'Enter a valid personal email address' });
  if (!role) return res.status(400).json({ error: 'Select a system role' });
  if (!canAccessLocation(req.user, locationId)) return res.status(403).json({ error: 'You cannot assign a user outside your business location' });
  if (locationId && !db.locations.some(location => location.id === locationId)) return res.status(400).json({ error: 'Select a valid business location' });
  if (db.users.some(user => user.email.toLowerCase() === email)) return res.status(409).json({ error: 'An employee with this username/email already exists' });
  if (String(req.body.password || '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const user = { id: id('USR'), name, email, personalEmail, passwordHash: bcrypt.hashSync(req.body.password, 10), tokenVersion: 0, role, locationId, active: true };
  db.users.push(user); save(); audit(req, 'EMPLOYEE_ACCOUNT_CREATED', user.id);
  res.status(201).json(userResponse(user, req.user));
});
app.patch('/api/users/:id', (req, res) => {
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator, Managing Director, or Shareholder-Director may manage user accounts' });
  const user = db.users.find(entry => entry.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'System user not found' });
  if (!canAccessLocation(req.user, user.locationId)) return res.status(403).json({ error: 'You do not have access to this user account' });
  const name = String(req.body.name ?? user.name).trim();
  const email = String(req.body.email ?? user.email).trim().toLowerCase();
  const personalEmail = String(req.body.personalEmail ?? user.personalEmail ?? email).trim().toLowerCase();
  const role = String(req.body.role ?? user.role).trim();
  const locationId = String(req.body.locationId ?? user.locationId ?? '');
  const active = req.body.active === undefined ? user.active !== false : Boolean(req.body.active);
  if (!name) return res.status(400).json({ error: 'Employee name is required' });
  if (!canAccessLocation(req.user, locationId)) return res.status(403).json({ error: 'You cannot assign a user outside your business location' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid username/email address' });
  if (personalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) return res.status(400).json({ error: 'Enter a valid personal email address' });
  if (db.users.some(entry => entry.id !== user.id && entry.email.toLowerCase() === email)) return res.status(409).json({ error: 'An employee with this username/email already exists' });
  if (locationId && !db.locations.some(location => location.id === locationId)) return res.status(400).json({ error: 'Select a valid business location' });
  if (req.body.password !== undefined && String(req.body.password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (user.id === req.user.id && !active) return res.status(400).json({ error: 'You cannot deactivate your own account' });

  if (user.role === 'System Administrator' && (role !== user.role || !active) && db.users.filter(entry => entry.role === 'System Administrator' && entry.active !== false).length === 1) {
    return res.status(400).json({ error: 'The last active System Administrator account cannot be disabled or reassigned' });
  }
  Object.assign(user, { name, email, personalEmail, role, locationId, active });
  if (req.body.password) {
    user.passwordHash = bcrypt.hashSync(String(req.body.password), 10);
    user.tokenVersion += 1;
  }
  save(); audit(req, 'EMPLOYEE_ACCOUNT_UPDATED', user.id, { passwordChanged: Boolean(req.body.password) });
  res.json(userResponse(user, req.user));
});
app.patch('/api/records/:type/:id/archive', (req, res) => {
  if (typeof req.body.archived !== 'boolean') return res.status(400).json({ error: 'Archived state must be true or false' });
  const { type, id: recordId } = req.params;
  const definitions = {
    customer: { rows: db.customers, permission: 'customers.read', key: 'id' },
    order: { rows: db.orders, permission: 'orders.read', key: 'id' },
    task: { rows: db.tasks, permission: 'tasks.read', key: 'id' },
    event: { rows: db.events, permission: 'calendar.read', key: 'id' },
    announcement: { rows: db.announcements, permission: 'announcements.read', key: 'id' },
    document: { rows: db.documents, permission: 'documents.read', key: 'filename' },
    expense: { rows: db.expenses, permission: 'finance.read', key: 'id' },
    project: { rows: db.projects, permission: 'projects.read', key: 'id' },
    employee: { rows: db.users, permission: 'employees.read', key: 'id' }
  };
  const definition = definitions[type];
  if (!definition) return res.status(404).json({ error: 'This record type cannot be archived' });
  if (!hasPermission(req.user, definition.permission)) return res.status(403).json({ error: 'You do not have permission to manage this record' });
  if (type === 'employee' && !canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator, Managing Director, or Shareholder-Director can archive employee accounts' });
  const record = definition.rows.find(entry => String(entry[definition.key]) === recordId);
  if (!record) return res.status(404).json({ error: `${type[0].toUpperCase()}${type.slice(1)} not found` });
  if (type === 'order' && !canAccessLocation(req.user, record.locationId)) return res.status(403).json({ error: 'You do not have access to this order' });
  if (type === 'employee' && !canAccessLocation(req.user, record.locationId)) return res.status(403).json({ error: 'You do not have access to this employee account' });
  if (['task', 'event', 'announcement'].includes(type)) {
    const ownerId = type === 'task' ? record.created_by
      : type === 'event' ? record.created_by
        : record.published_by;
    const canManage = type === 'event' ? canManageSettings(req.user) || ['Managing Director', 'Shareholder-Director', 'Operations Manager'].includes(req.user.role)
      : canManageSettings(req.user);
    if (ownerId !== req.user.id && !canManage) return res.status(403).json({ error: `Only the record creator or a manager may archive this ${type}` });
  }
  if (type === 'document' && record.uploadedBy && record.uploadedBy !== req.user.id && !canManageSettings(req.user)) {
    return res.status(403).json({ error: 'Only the document uploader or a System Administrator can archive this file' });
  }
  if (type === 'order' && req.body.archived && record.reservationStatus === 'Reserved') {
    return res.status(409).json({ error: 'Release or fulfil this order reservation before archiving the order' });
  }
  if (type === 'employee') {
    if (record.id === req.user.id && req.body.archived) return res.status(400).json({ error: 'You cannot archive your own account' });
    if (req.body.archived && record.role === 'System Administrator' && record.active !== false
      && db.users.filter(user => user.role === 'System Administrator' && user.active !== false).length === 1) {
      return res.status(400).json({ error: 'The last active System Administrator account cannot be archived' });
    }
    if (req.body.archived) {
      record.activeBeforeArchive = record.active !== false;
      record.active = false;
    } else if (record.archivedAt) {
      record.active = record.activeBeforeArchive !== false;
      delete record.activeBeforeArchive;
    }
  }
  if (req.body.archived) {
    record.archivedAt = new Date().toISOString();
    record.archivedBy = req.user.id;
  } else {
    delete record.archivedAt;
    delete record.archivedBy;
  }
  save(); audit(req, `${type.toUpperCase()}_${req.body.archived ? 'ARCHIVED' : 'RESTORED'}`, String(record[definition.key]));
  res.json(type === 'employee' ? userResponse(record, req.user) : record);
});
app.get('/api/products', (req, res) => res.json(db.products.filter(product => req.query.includeArchived === 'true' || !product.archivedAt)));
app.post('/api/products', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage products' });
  const product = {
    id: id('PROD'), code: String(req.body.code || '').trim(), name: String(req.body.name || '').trim(),
    size: String(req.body.size || '').trim(), retail_price: Number(req.body.retailPrice),
    wholesale_price: Number(req.body.wholesalePrice), reorder_level: Number(req.body.reorderLevel || 0)
  };
  if (!product.code || !product.name) return res.status(400).json({ error: 'Product code and name are required' });
  if ([product.retail_price, product.wholesale_price, product.reorder_level].some(value => !Number.isFinite(value) || value < 0)) return res.status(400).json({ error: 'Prices and reorder level must be valid non-negative numbers' });
  if (db.products.some(entry => entry.code.toLowerCase() === product.code.toLowerCase())) return res.status(409).json({ error: 'A product with this code already exists' });
  db.products.push(product); save(); audit(req, 'PRODUCT_CREATED', product.code);
  res.status(201).json(product);
});
app.patch('/api/products/:id', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage products' });
  const product = db.products.find(entry => entry.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const code = String(req.body.code ?? product.code).trim();
  const name = String(req.body.name ?? product.name).trim();
  const size = String(req.body.size ?? product.size ?? '').trim();
  const retailPrice = Number(req.body.retailPrice ?? product.retail_price);
  const wholesalePrice = Number(req.body.wholesalePrice ?? product.wholesale_price);
  const reorderLevel = Number(req.body.reorderLevel ?? product.reorder_level ?? 0);
  if (!code || !name) return res.status(400).json({ error: 'Product code and name are required' });
  if ([retailPrice, wholesalePrice, reorderLevel].some(value => !Number.isFinite(value) || value < 0)) return res.status(400).json({ error: 'Prices and reorder level must be valid non-negative numbers' });
  if (db.products.some(entry => entry.id !== product.id && entry.code.toLowerCase() === code.toLowerCase())) return res.status(409).json({ error: 'A product with this code already exists' });
  const priceChanged = retailPrice !== Number(product.retail_price) || wholesalePrice !== Number(product.wholesale_price);
  if (priceChanged) {
    db.priceHistory.push({ id: id('PRICE'), productId: product.id, product_name: product.name, previousRetailPrice: product.retail_price, retailPrice, previousWholesalePrice: product.wholesale_price, wholesalePrice, changedBy: req.user.id, changedAt: new Date().toISOString() });
  }
  Object.assign(product, { code, name, size, retail_price: retailPrice, wholesale_price: wholesalePrice, reorder_level: reorderLevel });
  save(); audit(req, 'PRODUCT_UPDATED', product.code, { priceChanged });
  res.json(product);
});
app.get('/api/cartons', (req, res) => res.json(db.cartons));
app.get('/api/locations', (req, res) => {
  const office = officeLocation();
  if (req.query.officeOnly === 'true') return res.json(office ? [office] : []);
  if (req.query.includeOffice === 'true') return res.json(db.locations);
  res.json(db.locations.filter(location => canAccessLocation(req.user, location.id)));
});
app.post('/api/locations', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage business locations' });
  const code = String(req.body.code || '').trim();
  const name = String(req.body.name || '').trim();
  if (!code || !name) return res.status(400).json({ error: 'Location code and name are required' });
  if (db.locations.some(location => location.code.toLowerCase() === code.toLowerCase())) return res.status(409).json({ error: 'A location with this code already exists' });
  const location = { id: id('LOC'), code, name, active: true };
  db.locations.push(location); save(); audit(req, 'LOCATION_CREATED', location.code);
  res.status(201).json(location);
});
app.patch('/api/locations/:id', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage business locations' });
  const location = db.locations.find(entry => entry.id === req.params.id);
  if (!location) return res.status(404).json({ error: 'Business location not found' });
  if (!canAccessLocation(req.user, location.id)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const code = String(req.body.code ?? location.code).trim();
  const name = String(req.body.name ?? location.name).trim();
  if (!code || !name) return res.status(400).json({ error: 'Location code and name are required' });
  if (db.locations.some(entry => entry.id !== location.id && entry.code.toLowerCase() === code.toLowerCase())) return res.status(409).json({ error: 'A location with this code already exists' });
  Object.assign(location, { code, name });
  save(); audit(req, 'LOCATION_UPDATED', location.code);
  res.json(location);
});
app.post('/api/cartons', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage carton configurations' });
  const code = String(req.body.code || '').trim();
  const name = String(req.body.name || '').trim();
  const price = Number(req.body.price);
  const items = Array.isArray(req.body.items) ? req.body.items.map(item => ({ productId: item.productId, quantity: Number(item.quantity) })) : [];
  if (!code || !name || !Number.isFinite(price) || price < 0 || !items.length) return res.status(400).json({ error: 'Code, name, a valid price and at least one product are required' });
  if (db.cartons.some(carton => carton.code.toLowerCase() === code.toLowerCase())) return res.status(409).json({ error: 'A carton with this code already exists' });
  if (items.some(item => !db.products.some(product => product.id === item.productId) || !Number.isInteger(item.quantity) || item.quantity < 1)) return res.status(400).json({ error: 'Carton products and quantities must be valid' });
  if (items.length !== 1 || items[0].quantity !== PACKS_PER_CARTON) return res.status(400).json({ error: 'A carton must contain 24 packs of one product so carton stock can be tracked separately' });
  const carton = { id: id('CART'), code, name, price, items };
  db.cartons.push(carton); save(); audit(req, 'CARTON_CREATED', carton.code);
  res.status(201).json(carton);
});
app.patch('/api/cartons/:id', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to manage carton configurations' });
  const carton = db.cartons.find(entry => entry.id === req.params.id);
  if (!carton) return res.status(404).json({ error: 'Carton configuration not found' });
  const code = String(req.body.code ?? carton.code).trim();
  const name = String(req.body.name ?? carton.name).trim();
  const price = Number(req.body.price ?? carton.price);
  const items = Array.isArray(req.body.items) ? req.body.items.map(item => ({ productId: item.productId, quantity: Number(item.quantity) })) : carton.items;
  if (!code || !name || !Number.isFinite(price) || price < 0 || !items.length) return res.status(400).json({ error: 'Code, name, a valid price and at least one product are required' });
  if (db.cartons.some(entry => entry.id !== carton.id && entry.code.toLowerCase() === code.toLowerCase())) return res.status(409).json({ error: 'A carton with this code already exists' });
  if (items.some(item => !db.products.some(product => product.id === item.productId) || !Number.isInteger(item.quantity) || item.quantity < 1)) return res.status(400).json({ error: 'Carton products and quantities must be valid' });
  if (items.length !== 1 || items[0].quantity !== PACKS_PER_CARTON) return res.status(400).json({ error: 'A carton must contain 24 packs of one product so carton stock can be tracked separately' });
  Object.assign(carton, { code, name, price, items });
  save(); audit(req, 'CARTON_UPDATED', carton.code);
  res.json(carton);
});

app.get('/api/customers', (req, res) => res.json(db.customers.filter(customer => req.query.includeArchived === 'true' || !customer.archivedAt)));
app.post('/api/customers', (req, res) => {
  const customer = { id: id('CUS'), customer_number: `CUS-${String(db.customers.length + 1).padStart(5, '0')}`, name: String(req.body.name || '').trim(), business_name: String(req.body.businessName || '').trim(), shop_name: String(req.body.shopName || req.body.businessName || '').trim(), contact_person_name: String(req.body.contactPersonName || '').trim(), phone: String(req.body.phone || '').trim(), email: String(req.body.email || '').trim().toLowerCase(), address: String(req.body.address || '').trim(), category: String(req.body.category || 'Individual retail customer').trim(), credit_limit: Number(req.body.creditLimit || 0), active: true };
  if (!String(customer.name || '').trim() || !Number.isFinite(customer.credit_limit) || customer.credit_limit < 0) return res.status(400).json({ error: 'Customer name and a valid non-negative credit limit are required' });
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return res.status(400).json({ error: 'Enter a valid email address' });
  if (findDuplicateCustomer(db.customers, customer)) return res.status(409).json({ error: 'A customer with this phone, email, or name and shop already exists. Search Customers and use the existing record.' });
  db.customers.push(customer); save(); audit(req, 'CUSTOMER_CREATED', customer.customer_number);
  res.status(201).json(customer);
});
app.patch('/api/customers/:id', (req, res) => {
  const customer = db.customers.find(entry => entry.id === req.params.id);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const name = String(req.body.name ?? customer.name).trim();
  const email = String(req.body.email ?? customer.email ?? '').trim().toLowerCase();
  const creditLimit = Number(req.body.creditLimit ?? customer.credit_limit ?? 0);
  if (!name || !Number.isFinite(creditLimit) || creditLimit < 0) return res.status(400).json({ error: 'Customer name and a valid non-negative credit limit are required' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
  const duplicateCandidate = {
    ...customer,
    name,
    email,
    phone: String(req.body.phone ?? customer.phone ?? '').trim(),
    shop_name: String(req.body.shopName ?? customer.shop_name ?? customer.business_name ?? '').trim(),
    business_name: String(req.body.businessName ?? customer.business_name ?? '').trim()
  };
  if (findDuplicateCustomer(db.customers, duplicateCandidate, customer.id)) return res.status(409).json({ error: 'A customer with this phone, email, or name and shop already exists. Search Customers and use the existing record.' });
  Object.assign(customer, {
    name, email, phone: String(req.body.phone ?? customer.phone ?? '').trim(),
    address: String(req.body.address ?? customer.address ?? '').trim(),
    business_name: String(req.body.businessName ?? customer.business_name ?? '').trim(),
    shop_name: String(req.body.shopName ?? customer.shop_name ?? customer.business_name ?? '').trim(),
    contact_person_name: String(req.body.contactPersonName ?? customer.contact_person_name ?? '').trim(),
    category: String(req.body.category ?? customer.category ?? 'Individual retail customer').trim(),
    credit_limit: creditLimit
  });
  save(); audit(req, 'CUSTOMER_UPDATED', customer.customer_number);
  res.json(customer);
});
app.post('/api/customers/import', (req, res) => {
  if (!isSystemAdministrator(req.user)) return res.status(403).json({ error: 'Only a System Administrator can import legacy sales' });
  const office = officeLocation();
  if (!office) return res.status(409).json({ error: 'Configure an Office location before importing historical sales' });

  let rows;
  try {
    rows = parseLegacyCustomerSalesCsv(req.body.csv);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (rows.length > 5000) return res.status(400).json({ error: 'Import is limited to 5,000 sales per CSV file' });

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const validatedRows = [];
  const fingerprints = new Map();
  for (const row of rows) {
    const fail = message => res.status(400).json({ error: `Row ${row.rowNumber}: ${message}` });
    const name = row.name.trim();
    const quantity = Number(row.quantity);
    const parseMoney = value => Number(String(value).replace(/[, ]/g, '').replace(/^KSh/i, ''));
    const total = parseMoney(row.total);
    const amountPaid = parseMoney(row.amountPaid);
    const balance = parseMoney(row.balance);
    let paymentDate = row.paymentDate.trim().split(/[ T]/)[0];
    if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(paymentDate)) {
      const [day, month, year] = paymentDate.split(/[/-]/).map(Number);
      paymentDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    } else {
      paymentDate = paymentDate.slice(0, 10);
    }
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(paymentDate) ? new Date(`${paymentDate}T12:00:00.000Z`) : null;
    if (!name) return fail('Customer Name is required');
    if (!row.location.trim()) return fail('Location is required');
    if (!Number.isInteger(quantity) || quantity <= 0) return fail('Quantity must be a positive whole number');
    if ([row.total, row.amountPaid, row.balance].some(value => !value.trim())) return fail('Amount (Total Cost), Amount Paid, and Balance are required');
    if (![total, amountPaid, balance].every(value => Number.isFinite(value) && value >= 0)) return fail('Amount, Amount Paid, and Balance must be valid non-negative amounts');
    if (amountPaid > total || Math.abs(total - amountPaid - balance) > 0.01) return fail('Amount Paid plus Balance must equal Amount (Total Cost)');
    if (!parsedDate || parsedDate.toISOString().slice(0, 10) !== paymentDate || paymentDate > today) return fail('Payment Date must be a valid date no later than today');
    const normalized = {
      name, location: row.location.trim(), phone: row.phone.trim(), shop: row.shop.trim(),
      contactPerson: row.contactPerson.trim(), quantity, total: Math.round(total * 100) / 100,
      amountPaid: Math.round(amountPaid * 100) / 100, balance: Math.round(balance * 100) / 100, paymentDate
    };
    const canonical = JSON.stringify(normalized);
    const duplicateNumber = fingerprints.get(canonical) || 0;
    fingerprints.set(canonical, duplicateNumber + 1);
    normalized.importKey = createHash('sha256').update(`${canonical}:${duplicateNumber}`).digest('hex');
    validatedRows.push(normalized);
  }

  let customersCreated = 0;
  let salesImported = 0;
  let salesSkipped = 0;
  for (const row of validatedRows) {
    let customer = findDuplicateCustomer(db.customers, { name: row.name, phone: row.phone, shop_name: row.shop });
    if (!customer) {
      customer = {
        id: id('CUS'), customer_number: `CUS-${String(db.customers.length + 1).padStart(5, '0')}`,
        name: row.name, business_name: row.shop, shop_name: row.shop,
        contact_person_name: row.contactPerson, phone: row.phone, email: '',
        address: row.location, category: 'Wholesale customer', credit_limit: 0, active: true
      };
      db.customers.push(customer);
      customersCreated += 1;
    } else {
      customer.name = row.name;
      customer.shop_name = row.shop || customer.shop_name || customer.business_name || '';
      customer.business_name = row.shop || customer.business_name || '';
      customer.contact_person_name = row.contactPerson || customer.contact_person_name || '';
      customer.phone = row.phone || customer.phone || '';
      customer.address = row.location || customer.address || '';
    }

    if (db.sales.some(sale => sale.legacyImportKey === row.importKey)) {
      salesSkipped += 1;
      continue;
    }
    const recordedAt = new Date().toISOString();
    const amountPaid = row.amountPaid;
    const sale = {
      id: id('SALE'),
      receipt_number: `LEG-${row.paymentDate.replace(/-/g, '')}-${createHash('sha1').update(row.importKey).digest('hex').slice(0, 8).toUpperCase()}`,
      locationId: office.id, customerId: customer.id, saleType: 'WHOLESALE',
      locationName: office.name, customerName: customer.name,
      cashierName: db.users.find(user => user.id === req.user.id)?.name || '',
      companyProfile: { ...(db.companyProfile || { name: 'Dreams Sanitary Panties', phone: '', email: '', address: '' }) },
      items: [{
        name: 'Imported legacy products (product details unavailable)',
        quantity: row.quantity, unitPrice: row.total / row.quantity, totalAmount: row.total
      }],
      payments: amountPaid > 0 ? [{
        method: 'Legacy payment (method not specified)', amount: amountPaid,
        verificationStatus: 'legacy_import', recordedBy: req.user.id, recordedAt: `${row.paymentDate}T12:00:00.000Z`
      }] : [],
      discount: 0, subtotal: row.total, total: row.total, amountPaid, balanceDue: row.balance,
      paymentStatus: row.balance > 0 ? 'Credit outstanding' : 'Paid', status: 'Completed',
      cashierId: req.user.id, created_at: `${row.paymentDate}T12:00:00.000Z`,
      recorded_at: recordedAt, historicalEntry: true, legacyQuantity: row.quantity,
      legacyImportKey: row.importKey, legacyPaymentDate: row.paymentDate,
      legacyPaymentMethodUnspecified: amountPaid > 0
    };
    db.sales.push(sale);
    salesImported += 1;
  }
  audit(req, 'LEGACY_SALES_IMPORTED', `${salesImported} sales`, { customersCreated, salesImported, salesSkipped });
  res.status(201).json({ customersCreated, salesImported, salesSkipped });
});

app.get('/api/inventory', (req, res) => {
  releaseExpiredReservations();
  const locationId = req.query.locationId;
  if (locationId && !canAccessLocation(req.user, locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const rows = db.inventory.filter(r => !locationId || r.location_id === locationId).map(r => {
    const product = db.products.find(p => p.id === r.product_id);
    const location = db.locations.find(l => l.id === r.location_id);
    return { ...r, name: product?.name, code: product?.code, location_name: location?.name };
  }).filter(row => canAccessLocation(req.user, row.location_id));
  res.json(rows);
});
app.post('/api/inventory/stock-in', (req, res) => {
  const reference = ref('STK');
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.find(l => l.id === req.body.locationId)) {
    return res.status(400).json({ error: 'Location not found' });
  }
  const incomingItems = Array.isArray(req.body.items) ? req.body.items : [];
  if (!incomingItems.length) return res.status(400).json({ error: 'Stock-in items are required' });
  const normalizedItems = [];
  for (const item of incomingItems) {
    if (!item || typeof item !== 'object') return res.status(400).json({ error: 'Invalid stock-in item' });
    let cartons;
    let packs;
    if (item.cartons !== undefined || item.packs !== undefined) {
      cartons = Number(item.cartons || 0);
      packs = Number(item.packs || 0);
    } else {
      const quantity = Number(item.quantity);
      const unit = String(item.unit || 'Pack').toLowerCase();
      if (!Number.isInteger(quantity) || quantity <= 0 || !['pack', 'carton'].includes(unit)) return res.status(400).json({ error: 'Invalid stock-in item' });
      cartons = unit === 'carton' ? quantity : Math.floor(quantity / PACKS_PER_CARTON);
      packs = unit === 'pack' ? quantity % PACKS_PER_CARTON : 0;
    }
    if (!db.products.find(p => p.id === item.productId) || !Number.isInteger(cartons) || cartons < 0 || !Number.isInteger(packs) || packs < 0 || cartons + packs === 0) {
      return res.status(400).json({ error: 'Invalid stock-in item' });
    }
    normalizedItems.push({ productId: item.productId, cartons, packs });
  }
  for (const item of normalizedItems) {
    const row = inventoryRow(req.body.locationId, item.productId) || newInventoryRow(req.body.locationId, item.productId);
    addStock(row, item);
  }
  audit(req, 'STOCK_IN', reference, req.body); res.status(201).json({ reference });
});

app.get('/api/transfers', (req, res) => res.json(db.transfers.filter(t => canAccessLocation(req.user, t.fromLocationId) || canAccessLocation(req.user, t.toLocationId)).map(t => ({
  ...t, from_name: db.locations.find(l => l.id === t.fromLocationId)?.name, to_name: db.locations.find(l => l.id === t.toLocationId)?.name
}))));
app.post('/api/transfers', (req, res) => {
  if (!canAccessLocation(req.user, req.body.fromLocationId)) return res.status(403).json({ error: 'You do not have access to the sending location' });
  if (!db.locations.find(l => l.id === req.body.fromLocationId) || !db.locations.find(l => l.id === req.body.toLocationId)) {
    return res.status(400).json({ error: 'Transfer location not found' });
  }
  if (!officeLocation()) return res.status(409).json({ error: 'Office location is not configured' });
  if (!isOfficeLocation(req.body.fromLocationId) && !isOfficeLocation(req.body.toLocationId)) {
    return res.status(400).json({ error: 'All stock transfers must pass through the Office' });
  }
  if (req.body.fromLocationId === req.body.toLocationId) {
    return res.status(400).json({ error: 'Sending and receiving locations must be different' });
  }
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'Transfer items are required' });
  const items = [];
  for (const item of req.body.items) {
    if (!item || typeof item !== 'object') return res.status(400).json({ error: 'Invalid transfer item' });
    const quantity = Number(item.quantity);
    const unit = String(item.unit || 'Pack').toLowerCase();
    if (!db.products.find(p => p.id === item.productId) || !Number.isInteger(quantity) || quantity <= 0 || !['pack', 'carton'].includes(unit)) {
      return res.status(400).json({ error: 'Invalid transfer item' });
    }
    items.push({
      productId: item.productId, unit: unit === 'carton' ? 'Carton' : 'Pack', unitQuantity: quantity,
      cartonQuantity: unit === 'carton' ? quantity : 0, packQuantity: unit === 'pack' ? quantity : 0,
      quantity: quantity * (unit === 'carton' ? PACKS_PER_CARTON : 1)
    });
  }
  const transferDemands = {};
  for (const item of items) {
    transferDemands[item.productId] ||= { cartons: 0, packs: 0 };
    transferDemands[item.productId].cartons += item.cartonQuantity;
    transferDemands[item.productId].packs += item.packQuantity;
  }
  for (const [productId, demand] of Object.entries(transferDemands)) {
    if (!canConsumeStock(inventoryRow(req.body.fromLocationId, productId), demand)) {
      return res.status(400).json({ error: `Insufficient available stock for ${db.products.find(product => product.id === productId)?.name || productId}` });
    }
  }
  for (const [productId, demand] of Object.entries(transferDemands)) {
    consumeStock(inventoryRow(req.body.fromLocationId, productId), demand);
  }
  const sentAt = new Date().toISOString();
  const senderName = db.users.find(user => user.id === req.user.id)?.name || 'Unknown employee';
  const transfer = {
    id: id('TRF'), reference: ref('TRF'), fromLocationId: req.body.fromLocationId, toLocationId: req.body.toLocationId,
    items, status: 'In transit', createdBy: req.user.id, createdByName: senderName,
    sentBy: req.user.id, sentByName: senderName, sentAt, stockDispatched: true, created_at: sentAt,
    history: [{ action: 'Transfer sent', employeeId: req.user.id, employeeName: senderName, createdAt: sentAt }]
  };
  db.transfers.push(transfer); save(); audit(req, 'STOCK_TRANSFER_CREATED', transfer.reference);
  res.status(201).json(transfer);
});
app.patch('/api/transfers/:id/receive', (req, res) => {
  releaseExpiredReservations();
  const transfer = db.transfers.find(t => t.id === req.params.id);
  if (!transfer) return res.status(404).json({ error: 'Transfer not found' });
  if (!canAccessLocation(req.user, transfer.toLocationId)) return res.status(403).json({ error: 'Only an employee authorized for the receiving location can confirm receipt' });
  if (transfer.status === 'Received') return res.status(409).json({ error: 'Transfer already received' });
  const receivedByName = String(req.body.receivedByName || '').trim();
  if (!receivedByName) return res.status(400).json({ error: 'Enter the name of the person receiving the stock' });
  const transferAdditions = {};
  for (const item of transfer.items || []) {
    const cartons = Number(item.cartonQuantity ?? (item.unit === 'Carton' ? item.unitQuantity ?? Number(item.quantity) / PACKS_PER_CARTON : 0));
    const packs = Number(item.packQuantity ?? (item.unit === 'Carton' ? 0 : item.unitQuantity ?? item.quantity));
    transferAdditions[item.productId] ||= { cartons: 0, packs: 0 };
    transferAdditions[item.productId].cartons += cartons;
    transferAdditions[item.productId].packs += packs;
  }
  if (!transfer.stockDispatched) {
    for (const [productId, demand] of Object.entries(transferAdditions)) {
      const from = inventoryRow(transfer.fromLocationId, productId);
      if (!canConsumeStock(from, demand)) {
        return res.status(400).json({ error: 'Insufficient available stock at sending location' });
      }
    }
  }
  for (const [productId, addition] of Object.entries(transferAdditions)) {
    if (!transfer.stockDispatched) {
      consumeStock(inventoryRow(transfer.fromLocationId, productId), addition);
    }
    const to = inventoryRow(transfer.toLocationId, productId) || newInventoryRow(transfer.toLocationId, productId);
    addStock(to, addition);
  }
  const receivedAt = new Date().toISOString();
  const receiverName = db.users.find(user => user.id === req.user.id)?.name || 'Unknown employee';
  transfer.status = 'Received';
  transfer.receivedByName = receivedByName; transfer.receivedAt = receivedAt;
  transfer.confirmedBy = req.user.id; transfer.confirmedByName = receiverName; transfer.confirmedAt = receivedAt;
  transfer.stockDispatched = true;
  transfer.history = [...(transfer.history || []), { action: 'Transfer received and confirmed', receivedByName, employeeId: req.user.id, employeeName: receiverName, createdAt: receivedAt }];
  save(); audit(req, 'STOCK_TRANSFER_RECEIVED', transfer.reference, { receivedByName, confirmedBy: req.user.id, confirmedByName: receiverName, receivedAt });
  res.json(transfer);
});

function available(locationId, productId) {
  const row = db.inventory.find(r => r.location_id === locationId && r.product_id === productId);
  return row ? row.quantity - row.reserved_quantity : 0;
}
app.get('/api/payment-methods', (req, res) => res.json(req.query.includeInactive === 'true' ? db.paymentMethods : db.paymentMethods.filter(m => m.active)));
app.post('/api/payment-methods', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to configure payment methods' });
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Payment method name is required' });
  if (db.paymentMethods.some(m => m.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'Payment method already exists' });
  const method = { id: id('PAY'), name, active: true };
  db.paymentMethods.push(method); save(); audit(req, 'PAYMENT_METHOD_CREATED', method.name);
  res.status(201).json(method);
});
app.patch('/api/payment-methods/:id', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to configure payment methods' });
  const method = db.paymentMethods.find(entry => entry.id === req.params.id);
  if (!method) return res.status(404).json({ error: 'Payment method not found' });
  if (typeof req.body.active !== 'boolean') return res.status(400).json({ error: 'Active state must be specified' });
  method.active = req.body.active;
  save(); audit(req, 'PAYMENT_METHOD_UPDATED', method.name, { active: method.active });
  res.json(method);
});
app.get('/api/email-settings', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to view email delivery settings' });
  res.json({ configured: Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.SMTP_USER)), sender: process.env.SMTP_FROM || process.env.SMTP_USER || '' });
});
app.get('/api/company-profile', (req, res) => res.json(db.companyProfile || { name: 'Dreams Sanitary Panties', phone: '', email: '', address: '' }));
app.patch('/api/company-profile', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to update company settings' });
  const profile = {
    name: String(req.body.name || '').trim() || 'Dreams Sanitary Panties',
    phone: String(req.body.phone || '').trim(), email: String(req.body.email || '').trim(),
    address: String(req.body.address || '').trim()
  };
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return res.status(400).json({ error: 'Enter a valid company email address' });
  db.companyProfile = profile; save(); audit(req, 'COMPANY_PROFILE_UPDATED', profile.name);
  res.json(profile);
});
app.get('/api/reservation-policy', (req, res) => res.json({ expiryHours: db.reservationExpiryHours }));
app.patch('/api/reservation-policy', (req, res) => {
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'You are not authorized to update reservation policies' });
  const expiryHours = req.body.expiryHours === null ? null : Number(req.body.expiryHours);
  if (expiryHours !== null && (!Number.isInteger(expiryHours) || expiryHours < 1 || expiryHours > 720)) {
    return res.status(400).json({ error: 'Reservation expiry must be 1–720 hours or disabled' });
  }
  db.reservationExpiryHours = expiryHours; save(); audit(req, 'RESERVATION_POLICY_UPDATED', 'reservation-expiry', { expiryHours });
  res.json({ expiryHours });
});

app.get('/api/sales', (req, res) => res.json(db.sales.filter(s => canAccessLocation(req.user, s.locationId)).map(s => ({
  ...s, location_name: db.locations.find(l => l.id === s.locationId)?.name, cashier_name: db.users.find(u => u.id === s.cashierId)?.name,
  customer_name: db.customers.find(c => c.id === s.customerId)?.name || ''
}))));
app.post('/api/sales', async (req, res) => {
  releaseExpiredReservations();
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.find(l => l.id === req.body.locationId)) return res.status(400).json({ error: 'Location not found' });
  if (req.body.customerId && !db.customers.some(customer => customer.id === req.body.customerId && !customer.archivedAt)) return res.status(400).json({ error: 'Customer not found or is archived' });
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'Sale items are required' });
  if (!officeLocation()) return res.status(409).json({ error: 'Office location is not configured' });
  if (!isOfficeEmployee(req.user) || !isOfficeLocation(req.body.locationId)) {
    return res.status(403).json({ error: 'Only employees assigned to the Office can sell, and sales must use Office stock' });
  }
  const historicalDate = req.body.saleDate;
  if (historicalDate !== undefined && historicalDate !== null && historicalDate !== '') {
    if (!isSystemAdministrator(req.user)) return res.status(403).json({ error: 'Only System Administrators can record historical sales' });
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(historicalDate) ? new Date(`${historicalDate}T12:00:00.000Z`) : null;
    const todayInNairobi = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    if (!parsedDate || parsedDate.toISOString().slice(0, 10) !== historicalDate || historicalDate >= todayInNairobi) {
      return res.status(400).json({ error: 'Historical sale date must be a valid past date' });
    }
  }
  const isHistoricalSale = Boolean(historicalDate);
  const deductions = {};
  const pricedItems = [];
  for (const item of req.body.items || []) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Invalid sale quantity' });
    if (item.cartonId) {
      const carton = db.cartons.find(c => c.id === item.cartonId);
      if (!carton) return res.status(400).json({ error: 'Carton not found' });
      if (!has24Packs(carton)) return res.status(400).json({ error: `Carton ${carton.name} must contain exactly 24 packs` });
      if (!isProductCarton(carton)) return res.status(400).json({ error: `Carton ${carton.name} must contain 24 packs of one product so sealed-carton stock can be tracked` });
      const productId = carton.items[0].productId;
      deductions[productId] ||= { packs: 0, cartons: 0 };
      deductions[productId].cartons += quantity;
      pricedItems.push({ ...item, quantity, unitPrice: Number(carton.price) });
    } else {
      const product = db.products.find(p => p.id === item.productId);
      if (!product) return res.status(400).json({ error: 'Product not found' });
      const unitPrice = req.body.saleType === 'WHOLESALE' ? Number(product.wholesale_price) : Number(product.retail_price);
      deductions[item.productId] ||= { packs: 0, cartons: 0 };
      deductions[item.productId].packs += quantity;
      pricedItems.push({ ...item, quantity, unitPrice });
    }
  }
  const discount = Number(req.body.discount || 0);
  if (!Number.isFinite(discount) || discount < 0) return res.status(400).json({ error: 'Invalid discount' });
  const subtotal = pricedItems.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  if (discount > subtotal) return res.status(400).json({ error: 'Discount cannot exceed subtotal' });
  const total = subtotal - discount;
  if (!isHistoricalSale) {
    for (const [productId, demand] of Object.entries(deductions)) {
      if (!canConsumeStock(inventoryRow(req.body.locationId, productId), demand)) return res.status(400).json({ error: `Insufficient stock in the required unit for ${db.products.find(p => p.id === productId)?.name}` });
    }
  }
  const payments = [];
  for (const p of req.body.payments || []) {
    const method = paymentMethod(p.method);
    const amount = Number(p.amount);
    if (!method || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Each payment must use an active method and a positive amount' });
    const referenceCode = paymentReference(p, method.name);
    if (referenceCode === null) return res.status(400).json({ error: `${method.name} confirmation code is required` });
    payments.push({ method: method.name, amount, referenceCode, verificationStatus: 'manually_recorded', recordedBy: req.user.id, recordedAt: new Date().toISOString() });
  }
  const allocated = payments.reduce((sum, p) => sum + p.amount, 0);
  if (Math.abs(allocated - total) > 0.01) return res.status(400).json({ error: 'Payments and authorized credit must add up to the sale total' });
  const creditAmount = payments.filter(p => p.method.toLowerCase() === 'credit').reduce((sum, p) => sum + p.amount, 0);
  if (creditAmount) {
    if (!canAuthorizeCredit(req.user)) return res.status(403).json({ error: 'You are not authorized to approve credit sales' });
    const customer = db.customers.find(c => c.id === req.body.customerId);
    if (!customer) return res.status(400).json({ error: 'A customer is required for a credit sale' });
    const currentCredit = db.sales.filter(s => s.customerId === customer.id).reduce((sum, s) => sum + Number(s.balanceDue || 0), 0);
    if (creditAmount + currentCredit > Number(customer.credit_limit || 0)) return res.status(400).json({ error: 'Credit sale exceeds the customer credit limit' });
  }
  let receiptNumber;
  try {
    const receiptYear = isHistoricalSale ? historicalDate.slice(0, 4) : String(new Date().getFullYear());
    receiptNumber = await allocateReceiptNumber(database, Number(receiptYear));
  } catch (error) {
    console.error('Unable to allocate a unique receipt number:', error);
    return res.status(500).json({ error: 'A unique receipt number could not be allocated. No sale was completed; please retry.' });
  }
  if (!isHistoricalSale) {
    for (const [productId, demand] of Object.entries(deductions)) {
      consumeStock(inventoryRow(req.body.locationId, productId), demand);
    }
  }
  const recordedAt = new Date().toISOString();
  const saleCreatedAt = isHistoricalSale ? `${historicalDate}T12:00:00.000Z` : recordedAt;
  const sale = {
    id: id('SALE'), receipt_number: receiptNumber,
    locationId: req.body.locationId, customerId: req.body.customerId || null, saleType: req.body.saleType,
    locationName: db.locations.find(location => location.id === req.body.locationId)?.name || '',
    customerName: db.customers.find(customer => customer.id === req.body.customerId)?.name || 'Walk-in customer',
    cashierName: db.users.find(user => user.id === req.user.id)?.name || '',
    companyProfile: { ...(db.companyProfile || { name: 'Dreams Sanitary Panties', phone: '', email: '', address: '' }) },
    items: pricedItems.map(item => ({ ...item, name: item.productId ? db.products.find(p => p.id === item.productId)?.name : db.cartons.find(c => c.id === item.cartonId)?.name, size: item.productId ? (db.products.find(p => p.id === item.productId)?.size || '') : '' })),
    payments, discount, subtotal, total, amountPaid: total - creditAmount, balanceDue: creditAmount,
    paymentStatus: creditAmount ? 'Credit outstanding' : 'Paid', status: 'Completed',
    cashierId: req.user.id, created_at: saleCreatedAt, recorded_at: recordedAt, historicalEntry: isHistoricalSale
  };
  db.sales.push(sale); save();
  audit(req, isHistoricalSale ? 'HISTORICAL_SALE_RECORDED' : 'SALE_COMPLETED', sale.receipt_number, { saleDate: historicalDate || null, stockAdjusted: !isHistoricalSale });
  res.status(201).json(sale);
});
const receiptResponse = sale => ({
  ...sale,
  location_name: sale.locationName || db.locations.find(location => location.id === sale.locationId)?.name || '',
  cashier_name: sale.cashierName || db.users.find(user => user.id === sale.cashierId)?.name || '',
  customer_name: sale.customerName || db.customers.find(customer => customer.id === sale.customerId)?.name || 'Walk-in customer',
  companyProfile: sale.companyProfile || db.companyProfile || { name: 'Dreams Sanitary Panties', phone: '', email: '', address: '' }
});
app.get('/api/receipts', (req, res) => {
  res.json(db.sales.filter(sale => canAccessLocation(req.user, sale.locationId)).map(receiptResponse));
});
app.get('/api/receipts/:receiptId', (req, res) => {
  const sale = db.sales.find(entry => entry.id === req.params.receiptId || entry.receipt_number === req.params.receiptId);
  if (!sale) return res.status(404).json({ error: 'Receipt not found' });
  if (!canAccessLocation(req.user, sale.locationId)) return res.status(403).json({ error: 'You do not have access to this receipt' });
  res.json(receiptResponse(sale));
});
app.post('/api/receipts/:receiptId/print', (req, res) => {
  const sale = db.sales.find(entry => entry.id === req.params.receiptId || entry.receipt_number === req.params.receiptId);
  if (!sale) return res.status(404).json({ error: 'Receipt not found' });
  if (!canAccessLocation(req.user, sale.locationId)) return res.status(403).json({ error: 'You do not have access to this receipt' });
  audit(req, 'RECEIPT_PRINT_REQUESTED', sale.receipt_number);
  res.json({ printRequested: true, receiptNumber: sale.receipt_number });
});
app.post('/api/sales/:id/payments', (req, res) => {
  const sale = db.sales.find(s => s.id === req.params.id);
  if (!sale) return res.status(404).json({ error: 'Sale not found' });
  if (!canAccessLocation(req.user, sale.locationId)) return res.status(403).json({ error: 'You do not have access to this sale' });
  if (Number(sale.balanceDue || 0) <= 0) return res.status(409).json({ error: 'Sale has no outstanding balance' });
  const method = paymentMethod(req.body.method);
  const amount = Number(req.body.amount);
  if (!method || method.name.toLowerCase() === 'credit' || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Choose an active collection method and enter a positive amount' });
  }
  const referenceCode = paymentReference(req.body, method.name);
  if (referenceCode === null) return res.status(400).json({ error: `${method.name} confirmation code is required` });
  if (amount > Number(sale.balanceDue)) return res.status(400).json({ error: 'Collection exceeds the outstanding balance' });
  sale.payments.push({ method: method.name, amount, referenceCode, verificationStatus: 'manually_recorded', recordedBy: req.user.id, recordedAt: new Date().toISOString() });
  sale.amountPaid = Number(sale.amountPaid || 0) + amount; sale.balanceDue -= amount;
  sale.paymentStatus = sale.balanceDue <= 0.01 ? 'Paid' : 'Credit outstanding';
  if (sale.balanceDue <= 0.01) sale.balanceDue = 0;
  save(); audit(req, 'CREDIT_BALANCE_COLLECTED', sale.receipt_number, { method: method.name, amount });
  res.status(201).json(sale);
});

app.get('/api/orders', (req, res) => {
  releaseExpiredReservations();
  res.json(db.orders.filter(o => canAccessLocation(req.user, o.locationId)
    && (req.query.includeArchived === 'true' || !o.archivedAt)).map(o => ({
  ...o, customer_name: db.customers.find(c => c.id === o.customerId)?.name, customer_phone: db.customers.find(c => c.id === o.customerId)?.phone || '',
  location_name: db.locations.find(l => l.id === o.locationId)?.name,
  assigned_employee_name: db.users.find(u => u.id === o.assignedEmployeeId)?.name || ''
  })));
});
app.post('/api/orders', async (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.some(l => l.id === req.body.locationId && l.active !== false)) return res.status(400).json({ error: 'Active fulfilment location not found' });
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'At least one order item is required' });
  const source = String(req.body.source || '').trim();
  if (!source) return res.status(400).json({ error: 'Order source is required' });
  if (req.body.customerId && !db.customers.some(c => c.id === req.body.customerId && !c.archivedAt)) return res.status(400).json({ error: 'Customer not found or is archived' });
  const saleType = req.body.saleType === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
  const items = [];
  for (const input of req.body.items) {
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Order quantities must be positive whole numbers' });
    if (input.cartonId) {
      const carton = db.cartons.find(c => c.id === input.cartonId);
      if (!carton) return res.status(400).json({ error: 'Carton not found' });
      if (!has24Packs(carton)) return res.status(400).json({ error: `Carton ${carton.name} must contain exactly 24 packs` });
      if (!isProductCarton(carton)) return res.status(400).json({ error: `Carton ${carton.name} must contain 24 packs of one product so sealed-carton stock can be tracked` });
      items.push({ cartonId: carton.id, name: carton.name, unit: 'Carton', quantity, unitPrice: Number(carton.price) });
    } else {
      const product = db.products.find(p => p.id === input.productId);
      if (!product) return res.status(400).json({ error: 'Product not found' });
      items.push({ productId: product.id, name: product.name, size: product.size || '', unit: 'Pack', quantity, unitPrice: Number(saleType === 'WHOLESALE' ? product.wholesale_price : product.retail_price) });
    }
  }
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const discount = Number(req.body.discount || 0);
  const deliveryCharge = Number(req.body.deliveryCharge || 0);
  if (!Number.isFinite(discount) || discount < 0 || discount > subtotal || !Number.isFinite(deliveryCharge) || deliveryCharge < 0) {
    return res.status(400).json({ error: 'Discount or delivery charge is invalid' });
  }
  let orderNumber;
  try {
    orderNumber = await allocateOrderNumber(database, new Date().getFullYear());
  } catch (error) {
    console.error('Unable to allocate a unique order number:', error);
    return res.status(500).json({ error: 'A unique order number could not be allocated. No order was created; please retry.' });
  }
  const order = {
    id: id('ORD'), order_number: orderNumber,
    customerId: req.body.customerId || null, locationId: req.body.locationId, source, saleType,
    items, subtotal, discount, deliveryCharge, total: subtotal - discount + deliveryCharge,
    payment_status: 'Awaiting payment', amount_paid: 0, payments: [], status: 'New',
    reserveStock: req.body.reserveStock === true, reservationStatus: 'None',
    assignedEmployeeId: req.body.assignedEmployeeId || req.user.id,
    deliveryDetails: req.body.deliveryDetails || '', notes: req.body.notes || '',
    transactionHistory: [], created_at: new Date().toISOString()
  };
  if (!db.users.some(u => u.id === order.assignedEmployeeId && u.active !== false && !u.archivedAt)) return res.status(400).json({ error: 'Select an active employee' });
  logOrder(order, req, 'Order created', { source, fulfilmentLocationId: order.locationId });
  db.orders.push(order); save(); audit(req, 'ORDER_CREATED', order.order_number);
  res.status(201).json(order);
});
app.patch('/api/orders/:id', (req, res) => {
  const order = db.orders.find(entry => entry.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canAccessLocation(req.user, order.locationId)) return res.status(403).json({ error: 'You do not have access to this order' });
  if (order.status !== 'New' || Number(order.amount_paid || 0) > 0 || order.reservationStatus === 'Reserved') {
    return res.status(409).json({ error: 'Only new, unpaid orders without a stock reservation can be edited' });
  }
  const customerId = String(req.body.customerId ?? order.customerId ?? '');
  if (customerId && !db.customers.some(customer => customer.id === customerId && !customer.archivedAt)) return res.status(400).json({ error: 'Customer not found or is archived' });
  const locationId = String(req.body.locationId ?? order.locationId);
  if (!canAccessLocation(req.user, locationId) || !db.locations.some(location => location.id === locationId && location.active !== false)) return res.status(403).json({ error: 'Orders must use an accessible active fulfilment location' });
  const source = String(req.body.source ?? order.source).trim();
  const assignedEmployeeId = String(req.body.assignedEmployeeId ?? order.assignedEmployeeId);
  if (!source) return res.status(400).json({ error: 'Order source is required' });
  if (!db.users.some(user => user.id === assignedEmployeeId && user.active !== false && !user.archivedAt)) return res.status(400).json({ error: 'Select an active assigned employee' });
  const saleType = req.body.saleType === 'WHOLESALE' ? 'WHOLESALE' : req.body.saleType === 'RETAIL' ? 'RETAIL' : order.saleType;
  const inputs = req.body.items ?? order.items;
  if (!Array.isArray(inputs) || !inputs.length) return res.status(400).json({ error: 'At least one order item is required' });
  const items = [];
  for (const input of inputs) {
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Order quantities must be positive whole numbers' });
    if (input.cartonId) {
      const carton = db.cartons.find(entry => entry.id === input.cartonId);
      if (!carton || !isProductCarton(carton)) return res.status(400).json({ error: 'Select a valid active carton configuration' });
      items.push({ cartonId: carton.id, name: carton.name, unit: 'Carton', quantity, unitPrice: Number(carton.price) });
    } else {
      const product = db.products.find(entry => entry.id === input.productId && !entry.archivedAt);
      if (!product) return res.status(400).json({ error: 'Select a valid active product' });
      items.push({ productId: product.id, name: product.name, size: product.size || '', unit: 'Pack', quantity, unitPrice: Number(saleType === 'WHOLESALE' ? product.wholesale_price : product.retail_price) });
    }
  }
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const discount = Number(req.body.discount ?? order.discount ?? 0);
  const deliveryCharge = Number(req.body.deliveryCharge ?? order.deliveryCharge ?? 0);
  if (!Number.isFinite(discount) || discount < 0 || discount > subtotal || !Number.isFinite(deliveryCharge) || deliveryCharge < 0) {
    return res.status(400).json({ error: 'Discount or delivery charge is invalid' });
  }
  Object.assign(order, {
    customerId: customerId || null, locationId, source, saleType, items, subtotal,
    discount, deliveryCharge, total: subtotal - discount + deliveryCharge,
    assignedEmployeeId, deliveryDetails: String(req.body.deliveryDetails ?? order.deliveryDetails ?? '').trim(),
    notes: String(req.body.notes ?? order.notes ?? '').trim(), updated_at: new Date().toISOString()
  });
  logOrder(order, req, 'Order details edited');
  save(); audit(req, 'ORDER_UPDATED', order.order_number);
  res.json(order);
});
app.patch('/api/orders/:id/status', (req, res) => {
  const order = db.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.archivedAt) return res.status(409).json({ error: 'Archived orders cannot be changed; restore the order first' });
  if (!canAccessLocation(req.user, order.locationId)) return res.status(403).json({ error: 'You do not have access to this order' });
  const status = String(req.body.status || '');
  if (!orderStatuses.includes(status)) return res.status(400).json({ error: 'Invalid order status' });
  if (order.status === 'Cancelled' || order.status === 'Completed') return res.status(409).json({ error: 'This order is already closed' });
  if (status === 'Paid' && order.payment_status !== 'Paid') return res.status(409).json({ error: 'Record full payment before marking this order paid' });
  if (status === 'Partially paid' && order.payment_status !== 'Partially paid') return res.status(409).json({ error: 'Record a partial payment before applying this status' });
  if (status === 'Confirmed' && order.reserveStock && order.reservationStatus !== 'Reserved') {
    try { changeOrderReservation(order); } catch (e) { return res.status(400).json({ error: e.message }); }
    order.reservationStatus = 'Reserved';
    order.reservationExpiresAt = db.reservationExpiryHours === null ? null : new Date(Date.now() + db.reservationExpiryHours * 60 * 60 * 1000).toISOString();
  }
  if (status === 'Dispatched') {
    if (order.status !== 'Ready for dispatch') return res.status(409).json({ error: 'Order must be ready for dispatch first' });
    const creditError = validateOrderCredit(order);
    if (creditError) return res.status(400).json({ error: creditError });
    try { fulfillOrderStock(order); }
    catch (e) { return res.status(order.reservationStatus === 'Reserved' ? 409 : 400).json({ error: e.message }); }
    order.reservationStatus = 'Fulfilled';
  }
  if (status === 'Delivered' && order.status !== 'Dispatched') return res.status(409).json({ error: 'Only dispatched orders can be marked delivered' });
  if (status === 'Completed' && order.status === 'Ready for collection') {
    const creditError = validateOrderCredit(order);
    if (creditError) return res.status(400).json({ error: creditError });
    try { fulfillOrderStock(order); }
    catch (e) { return res.status(order.reservationStatus === 'Reserved' ? 409 : 400).json({ error: e.message }); }
    order.reservationStatus = 'Fulfilled';
  } else if (status === 'Completed' && order.status !== 'Delivered') {
    return res.status(409).json({ error: 'Order must be delivered or collected before completion' });
  }
  if (status === 'Cancelled' && (['Dispatched', 'Delivered'].includes(order.status) || order.reservationStatus === 'Fulfilled')) {
    return res.status(409).json({ error: 'Fulfilled orders cannot be cancelled' });
  }
  if (status === 'Cancelled' && order.reservationStatus === 'Reserved') {
    changeOrderReservation(order, true); order.reservationStatus = 'Released';
  }
  const previousStatus = order.status;
  order.status = status;
  logOrder(order, req, 'Status changed', { from: previousStatus, to: status });
  save(); audit(req, 'ORDER_STATUS_CHANGED', order.order_number, { from: previousStatus, to: status });
  res.json(order);
});
app.post('/api/orders/:id/payments', (req, res) => {
  const order = db.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.archivedAt) return res.status(409).json({ error: 'Archived orders cannot receive payments; restore the order first' });
  if (!canAccessLocation(req.user, order.locationId)) return res.status(403).json({ error: 'You do not have access to this order' });
  if (order.status === 'Cancelled') return res.status(409).json({ error: 'Cancelled orders cannot receive payments' });
  const method = paymentMethod(req.body.method);
  const amount = Number(req.body.amount);
  if (!method || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Choose an active payment method and enter a positive amount' });
  if (method.name.toLowerCase() === 'credit') return res.status(400).json({ error: 'Credit allocations must be authorized at POS' });
  const referenceCode = paymentReference(req.body, method.name);
  if (referenceCode === null) return res.status(400).json({ error: `${method.name} confirmation code is required` });
  const outstanding = Number(order.total) - Number(order.amount_paid || 0);
  if (amount > outstanding) return res.status(400).json({ error: 'Payment exceeds the outstanding order balance' });
  order.payments.push({ method: method.name, amount, referenceCode, verificationStatus: 'manually_recorded', recordedBy: req.user.id, recordedAt: new Date().toISOString() });
  order.amount_paid = Number(order.amount_paid || 0) + amount;
  order.payment_status = order.amount_paid >= order.total ? 'Paid' : 'Partially paid';
  if (order.payment_status === 'Paid' && ['New', 'Pending confirmation', 'Awaiting payment', 'Partially paid'].includes(order.status)) order.status = 'Paid';
  logOrder(order, req, 'Payment recorded', { method: method.name, amount, verificationStatus: 'manually_recorded' });
  save(); audit(req, 'ORDER_PAYMENT_RECORDED', order.order_number, { method: method.name, amount });
  res.status(201).json(order);
});

app.get('/api/dashboard', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const sales = locationScope(req.user)(db.sales);
  const inventory = locationScope(req.user)(db.inventory);
  const orders = locationScope(req.user)(db.orders);
  const todaySales = sales.filter(s => s.created_at.slice(0, 10) === today);
  const totalPacks = inventory.reduce((sum, r) => sum + r.quantity - r.reserved_quantity, 0);
  const lowStockCount = inventory.filter(r => r.quantity - r.reserved_quantity <= r.reorder_level).length;
  const salesTrend = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - offset);
    const key = date.toISOString().slice(0, 10);
    salesTrend.push({ name: date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }), sales: sales.filter(s => s.created_at.slice(0, 10) === key).reduce((sum, s) => sum + Number(s.total), 0) });
  }
  res.json({ totalPacks, lowStockCount, salesTrend, sales: { today_sales: todaySales.reduce((sum, s) => sum + s.total, 0), today_transactions: todaySales.length }, orderStatuses: ['New', 'Processing', 'Completed'].map(status => ({ status, count: orders.filter(o => o.status === status).length })) });
});

app.get('/api/accounting', (req, res) => {
  const { from, to } = req.query;
  const validDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const parsed = new Date(`${value}T12:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!validDate(from) || !validDate(to) || from > to) {
    return res.status(400).json({ error: 'Select a valid start and end date; the start date must not be after the end date' });
  }
  const inPeriod = value => {
    const date = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= from && date <= to;
  };
  const sales = locationScope(req.user)(db.sales);
  const orders = locationScope(req.user)(db.orders);
  const inventory = locationScope(req.user)(db.inventory);
  const products = new Map(db.products.map(product => [product.id, product]));
  const stock = inventory.reduce((totals, row) => {
    const product = products.get(row.product_id);
    if (!product || product.archivedAt) return totals;
    const packs = Number(row.quantity ?? (Number(row.carton_quantity || 0) * PACKS_PER_CARTON + Number(row.loose_pack_quantity || 0)));
    const cartons = Number(row.carton_quantity || 0);
    totals.cartons += cartons;
    totals.packs += packs;
    totals.retailValue += packs * Number(product.retail_price || 0);
    totals.wholesaleValue += packs * Number(product.wholesale_price || 0);
    return totals;
  }, { cartons: 0, packs: 0, retailValue: 0, wholesaleValue: 0 });

  const completedSales = sales.filter(sale => sale.status === 'Completed' && inPeriod(sale.created_at));
  const completedOrders = orders.filter(order => order.status === 'Completed' && inPeriod(order.created_at));
  const revenue = completedSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0)
    + completedOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  let collected = 0;
  const addCollections = records => {
    for (const record of records) {
      const entries = Array.isArray(record.payments) ? record.payments : [];
      if (entries.length) {
        for (const payment of entries) {
          if (String(payment.method || '').trim().toLowerCase() === 'credit') continue;
          if (inPeriod(payment.recordedAt || payment.recorded_at || record.created_at)) collected += Number(payment.amount || 0);
        }
      } else if (inPeriod(record.created_at)) {
        collected += Number(record.amountPaid ?? record.amount_paid ?? 0);
      }
    }
  };
  addCollections(sales);
  addCollections(orders);

  const accessibleLocations = new Set(db.locations.filter(location => canAccessLocation(req.user, location.id)).map(location => location.id));
  const refunds = db.refunds.filter(refund => {
    const returned = db.returns.find(entry => entry.id === refund.returnId);
    return returned && accessibleLocations.has(returned.locationId) && refund.status === 'Processed' && inPeriod(refund.processed_at);
  }).reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
  const salesReceivable = sales.reduce((sum, sale) => sum + Math.max(0, Number(sale.balanceDue || 0)), 0);
  const orderReceivable = orders.filter(order => order.status !== 'Cancelled')
    .reduce((sum, order) => sum + Math.max(0, Number(order.total || 0) - Number(order.amount_paid || 0)), 0);
  const daily = new Map();
  for (const sale of completedSales) daily.set(String(sale.created_at).slice(0, 10), (daily.get(String(sale.created_at).slice(0, 10)) || 0) + Number(sale.total || 0));
  for (const order of completedOrders) daily.set(String(order.created_at).slice(0, 10), (daily.get(String(order.created_at).slice(0, 10)) || 0) + Number(order.total || 0));

  res.json({
    period: { from, to },
    stock,
    sales: { revenue, transactions: completedSales.length + completedOrders.length },
    payments: { collected, refunds, netCollected: collected - refunds },
    receivables: { sales: salesReceivable, orders: orderReceivable, total: salesReceivable + orderReceivable },
    dailySales: [...daily.entries()].sort(([first], [second]) => first.localeCompare(second)).map(([date, amount]) => ({ date, amount }))
  });
});

app.get('/api/expenses', (req, res) => res.json(db.expenses.filter(expense => req.query.includeArchived === 'true' || !expense.archivedAt)));
app.post('/api/expenses', (req, res) => {
  const amount = Number(req.body.amount);
  if (!String(req.body.category || '').trim() || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Expense category and a positive amount are required' });
  const expense = { id: id('EXP'), reference: ref('EXP'), category: String(req.body.category).trim(), amount, description: String(req.body.description || '').trim(), status: 'Pending', expense_date: new Date().toISOString() };
  db.expenses.push(expense); save(); audit(req, 'EXPENSE_RECORDED', expense.reference);
  res.status(201).json(expense);
});
app.patch('/api/expenses/:id', (req, res) => {
  const expense = db.expenses.find(entry => entry.id === req.params.id);
  if (!expense) return res.status(404).json({ error: 'Expense not found' });
  if (expense.status !== 'Pending') return res.status(409).json({ error: 'Only pending expenses can be edited' });
  const category = String(req.body.category ?? expense.category ?? '').trim();
  const amount = Number(req.body.amount ?? expense.amount);
  if (!category || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Expense category and a positive amount are required' });
  Object.assign(expense, { category, amount, description: String(req.body.description ?? expense.description ?? '').trim(), updated_at: new Date().toISOString() });
  save(); audit(req, 'EXPENSE_UPDATED', expense.reference);
  res.json(expense);
});
app.get('/api/tasks', (req, res) => {
  const canViewTeamTasks = canManageSettings(req.user) || hasPermission(req.user, 'employees.read');
  const tasks = db.tasks.filter(task => {
    const assignee = db.users.find(user => user.id === task.assignedTo);
    const creator = db.users.find(user => user.id === task.created_by);
    return (canViewTeamTasks || task.assignedTo === req.user.id || task.created_by === req.user.id)
      && (req.query.includeArchived === 'true' || !task.archivedAt)
      && canAccessLocation(req.user, assignee?.locationId || creator?.locationId);
  });
  res.json(tasks.map(task => ({ ...task, assigned_name: db.users.find(user => user.id === task.assignedTo)?.name })));
});
app.post('/api/tasks', async (req, res) => {
  const title = String(req.body.title || '').trim();
  const assignedTo = String(req.body.assignedTo || '');
  if (!title) return res.status(400).json({ error: 'Task title is required' });
  const assignee = assignedTo ? db.users.find(user => user.id === assignedTo && user.active !== false) : null;
  if (assignedTo && !assignee) return res.status(400).json({ error: 'Select an active task assignee' });
  if (assignee && !canAccessLocation(req.user, assignee.locationId)) return res.status(403).json({ error: 'You cannot assign tasks to a user outside your business location' });
  if (req.body.sendEmail === true && !assignee) return res.status(400).json({ error: 'Assign the task to a user before sending email' });
  if (req.body.sendEmail === true && !(assignee.personalEmail || assignee.email)) return res.status(400).json({ error: 'The assignee does not have a personal email address' });
  const task = {
    id: id('TASK'), title, description: String(req.body.description || '').trim(), assignedTo: assignee?.id || null,
    priority: ['Low', 'Medium', 'High'].includes(req.body.priority) ? req.body.priority : 'Medium',
    deadline: req.body.deadline || null, status: 'Pending', created_by: req.user.id, created_at: new Date().toISOString()
  };
  db.tasks.push(task);
  let announcement = null;
  if (req.body.publishAnnouncement === true) {
    announcement = {
      id: id('ANN'), title: `New task: ${task.title}`,
      body: `${task.description || 'A new task has been assigned.'}${assignee ? `\nAssigned to: ${assignee.name}` : ''}${task.deadline ? `\nDeadline: ${task.deadline}` : ''}`,
      published_name: db.users.find(user => user.id === req.user.id)?.name || 'Management',
      published_by: req.user.id, published_at: task.created_at, sourceTaskId: task.id, replies: []
    };
    db.announcements.push(announcement);
  }
  save(); audit(req, 'TASK_CREATED', task.id, { announcementId: announcement?.id || null });
  if (req.body.sendEmail === true) {
    try {
      await sendTaskEmail(task);
    } catch (error) {
      const emailError = error.message.startsWith('Email delivery is not configured.')
        ? error.message
        : 'Email delivery failed. Check the SMTP configuration and server logs.';
      console.error(`Task email delivery failed for ${task.id}:`, error);
      task.emailStatus = 'Failed'; task.emailError = emailError; save(); audit(req, 'TASK_EMAIL_FAILED', task.id);
      return res.status(502).json({ error: `Task was created, but its email could not be sent: ${emailError}`, task, announcement, emailSent: false });
    }
  }
  res.status(201).json({ task, announcement, emailSent: req.body.sendEmail === true });
});
app.patch('/api/tasks/:id', (req, res) => {
  const task = db.tasks.find(entry => entry.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const taskLocationId = db.users.find(user => user.id === task.assignedTo)?.locationId
    || db.users.find(user => user.id === task.created_by)?.locationId;
  if (!canAccessLocation(req.user, taskLocationId)) return res.status(403).json({ error: 'You do not have access to this task' });
  if (![task.created_by, task.assignedTo].includes(req.user.id) && !canManageSettings(req.user)) {
    return res.status(403).json({ error: 'Only the task creator, assignee, or a manager may edit this task' });
  }
  const title = String(req.body.title ?? task.title).trim();
  const assignedTo = String(req.body.assignedTo ?? task.assignedTo ?? '');
  const assignee = assignedTo ? db.users.find(user => user.id === assignedTo && user.active !== false && !user.archivedAt) : null;
  const priority = String(req.body.priority ?? task.priority ?? 'Medium');
  const status = String(req.body.status ?? task.status ?? 'Pending');
  const deadline = req.body.deadline === undefined ? task.deadline : req.body.deadline || null;
  if (!title) return res.status(400).json({ error: 'Task title is required' });
  if (assignedTo && !assignee) return res.status(400).json({ error: 'Select an active task assignee' });
  if (assignee && !canAccessLocation(req.user, assignee.locationId)) return res.status(403).json({ error: 'You cannot assign tasks outside your location' });
  if (!['Low', 'Medium', 'High'].includes(priority)) return res.status(400).json({ error: 'Select a valid task priority' });
  if (!['Pending', 'In progress', 'Under review', 'Completed'].includes(status)) return res.status(400).json({ error: 'Select a valid task status' });
  if (deadline && Number.isNaN(new Date(deadline).getTime())) return res.status(400).json({ error: 'Enter a valid task deadline' });
  Object.assign(task, {
    title, description: String(req.body.description ?? task.description ?? '').trim(),
    assignedTo: assignee?.id || null, priority, status, deadline,
    updated_at: new Date().toISOString()
  });
  save(); audit(req, 'TASK_UPDATED', task.id);
  res.json({ ...task, assigned_name: assignee?.name || '' });
});
app.post('/api/tasks/:id/email', async (req, res) => {
  const task = db.tasks.find(entry => entry.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const taskLocationId = db.users.find(user => user.id === task.assignedTo)?.locationId || db.users.find(user => user.id === task.created_by)?.locationId;
  if (!canAccessLocation(req.user, taskLocationId)) return res.status(403).json({ error: 'You do not have access to this task' });
  if (![task.created_by, task.assignedTo].includes(req.user.id) && !canManageSettings(req.user)) return res.status(403).json({ error: 'Only the task creator, assignee, or a system administrator may resend this email' });
  try {
    const recipient = await sendTaskEmail(task);
    audit(req, 'TASK_EMAIL_SENT', task.id, { recipient });
    res.json({ emailSent: true, recipient });
  } catch (error) {
    const emailError = error.message.startsWith('Email delivery is not configured.')
      ? error.message
      : 'Email delivery failed. Check the SMTP configuration and server logs.';
    console.error(`Task email retry failed for ${task.id}:`, error);
    task.emailStatus = 'Failed'; task.emailError = emailError; save(); audit(req, 'TASK_EMAIL_FAILED', task.id);
    res.status(502).json({ error: emailError });
  }
});
app.get('/api/events', (req, res) => res.json(db.events.filter(event => req.query.includeArchived === 'true' || !event.archivedAt)));
app.post('/api/events', (req, res) => {
  const title = String(req.body.title || '').trim();
  const startAt = new Date(req.body.startAt);
  const endAt = req.body.endAt ? new Date(req.body.endAt) : startAt;
  if (!title) return res.status(400).json({ error: 'Event title is required' });
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt < startAt) return res.status(400).json({ error: 'Enter valid event start and end times' });
  const event = {
    id: id('EVT'), title, description: String(req.body.description || '').trim(),
    start_at: startAt.toISOString(), end_at: endAt.toISOString(),
    location: String(req.body.location || '').trim(), event_type: String(req.body.eventType || 'Meeting').trim(),
    attendees: String(req.body.attendees || '').trim(), created_by: req.user.id
  };
  db.events.push(event); save(); audit(req, 'EVENT_CREATED', event.id);
  res.status(201).json(event);
});
app.patch('/api/events/:id', (req, res) => {
  const event = db.events.find(entry => entry.id === req.params.id);
  if (!event) return res.status(404).json({ error: 'Calendar event not found' });
  if (event.created_by !== req.user.id && !canManageSettings(req.user)) return res.status(403).json({ error: 'Only the event organizer or a system administrator may edit this event' });
  const startAt = new Date(req.body.startAt ?? event.start_at);
  const endAt = new Date(req.body.endAt ?? event.end_at ?? event.start_at);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt < startAt) return res.status(400).json({ error: 'Enter valid event start and end times' });
  const title = String(req.body.title ?? event.title).trim();
  if (!title) return res.status(400).json({ error: 'Event title is required' });
  Object.assign(event, {
    title, start_at: startAt.toISOString(), end_at: endAt.toISOString(),
    description: String(req.body.description ?? event.description ?? '').trim(),
    location: String(req.body.location ?? event.location ?? '').trim(),
    event_type: String(req.body.eventType ?? event.event_type ?? 'Meeting').trim(),
    attendees: String(req.body.attendees ?? event.attendees ?? '').trim(),
    updated_at: new Date().toISOString()
  });
  save(); audit(req, 'EVENT_UPDATED', event.id);
  res.json(event);
});
app.delete('/api/events/:id', (req, res) => {
  const index = db.events.findIndex(entry => entry.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Calendar event not found' });
  const event = db.events[index];
  if (event.created_by !== req.user.id && !canManageSettings(req.user)) return res.status(403).json({ error: 'Only the event organizer or a system administrator may cancel this event' });
  event.archivedAt = new Date().toISOString();
  event.archivedBy = req.user.id;
  save(); audit(req, 'EVENT_ARCHIVED', event.id);
  res.json(event);
});
app.get('/api/announcements', (req, res) => res.json(db.announcements
  .filter(announcement => req.query.includeArchived === 'true' || !announcement.archivedAt)
  .map(announcement => {
    const votes = Array.isArray(announcement.votes) ? announcement.votes : [];
    const options = announcement.options || [];
    return {
      ...announcement,
      replies: Array.isArray(announcement.replies) ? announcement.replies : [],
      reactions: Array.isArray(announcement.reactions) ? announcement.reactions : [],
      readBy: Array.isArray(announcement.readBy) ? announcement.readBy : [],
      bookmarkedBy: Array.isArray(announcement.bookmarkedBy) ? announcement.bookmarkedBy : [],
      votes: announcement.anonymous ? [] : votes,
      voteCounts: options.map((_, optionIndex) => votes.filter(vote => vote.optionIndex === optionIndex).length),
      hasVoted: votes.some(vote => vote.userId === req.user.id)
    };
  })));
function createAnnouncementNotifications(title, body, announcementId, excludedUserId = null) {
  return db.users
    .filter(user => user.active !== false && !user.archivedAt && user.id !== excludedUserId)
    .map(user => createNotification(user.id, title, body, announcementId))
    .filter(Boolean);
}
function ownedCommunityAttachments(attachments, userId, existing = []) {
  if (!Array.isArray(attachments) || attachments.length > 5) return null;
  const result = [];
  for (const attachment of attachments) {
    const stored = db.communityAttachments.find(file => file.filename === attachment?.filename && file.uploadedBy === userId)
      || existing.find(file => file.filename === attachment?.filename);
    if (!stored) return null;
    result.push({ ...stored, url: `/api/community/attachments/${stored.filename}` });
  }
  return result;
}
function deliverAnnouncementNotifications(notifications) {
  notifications.forEach(broadcastNotification);
  void sendAnnouncementEmails(notifications).catch(error => {
    console.error('Announcement email notifications failed:', error);
  });
}
app.post('/api/announcements', (req, res) => {
  const title = String(req.body.title || '').trim();
  const body = String(req.body.body || '').trim();
  const type = ['announcement', 'question', 'poll'].includes(req.body.type) ? req.body.type : 'announcement';
  if (!title || !body) return res.status(400).json({ error: 'Announcement title and message are required' });
  const options = Array.isArray(req.body.options) ? req.body.options.map(option => String(option || '').trim()).filter(Boolean) : [];
  if (type === 'poll' && (options.length < 2 || options.length > 10 || new Set(options.map(option => option.toLowerCase())).size !== options.length)) {
    return res.status(400).json({ error: 'Polls need 2–10 unique answer choices' });
  }
  const deadline = req.body.deadline ? new Date(req.body.deadline) : null;
  if (type === 'poll' && deadline && Number.isNaN(deadline.getTime())) return res.status(400).json({ error: 'Enter a valid poll deadline' });
  const attachments = ownedCommunityAttachments(req.body.attachments || [], req.user.id);
  if (!attachments) return res.status(400).json({ error: 'One or more attachments are invalid or were uploaded by another employee' });
  const announcement = {
    id: id('ANN'), type, title, body, published_name: db.users.find(u => u.id === req.user.id)?.name || 'Management',
    published_by: req.user.id, published_at: new Date().toISOString(), important: type === 'announcement' && req.body.important === true, replies: [],
    reactions: [], readBy: [req.user.id], bookmarkedBy: [], attachments
  };
  if (type === 'poll') Object.assign(announcement, { options, anonymous: req.body.anonymous === true, deadline: deadline?.toISOString() || null, votes: [] });
  const notifications = createAnnouncementNotifications(`${announcement.important ? 'Important notice' : 'New announcement'}: ${title}`, body, announcement.id);
  for (const employee of db.users.filter(user => user.active !== false && !user.archivedAt && user.id !== req.user.id)) {
    if (body.toLocaleLowerCase().includes(`@${String(employee.name || '').toLocaleLowerCase()}`)) {
      const notification = createNotification(employee.id, 'You were mentioned', `${announcement.published_name}: ${title}`, announcement.id, '/announcements', 'mentions');
      if (notification) notifications.push(notification);
    }
  }
  db.announcements.push(announcement); save(); audit(req, 'ANNOUNCEMENT_PUBLISHED', announcement.id);
  void latestSave.then(() => deliverAnnouncementNotifications(notifications)).catch(error => {
    console.error('Announcement notifications were not delivered because the announcement could not be saved:', error);
  });
  res.status(201).json(announcement);
});
app.patch('/api/announcements/:id', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  if (announcement.published_by !== req.user.id && !canManageSettings(req.user)) return res.status(403).json({ error: 'Only the announcement author or a manager may edit it' });
  const title = String(req.body.title ?? announcement.title).trim();
  const body = String(req.body.body ?? announcement.body).trim();
  if (!title || !body) return res.status(400).json({ error: 'Announcement title and message are required' });
  const options = req.body.options === undefined ? announcement.options : Array.isArray(req.body.options) ? req.body.options.map(option => String(option || '').trim()).filter(Boolean) : [];
  if (announcement.type === 'poll' && (options.length < 2 || options.length > 10 || new Set(options.map(option => option.toLowerCase())).size !== options.length)) {
    return res.status(400).json({ error: 'Polls need 2–10 unique answer choices' });
  }
  const deadline = req.body.deadline ? new Date(req.body.deadline) : null;
  if (announcement.type === 'poll' && deadline && Number.isNaN(deadline.getTime())) return res.status(400).json({ error: 'Enter a valid poll deadline' });
  if (announcement.type === 'poll' && (announcement.votes || []).length
    && (JSON.stringify(options) !== JSON.stringify(announcement.options) || (req.body.anonymous !== undefined && req.body.anonymous !== announcement.anonymous))) {
    return res.status(409).json({ error: 'Poll choices and anonymity cannot be changed after voting begins' });
  }
  const attachments = req.body.attachments === undefined ? announcement.attachments || [] : ownedCommunityAttachments(req.body.attachments, req.user.id, announcement.attachments || []);
  if (!attachments) return res.status(400).json({ error: 'One or more attachments are invalid or were uploaded by another employee' });
  Object.assign(announcement, {
    title, body, options, attachments,
    important: req.body.important === true,
    ...(announcement.type === 'poll' ? { deadline: deadline?.toISOString() || null, anonymous: req.body.anonymous === true } : {}),
    edited_at: new Date().toISOString()
  });
  save(); audit(req, 'ANNOUNCEMENT_EDITED', announcement.id);
  res.json(announcement);
});
app.post('/api/announcements/:id/replies', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const body = String(req.body.body || '').trim();
  if (!body) return res.status(400).json({ error: 'Reply cannot be empty' });
  const replies = Array.isArray(announcement.replies) ? announcement.replies : (announcement.replies = []);
  const parentReplyId = req.body.parentReplyId || null;
  if (parentReplyId && !replies.some(reply => reply.id === parentReplyId)) return res.status(400).json({ error: 'The reply you are responding to does not exist' });
  const reply = {
    id: id('REPLY'), body, parentReplyId, authorId: req.user.id,
    authorName: db.users.find(user => user.id === req.user.id)?.name || 'Employee',
    createdAt: new Date().toISOString()
  };
  replies.push(reply);
  const parentReply = parentReplyId && replies.find(entry => entry.id === parentReplyId);
  const recipients = new Set([parentReply?.authorId || announcement.published_by].filter(userId => userId && userId !== req.user.id));
  const notifications = [];
  for (const user of db.users.filter(entry => entry.active !== false && !entry.archivedAt && entry.id !== req.user.id)) {
    const mentioned = body.toLocaleLowerCase().includes(`@${String(user.name || '').toLocaleLowerCase()}`);
    if (mentioned) {
      const notification = createNotification(user.id, 'You were mentioned', `${reply.authorName}: ${body}`, announcement.id, '/announcements', 'mentions');
      if (notification) notifications.push(notification);
    } else if (recipients.has(user.id)) {
      const notification = createNotification(user.id, `New reply: ${announcement.title}`, `${reply.authorName}: ${body}`, announcement.id, '/announcements', 'replies');
      if (notification) notifications.push(notification);
    }
  }
  save(); audit(req, 'ANNOUNCEMENT_REPLIED', announcement.id, { replyId: reply.id });
  void latestSave.then(() => deliverAnnouncementNotifications(notifications)).catch(error => {
    console.error('Reply notifications were not delivered because the reply could not be saved:', error);
  });
  res.status(201).json(reply);
});
app.patch('/api/announcements/:id/replies/:replyId', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const reply = (announcement.replies || []).find(entry => entry.id === req.params.replyId);
  if (!reply) return res.status(404).json({ error: 'Reply not found' });
  if (reply.authorId !== req.user.id) return res.status(403).json({ error: 'Only the author can edit this reply' });
  const body = String(req.body.body || '').trim();
  if (!body) return res.status(400).json({ error: 'Reply cannot be empty' });
  Object.assign(reply, { body, editedAt: new Date().toISOString() });
  save(); audit(req, 'ANNOUNCEMENT_REPLY_EDITED', announcement.id, { replyId: reply.id });
  res.json(reply);
});

app.patch('/api/announcements/:id/pin', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  if (!canManageSettings(req.user)) return res.status(403).json({ error: 'Only an authorized manager can pin announcements' });
  announcement.pinnedAt = announcement.pinnedAt ? null : new Date().toISOString();
  announcement.pinnedBy = announcement.pinnedAt ? req.user.id : null;
  save();
  res.json(announcement);
});
app.patch('/api/announcements/:id/bookmark', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  announcement.bookmarkedBy = Array.isArray(announcement.bookmarkedBy) ? announcement.bookmarkedBy : [];
  const index = announcement.bookmarkedBy.indexOf(req.user.id);
  if (index >= 0) announcement.bookmarkedBy.splice(index, 1);
  else announcement.bookmarkedBy.push(req.user.id);
  save();
  res.json({ bookmarked: index < 0 });
});
app.post('/api/announcements/:id/read', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  announcement.readBy = Array.isArray(announcement.readBy) ? announcement.readBy : [];
  if (!announcement.readBy.includes(req.user.id)) announcement.readBy.push(req.user.id);
  save();
  res.json({ readCount: announcement.readBy.length });
});
app.post('/api/announcements/:id/reactions', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const emoji = String(req.body.emoji || '');
  if (!['👍', '❤️', '😂', '👏', '😮', '😢'].includes(emoji)) return res.status(400).json({ error: 'Choose a supported reaction' });
  announcement.reactions = Array.isArray(announcement.reactions) ? announcement.reactions : [];
  const existing = announcement.reactions.findIndex(reaction => reaction.userId === req.user.id && reaction.emoji === emoji);
  if (existing >= 0) announcement.reactions.splice(existing, 1);
  else announcement.reactions.push({ userId: req.user.id, emoji });
  if (existing < 0 && announcement.published_by !== req.user.id) {
    const notification = createNotification(announcement.published_by, 'Someone reacted to your post', `${db.users.find(user => user.id === req.user.id)?.name || 'An employee'} reacted ${emoji}`, announcement.id, '/announcements', 'reactions');
    if (notification) broadcastNotification(notification);
  }
  save();
  res.json(announcement.reactions);
});
app.post('/api/announcements/:id/votes', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id && entry.type === 'poll');
  if (!announcement) return res.status(404).json({ error: 'Poll not found' });
  if (announcement.deadline && new Date(announcement.deadline) <= new Date()) return res.status(409).json({ error: 'Voting for this poll has closed' });
  const optionIndex = Number(req.body.optionIndex);
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= (announcement.options || []).length) return res.status(400).json({ error: 'Select a valid poll choice' });
  announcement.votes = Array.isArray(announcement.votes) ? announcement.votes : [];
  if (announcement.votes.some(vote => vote.userId === req.user.id)) return res.status(409).json({ error: 'You have already voted in this poll' });
  announcement.votes.push({ userId: req.user.id, optionIndex, createdAt: new Date().toISOString() });
  save();
  res.json({ success: true });
});
app.post('/api/announcements/:id/replies/:replyId/reactions', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const reply = (announcement.replies || []).find(entry => entry.id === req.params.replyId);
  if (!reply) return res.status(404).json({ error: 'Comment not found' });
  const emoji = String(req.body.emoji || '');
  if (!['👍', '❤️', '😂', '👏', '😮', '😢'].includes(emoji)) return res.status(400).json({ error: 'Choose a supported reaction' });
  reply.reactions = Array.isArray(reply.reactions) ? reply.reactions : [];
  const existing = reply.reactions.findIndex(reaction => reaction.userId === req.user.id && reaction.emoji === emoji);
  if (existing >= 0) reply.reactions.splice(existing, 1);
  else reply.reactions.push({ userId: req.user.id, emoji });
  if (existing < 0 && reply.authorId !== req.user.id) {
    const notification = createNotification(reply.authorId, 'Someone reacted to your comment', `${db.users.find(user => user.id === req.user.id)?.name || 'An employee'} reacted ${emoji}`, announcement.id, '/announcements', 'reactions');
    if (notification) broadcastNotification(notification);
  }
  save();
  res.json(reply.reactions);
});

app.post('/api/community/attachments', upload.single('file'), async (req, res, next) => {
  if (!hasPermission(req.user, 'announcements.read')) return res.status(403).json({ error: 'You do not have permission to attach files' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const filename = `${randomBytes(16).toString('hex')}${path.extname(req.file.originalname).toLowerCase()}`;
  const attachment = { filename, originalName: path.basename(req.file.originalname), mimetype: req.file.mimetype, size: req.file.size, uploadedBy: req.user.id };
  try {
    await database.query('INSERT INTO dreams_runtime_files (filename, content, content_type, original_name) VALUES ($1, $2, $3, $4)', [filename, req.file.buffer, req.file.mimetype, attachment.originalName]);
    db.communityAttachments.push(attachment);
    save();
    res.status(201).json({ ...attachment, url: `/api/community/attachments/${filename}` });
  } catch (error) {
    next(error);
  }
});
app.get('/api/community/attachments/:filename', async (req, res, next) => {
  const filename = path.basename(req.params.filename);
  const exists = db.announcements.some(post => (post.attachments || []).some(file => file.filename === filename))
    || db.chatConversations.some(conversation => conversation.memberIds.includes(req.user.id)
      && (conversation.messages || []).some(message => (message.attachments || []).some(file => file.filename === filename)));
  if (!exists) return res.status(404).json({ error: 'Attachment not found' });
  try {
    const result = await database.query('SELECT content, content_type, original_name FROM dreams_runtime_files WHERE filename = $1', [filename]);
    if (!result.rowCount) return res.status(404).json({ error: 'Attachment file not found' });
    res.type(result.rows[0].content_type).attachment(result.rows[0].original_name).send(result.rows[0].content);
  } catch (error) {
    next(error);
  }
});

app.get('/api/chat/people', (req, res) => {
  res.json(db.users.filter(user => user.active !== false && !user.archivedAt && user.id !== req.user.id && canAccessLocation(req.user, user.locationId))
    .map(user => ({ id: user.id, name: user.name, role: user.role })));
});
app.get('/api/chat/presence', (req, res) => {
  const now = Date.now();
  res.json(db.users.filter(user => user.active !== false && !user.archivedAt && canAccessLocation(req.user, user.locationId))
    .map(user => {
      const presence = chatPresence.get(user.id);
      return { userId: user.id, name: user.name, online: !!presence && now - new Date(presence.lastSeenAt).getTime() < 45000, typing: !!presence && presence.typingUntil > now, conversationId: presence?.conversationId || null };
    }));
});
app.post('/api/chat/presence', (req, res) => {
  const conversationId = req.body.conversationId || null;
  if (conversationId && !db.chatConversations.some(conversation => conversation.id === conversationId && conversation.memberIds.includes(req.user.id))) {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  chatPresence.set(req.user.id, {
    userId: req.user.id, lastSeenAt: new Date().toISOString(),
    conversationId, typingUntil: req.body.typing ? Date.now() + 5000 : 0
  });
  res.json({ success: true });
});
app.get('/api/chat/conversations', (req, res) => {
  const conversations = db.chatConversations.filter(entry => entry.memberIds.includes(req.user.id));
  res.json(conversations.map(conversation => {
    const members = conversation.memberIds.map(userId => db.users.find(user => user.id === userId)).filter(Boolean).map(user => ({ id: user.id, name: user.name, role: user.role }));
    const messages = conversation.messages || [];
    return {
      id: conversation.id, title: conversation.title, isGroup: conversation.isGroup, members,
      createdAt: conversation.createdAt, lastMessage: messages[messages.length - 1] || null,
      unreadCount: messages.filter(message => message.authorId !== req.user.id && !(message.readBy || []).includes(req.user.id)).length
    };
  }).sort((a, b) => String(b.lastMessage?.createdAt || b.createdAt).localeCompare(String(a.lastMessage?.createdAt || a.createdAt))));
});
app.post('/api/chat/conversations', (req, res) => {
  const memberIds = [...new Set([req.user.id, ...(Array.isArray(req.body.memberIds) ? req.body.memberIds.map(String) : [])])];
  if (memberIds.length < 2 || memberIds.length > 30) return res.status(400).json({ error: 'Select between 1 and 29 colleagues' });
  const members = memberIds.map(userId => db.users.find(user => user.id === userId && user.active !== false && !user.archivedAt));
  if (members.some(user => !user || !canAccessLocation(req.user, user.locationId))) return res.status(400).json({ error: 'One or more selected colleagues are unavailable' });
  const isGroup = memberIds.length > 2 || req.body.isGroup === true;
  if (!isGroup) {
    const existing = db.chatConversations.find(conversation => !conversation.isGroup && conversation.memberIds.length === 2 && memberIds.every(userId => conversation.memberIds.includes(userId)));
    if (existing) return res.json(existing);
  }
  const conversation = {
    id: id('CHAT'), title: isGroup ? String(req.body.title || '').trim().slice(0, 100) : '',
    isGroup, memberIds, createdBy: req.user.id, createdAt: new Date().toISOString(), messages: []
  };
  if (isGroup && !conversation.title) return res.status(400).json({ error: 'Enter a name for the group conversation' });
  db.chatConversations.push(conversation);
  const notifications = memberIds.filter(userId => userId !== req.user.id)
    .map(userId => createNotification(userId, 'You were added to a conversation', isGroup ? conversation.title : db.users.find(user => user.id === req.user.id)?.name || 'A colleague', null, `/messages?conversation=${conversation.id}`, 'messages'))
    .filter(Boolean);
  save();
  notifications.forEach(broadcastNotification);
  res.status(201).json(conversation);
});
app.get('/api/chat/conversations/:id/messages', (req, res) => {
  const conversation = db.chatConversations.find(entry => entry.id === req.params.id && entry.memberIds.includes(req.user.id));
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  let changed = false;
  for (const message of conversation.messages || []) {
    if (message.authorId === req.user.id) continue;
    message.deliveredTo = Array.isArray(message.deliveredTo) ? message.deliveredTo : [];
    message.readBy = Array.isArray(message.readBy) ? message.readBy : [];
    if (!message.deliveredTo.includes(req.user.id)) { message.deliveredTo.push(req.user.id); changed = true; }
    if (!message.readBy.includes(req.user.id)) { message.readBy.push(req.user.id); changed = true; }
  }
  if (changed) save();
  res.json(conversation.messages || []);
});
app.post('/api/chat/conversations/:id/messages', (req, res) => {
  const conversation = db.chatConversations.find(entry => entry.id === req.params.id && entry.memberIds.includes(req.user.id));
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const body = String(req.body.body || '').trim();
  const attachments = ownedCommunityAttachments(req.body.attachments || [], req.user.id);
  if (!attachments) return res.status(400).json({ error: 'One or more attachments are invalid or were uploaded by another employee' });
  if (!body && !attachments.length) return res.status(400).json({ error: 'Enter a message or attach a file' });
  const replyTo = req.body.replyTo || null;
  if (replyTo && !(conversation.messages || []).some(message => message.id === replyTo)) return res.status(400).json({ error: 'The message you are replying to no longer exists' });
  const message = {
    id: id('MSG'), body, attachments, replyTo, authorId: req.user.id,
    authorName: db.users.find(user => user.id === req.user.id)?.name || 'Employee',
    createdAt: new Date().toISOString(), deliveredTo: [req.user.id], readBy: [req.user.id], reactions: []
  };
  conversation.messages = Array.isArray(conversation.messages) ? conversation.messages : [];
  conversation.messages.push(message);
  const notifications = conversation.memberIds.filter(userId => userId !== req.user.id).map(userId => {
    const target = db.users.find(user => user.id === userId);
    const mentioned = target && body.toLocaleLowerCase().includes(`@${String(target.name || '').toLocaleLowerCase()}`);
    return createNotification(userId, mentioned ? 'You were mentioned in chat' : `Message from ${message.authorName}`, mentioned ? body : body || 'Sent an attachment', null, `/messages?conversation=${conversation.id}`, mentioned ? 'mentions' : 'messages');
  }).filter(Boolean);
  save();
  notifications.forEach(broadcastNotification);
  res.status(201).json(message);
});
app.post('/api/chat/conversations/:id/messages/:messageId/reactions', (req, res) => {
  const conversation = db.chatConversations.find(entry => entry.id === req.params.id && entry.memberIds.includes(req.user.id));
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const message = (conversation.messages || []).find(entry => entry.id === req.params.messageId);
  if (!message) return res.status(404).json({ error: 'Message not found' });
  const emoji = String(req.body.emoji || '');
  if (!['👍', '❤️', '😂', '👏', '😮', '😢'].includes(emoji)) return res.status(400).json({ error: 'Choose a supported reaction' });
  message.reactions = Array.isArray(message.reactions) ? message.reactions : [];
  const existing = message.reactions.findIndex(reaction => reaction.userId === req.user.id && reaction.emoji === emoji);
  if (existing >= 0) message.reactions.splice(existing, 1);
  else message.reactions.push({ userId: req.user.id, emoji });
  if (existing < 0 && message.authorId !== req.user.id) {
    const notification = createNotification(message.authorId, 'Someone reacted to your message', `${db.users.find(user => user.id === req.user.id)?.name || 'An employee'} reacted ${emoji}`, null, `/messages?conversation=${conversation.id}`, 'reactions');
    if (notification) broadcastNotification(notification);
  }
  save();
  res.json(message.reactions);
});

app.post('/api/documents', upload.single('file'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const filename = `${randomBytes(16).toString('hex')}${path.extname(req.file.originalname).toLowerCase()}`;
  const document = { filename, originalName: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size, path: `/api/documents/${filename}`, uploadedAt: new Date().toISOString(), uploadedBy: req.user.id, storage: 'database' };
  try {
    await database.query(
      'INSERT INTO dreams_runtime_files (filename, content, content_type, original_name) VALUES ($1, $2, $3, $4)',
      [document.filename, req.file.buffer, document.mimetype, document.originalName]
    );
    db.documents.push(document); save(); audit(req, 'DOCUMENT_UPLOADED', document.filename);
    res.status(201).json(document);
  } catch (error) {
    return next(error);
  }
});
app.get('/api/documents', (req, res) => res.json(db.documents.filter(document => req.query.includeArchived === 'true' || !document.archivedAt)));
app.patch('/api/documents/:filename', (req, res) => {
  const document = db.documents.find(entry => entry.filename === req.params.filename);
  if (!document) return res.status(404).json({ error: 'Document not found' });
  if (document.uploadedBy && document.uploadedBy !== req.user.id && !canManageSettings(req.user)) {
    return res.status(403).json({ error: 'Only the document uploader or a manager may rename this file' });
  }
  const originalName = String(req.body.originalName ?? document.originalName).trim();
  if (!originalName) return res.status(400).json({ error: 'Document name is required' });
  document.originalName = originalName;
  document.updatedAt = new Date().toISOString();
  save(); audit(req, 'DOCUMENT_RENAMED', document.filename, { originalName });
  res.json(document);
});
app.get('/api/documents/:filename', async (req, res, next) => {
  const document = db.documents.find(entry => entry.filename === req.params.filename);
  if (!document) return res.status(404).json({ error: 'Document not found' });
  try {
    const result = await database.query('SELECT content, content_type FROM dreams_runtime_files WHERE filename = $1', [document.filename]);
    if (!result.rowCount) return res.status(404).json({ error: 'Document file not found in PostgreSQL storage' });
    res.attachment(document.originalName);
    res.type(result.rows[0].content_type);
    return res.send(result.rows[0].content);
  } catch (error) {
    return next(error);
  }
});

app.get('/api/stock-adjustments', (req, res) => res.json(locationScope(req.user)(db.stockAdjustments).map(a => ({ ...a, location_name: db.locations.find(l => l.id === a.locationId)?.name }))));
app.post('/api/stock-adjustments', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.some(location => location.id === req.body.locationId)) return res.status(400).json({ error: 'Select a valid location' });
  const reason = String(req.body.reason || '').trim();
  const items = Array.isArray(req.body.items) ? req.body.items.map(item => ({
    productId: String(item.productId || '').trim(),
    newCartons: item.newCartons === undefined ? undefined : Number(item.newCartons),
    newPacks: item.newPacks === undefined ? undefined : Number(item.newPacks),
    newQuantity: Number(item.newQuantity),
    notes: String(item.notes || '').trim()
  })) : [];
  if (!reason || !items.length) return res.status(400).json({ error: 'Enter an adjustment reason and add at least one product' });
  if (items.some(item => !item.productId || !db.products.some(product => product.id === item.productId)
    || ((item.newCartons !== undefined || item.newPacks !== undefined)
      ? item.newCartons === undefined || item.newPacks === undefined
        || !Number.isInteger(item.newCartons) || item.newCartons < 0
        || !Number.isInteger(item.newPacks) || item.newPacks < 0
      : !Number.isInteger(item.newQuantity) || item.newQuantity < 0))) {
    return res.status(400).json({ error: 'Each item must use a valid product and non-negative whole carton and pack quantities, or a non-negative whole pack total' });
  }
  for (const item of items) {
    if (item.newCartons !== undefined) item.newQuantity = item.newCartons * PACKS_PER_CARTON + item.newPacks;
  }
  if (new Set(items.map(item => item.productId)).size !== items.length) {
    return res.status(409).json({ error: 'A product can only appear once in a stock adjustment. Update its existing row instead.' });
  }
  const adjustment = { id: id('ADJ'), reference: ref('ADJ'), locationId: req.body.locationId, reason, items, status: 'Pending', created_at: new Date().toISOString() };
  db.stockAdjustments.push(adjustment); save(); audit(req, 'STOCK_ADJUSTMENT_CREATED', adjustment.reference);
  res.status(201).json(adjustment);
});
app.patch('/api/stock-adjustments/:id/approve', (req, res) => {
  const adjustment = db.stockAdjustments.find(a => a.id === req.params.id);
  if (!adjustment) return res.status(404).json({ error: 'Adjustment not found' });
  if (!canAccessLocation(req.user, adjustment.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (adjustment.status === 'Approved') return res.status(409).json({ error: 'Adjustment already approved' });
  for (const item of adjustment.items || []) {
    const hasUnitCounts = item.newCartons !== undefined && item.newPacks !== undefined;
    const total = hasUnitCounts
      ? Number(item.newCartons) * PACKS_PER_CARTON + Number(item.newPacks)
      : Number(item.newQuantity);
    if (!db.products.some(product => product.id === item.productId) || !Number.isInteger(total) || total < 0) return res.status(400).json({ error: 'Adjustment quantities must be valid non-negative whole numbers' });
    const row = inventoryRow(adjustment.locationId, item.productId);
    if (row && total < row.reserved_quantity) return res.status(409).json({ error: 'Adjusted stock cannot be lower than reserved stock' });
    if (row && hasUnitCounts && item.newCartons < row.reserved_cartons) return res.status(409).json({ error: 'Adjusted cartons cannot be lower than reserved cartons' });
    if (row && hasUnitCounts && item.newPacks < row.reserved_packs) return res.status(409).json({ error: 'Adjusted loose packs cannot be lower than reserved loose packs' });
  }
  for (const item of adjustment.items) {
    const row = inventoryRow(adjustment.locationId, item.productId) || newInventoryRow(adjustment.locationId, item.productId);
    if (item.newCartons !== undefined && item.newPacks !== undefined) {
      row.carton_quantity = Number(item.newCartons);
      row.loose_pack_quantity = Number(item.newPacks);
      syncInventory(row);
    } else setStockTotal(row, Number(item.newQuantity));
  }
  adjustment.status = 'Approved'; save(); audit(req, 'STOCK_ADJUSTMENT_APPROVED', adjustment.reference);
  res.json(adjustment);
});

app.get('/api/stocktaking', (req, res) => res.json(locationScope(req.user)(db.stocktaking).map(s => ({ ...s, location_name: db.locations.find(l => l.id === s.locationId)?.name }))));
app.post('/api/stocktaking', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const count = { id: id('CNT'), reference: ref('CNT'), locationId: req.body.locationId, status: 'In progress', counted_at: null, items: db.inventory.filter(r => r.location_id === req.body.locationId).map(r => ({ id: id('CNTI'), productId: r.product_id, name: db.products.find(p => p.id === r.product_id)?.name, recorded_cartons: r.carton_quantity, recorded_packs: r.loose_pack_quantity, recorded_quantity: r.quantity, counted_cartons: r.carton_quantity, counted_packs: r.loose_pack_quantity, counted_quantity: r.quantity, variance: 0 })) };
  db.stocktaking.push(count); save(); audit(req, 'STOCKTAKING_STARTED', count.reference);
  res.status(201).json(count);
});
app.get('/api/stocktaking/:id/items', (req, res) => {
  const count = db.stocktaking.find(s => s.id === req.params.id);
  if (!count) return res.status(404).json({ error: 'Stock count not found' });
  if (!canAccessLocation(req.user, count.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  res.json(count.items || []);
});
app.patch('/api/stocktaking/:id/items', (req, res) => {
  const count = db.stocktaking.find(s => s.id === req.params.id);
  if (!count) return res.status(404).json({ error: 'Stock count not found' });
  if (!canAccessLocation(req.user, count.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const updatedItems = [];
  for (const update of req.body.items || []) {
    const item = count?.items.find(i => i.id === update.id);
    if (item) {
      let cartons;
      let packs;
      if (update.countedCartons !== undefined || update.countedPacks !== undefined) {
        cartons = Number(update.countedCartons ?? item.counted_cartons ?? 0);
        packs = Number(update.countedPacks ?? item.counted_packs ?? item.counted_quantity ?? 0);
        if (!Number.isInteger(cartons) || cartons < 0 || !Number.isInteger(packs) || packs < 0) return res.status(400).json({ error: 'Counted cartons and packs must be non-negative whole numbers' });
      } else {
        cartons = 0;
        packs = Number(update.countedQuantity);
      }
      if (!Number.isInteger(packs) || packs < 0) return res.status(400).json({ error: 'Counted stock must be a non-negative whole number' });
      item.counted_cartons = cartons;
      item.counted_packs = packs;
      item.counted_quantity = cartons * PACKS_PER_CARTON + packs;
      item.variance = item.counted_quantity - item.recorded_quantity;
      updatedItems.push({ productId: item.productId, countedCartons: item.counted_cartons, countedPacks: item.counted_packs, countedQuantity: item.counted_quantity });
    }
  }
  save(); audit(req, 'STOCKTAKING_ITEMS_UPDATED', count.reference, { items: updatedItems });
  res.json(count.items || []);
});
app.patch('/api/stocktaking/:id/verify', (req, res) => {
  const count = db.stocktaking.find(s => s.id === req.params.id);
  if (!count) return res.status(404).json({ error: 'Stock count not found' });
  if (!canAccessLocation(req.user, count.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (count.status === 'Verified') return res.status(409).json({ error: 'Stock count already verified' });
  for (const item of count.items) {
    const row = inventoryRow(count.locationId, item.productId);
    if (!row) continue;
    const total = item.counted_cartons !== undefined && item.counted_packs !== undefined
      ? item.counted_cartons * PACKS_PER_CARTON + item.counted_packs
      : Number(item.counted_quantity);
    if (total < row.reserved_quantity) return res.status(409).json({ error: 'Counted stock cannot be lower than reserved stock' });
    if (item.counted_cartons !== undefined && item.counted_cartons < row.reserved_cartons) return res.status(409).json({ error: 'Counted cartons cannot be lower than reserved cartons' });
    if (item.counted_packs !== undefined && item.counted_packs < row.reserved_packs) return res.status(409).json({ error: 'Counted loose packs cannot be lower than reserved loose packs' });
  }
  for (const item of count.items) {
    const row = inventoryRow(count.locationId, item.productId) || newInventoryRow(count.locationId, item.productId);
    if (item.counted_cartons !== undefined && item.counted_packs !== undefined) {
      row.carton_quantity = item.counted_cartons;
      row.loose_pack_quantity = item.counted_packs;
      syncInventory(row);
    } else setStockTotal(row, Number(item.counted_quantity));
  }
  count.status = 'Verified'; count.counted_at = new Date().toISOString(); save(); audit(req, 'STOCKTAKING_VERIFIED', count.reference);
  res.json(count);
});

app.get('/api/returns', (req, res) => res.json(locationScope(req.user)(db.returns).map(r => ({ ...r, customer_name: db.customers.find(c => c.id === r.customerId)?.name }))));
app.post('/api/returns', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const refundAmount = (req.body.items || []).reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitPrice), 0);
  const returned = { id: id('RET'), return_number: `RET-${String(db.returns.length + 1).padStart(5, '0')}`, customerId: req.body.customerId, locationId: req.body.locationId, return_reason: req.body.returnReason, items: req.body.items, inspection_status: 'Awaiting inspection', refund_amount: refundAmount, refund_status: 'Pending', created_at: new Date().toISOString() };
  db.returns.push(returned); save(); audit(req, 'RETURN_CREATED', returned.return_number);
  res.status(201).json(returned);
});
app.patch('/api/returns/:id/inspect', (req, res) => {
  const returned = db.returns.find(r => r.id === req.params.id);
  if (!returned) return res.status(404).json({ error: 'Return not found' });
  if (!canAccessLocation(req.user, returned.locationId)) return res.status(403).json({ error: 'You do not have access to this return' });
  if (returned.inspection_status !== 'Awaiting inspection') return res.status(409).json({ error: 'Return has already been inspected' });
  returned.inspection_status = req.body.inspectionStatus;
  if (returned.inspection_status === 'Approved for resale') {
    for (const item of returned.items) {
      const row = inventoryRow(returned.locationId, item.productId) || newInventoryRow(returned.locationId, item.productId);
      addStock(row, { packs: Number(item.quantity) });
    }
  }
  save(); audit(req, 'RETURN_INSPECTED', returned.return_number);
  res.json(returned);
});
app.get('/api/refunds', (req, res) => res.json(db.refunds.filter(refund => {
  const returned = db.returns.find(entry => entry.id === refund.returnId);
  return returned && canAccessLocation(req.user, returned.locationId);
}).map(r => ({ ...r, return_number: db.returns.find(x => x.id === r.returnId)?.return_number }))));
app.post('/api/refunds', (req, res) => {
  const returned = db.returns.find(r => r.id === req.body.returnId);
  if (!returned) return res.status(404).json({ error: 'Return not found' });
  if (!canAccessLocation(req.user, returned.locationId)) return res.status(403).json({ error: 'You do not have access to this return' });
  if (returned.refund_status === 'Refunded') return res.status(409).json({ error: 'Refund already processed for this return' });
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Invalid refund amount' });
  if (amount > returned.refund_amount) return res.status(400).json({ error: 'Refund amount cannot exceed return refund amount' });
  const method = paymentMethod(req.body.method);
  if (!method || method.name.toLowerCase() === 'credit') return res.status(400).json({ error: 'Choose a valid refund payment method' });
  const refund = { id: id('REF'), returnId: req.body.returnId, amount, method: method.name, reference_number: req.body.referenceNumber || '', processedBy: req.user.id, verificationStatus: 'manually_recorded', status: 'Processed', processed_at: new Date().toISOString() };
  db.refunds.push(refund); returned.refund_status = 'Refunded'; save(); audit(req, 'REFUND_PROCESSED', returned.return_number);
  res.status(201).json(refund);
});

app.get('/api/attendance', (req, res) => {
  const canViewTeamAttendance = canManageSettings(req.user) || hasPermission(req.user, 'employees.read');
  const records = canViewTeamAttendance
    ? db.attendance.filter(record => canAccessLocation(req.user, db.users.find(user => user.id === record.employeeId)?.locationId))
    : db.attendance.filter(record => record.employeeId === req.user.id);
  res.json(records.map(a => ({ ...a, employee_name: db.users.find(u => u.id === a.employeeId)?.name })));
});
app.post('/api/attendance/check-in', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  let record = db.attendance.find(a => a.employeeId === req.user.id && a.work_date === today);
  if (!record) { record = { id: id('ATT'), employeeId: req.user.id, work_date: today, check_in: new Date().toISOString(), check_out: null, status: 'Present' }; db.attendance.push(record); }
  else if (!record.check_out) record.check_out = new Date().toISOString();
  save(); audit(req, 'ATTENDANCE_UPDATED', record.id);
  res.status(201).json(record);
});
app.get('/api/leave', (req, res) => {
  const canViewTeamLeave = canManageSettings(req.user) || hasPermission(req.user, 'employees.read');
  const requests = canViewTeamLeave
    ? db.leave.filter(request => canAccessLocation(req.user, db.users.find(user => user.id === request.employeeId)?.locationId))
    : db.leave.filter(request => request.employeeId === req.user.id);
  res.json(requests.map(l => ({
    ...l,
    employee_name: db.users.find(u => u.id === l.employeeId)?.name || 'Unknown employee',
    processed_by_name: db.users.find(u => u.id === l.processedBy)?.name || ''
  })));
});
app.post('/api/leave', (req, res) => {
  const allowedCategories = ['Annual', 'Sick', 'Maternity', 'Paternity', 'Unpaid'];
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
  const days = Number(req.body.days);
  const reason = String(req.body.reason || '').trim();
  if (!allowedCategories.includes(req.body.leaveCategory)) return res.status(400).json({ error: 'Select a valid leave category' });
  if (!validDate(req.body.startDate) || !validDate(req.body.endDate) || req.body.endDate < req.body.startDate) return res.status(400).json({ error: 'Enter a valid leave date range' });
  if (!Number.isInteger(days) || days < 1) return res.status(400).json({ error: 'Leave days must be a positive whole number' });
  if (reason.length > 1000) return res.status(400).json({ error: 'Reason must be 1,000 characters or fewer' });
  const application = {
    id: id('LEV'), employeeId: req.user.id, leave_category: req.body.leaveCategory,
    start_date: req.body.startDate, end_date: req.body.endDate, days, reason,
    status: 'Pending', requestedAt: new Date().toISOString()
  };
  db.leave.push(application); save(); audit(req, 'LEAVE_REQUESTED', application.id);
  res.status(201).json(application);
});
function recordLeaveDocumentAction(req, res, action) {
  const eventTypes = {
    view: 'LEAVE_LETTER_VIEWED',
    download: 'LEAVE_LETTER_DOWNLOAD_REQUESTED',
    print: 'LEAVE_LETTER_PRINT_REQUESTED'
  };
  if (!eventTypes[action]) return res.status(400).json({ error: 'Choose view, download, or print' });
  const application = db.leave.find(l => l.id === req.params.id);
  if (!application) return res.status(404).json({ error: 'Leave request not found' });
  if (!['Approved', 'Rejected'].includes(application.status)) return res.status(409).json({ error: 'A leave letter is available after the request is processed' });
  const canViewTeamLeave = canManageSettings(req.user) || hasPermission(req.user, 'employees.read');
  const employee = db.users.find(user => user.id === application.employeeId);
  if (!employee || (!canViewTeamLeave && application.employeeId !== req.user.id)) return res.status(403).json({ error: 'You are not authorized to access this leave letter' });
  if (!canAccessLocation(req.user, employee.locationId)) return res.status(403).json({ error: 'You do not have access to this employee' });
  audit(req, eventTypes[action], application.id, { status: application.status });
  res.json({ success: true });
}
app.post('/api/leave/:id/document/:action', (req, res) => recordLeaveDocumentAction(req, res, req.params.action));
app.post('/api/leave/:id/print', (req, res) => recordLeaveDocumentAction(req, res, 'print'));
app.patch('/api/leave/:id/approve', (req, res) => {
  if (!canManageSettings(req.user) && !hasPermission(req.user, 'employees.read')) return res.status(403).json({ error: 'You are not authorized to review leave requests' });
  const application = db.leave.find(l => l.id === req.params.id);
  if (!application) return res.status(404).json({ error: 'Leave request not found' });
  if (!canAccessLocation(req.user, db.users.find(user => user.id === application.employeeId)?.locationId)) return res.status(403).json({ error: 'You do not have access to this employee' });
  if (!['Approved', 'Rejected'].includes(req.body.status)) return res.status(400).json({ error: 'Choose Approved or Rejected' });
  if (application.status !== 'Pending') return res.status(409).json({ error: 'This leave request has already been processed' });
  const reviewNote = String(req.body.reviewNote || '').trim();
  if (reviewNote.length > 1000) return res.status(400).json({ error: 'Review note must be 1,000 characters or fewer' });
  application.status = req.body.status;
  application.processedAt = new Date().toISOString();
  application.processedBy = req.user.id;
  application.reviewNote = reviewNote;
  save(); audit(req, 'LEAVE_DECISION', application.id, { status: application.status });
  res.json(application);
});

app.get('/api/price-history', (req, res) => res.json(db.priceHistory));
app.get('/api/customer-pricing', (req, res) => res.json(db.customerPricing.map(p => ({ ...p, customer_name: db.customers.find(c => c.id === p.customerId)?.name, product_name: db.products.find(x => x.id === p.productId)?.name }))));
app.post('/api/customer-pricing', (req, res) => {
  const price = { id: id('PRC'), customerId: req.body.customerId, productId: req.body.productId, price_type: req.body.priceType, price: Number(req.body.price), effective_from: req.body.effectiveFrom || null, effective_to: req.body.effectiveTo || null };
  db.customerPricing.push(price); save(); audit(req, 'CUSTOMER_PRICE_CREATED', price.id);
  res.status(201).json(price);
});

app.get('/api/projects', (req, res) => res.json(db.projects.filter(project => req.query.includeArchived === 'true' || !project.archivedAt)));
app.post('/api/projects', (req, res) => {
  const project = { id: id('PRJ'), name: req.body.name, description: req.body.description || '', start_date: req.body.startDate || null, end_date: req.body.endDate || null, status: 'Active', members: [] };
  db.projects.push(project); save(); audit(req, 'PROJECT_CREATED', project.id);
  res.status(201).json(project);
});
app.patch('/api/projects/:id', (req, res) => {
  const project = db.projects.find(entry => entry.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const name = String(req.body.name ?? project.name).trim();
  const startDate = req.body.startDate ?? project.start_date ?? null;
  const endDate = req.body.endDate ?? project.end_date ?? null;
  if (!name) return res.status(400).json({ error: 'Project name is required' });
  if (startDate && endDate && new Date(endDate) < new Date(startDate)) return res.status(400).json({ error: 'Project end date cannot be before its start date' });
  Object.assign(project, { name, description: String(req.body.description ?? project.description ?? '').trim(), start_date: startDate, end_date: endDate, status: String(req.body.status ?? project.status ?? 'Active') });
  save(); audit(req, 'PROJECT_UPDATED', project.id);
  res.json(project);
});
app.post('/api/projects/:id/assign', (req, res) => {
  const project = db.projects.find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!project.members.includes(req.body.employeeId)) project.members.push(req.body.employeeId);
  save(); audit(req, 'PROJECT_EMPLOYEE_ASSIGNED', project.name, { employeeId: req.body.employeeId });
  res.json(project);
});
app.get('/api/role-permissions', (req, res) => {
  const role = String(req.query.role || '');
  if (!role) return res.json(db.rolePermissions);
  res.json(permissionCatalog.map(permission => ({
    permission,
    enabled: hasPermission({ role }, permission),
    configured: db.rolePermissions.some(entry => entry.role === role && entry.permission === permission)
  })));
});
app.post('/api/role-permissions', (req, res) => {
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator, Managing Director, or Shareholder-Director may change role access' });
  const role = String(req.body.role || '').trim();
  const permission = String(req.body.permission || '').trim();
  if (!role || !permissionCatalog.includes(permission) || typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: 'Role, valid permission and enabled state are required' });
  let entry = db.rolePermissions.find(item => item.role === role && item.permission === permission);
  if (entry) entry.enabled = req.body.enabled;
  else {
    entry = { id: id('PERM'), role, permission, enabled: req.body.enabled };
    db.rolePermissions.push(entry);
  }
  save(); audit(req, 'ROLE_PERMISSION_UPDATED', `${role}:${permission}`, { enabled: req.body.enabled });
  res.status(201).json(entry);
});

app.get('/api/audit', (req, res) => {
  const entries = req.user.locationId
    ? db.audit.filter(entry => entry.location === req.user.locationId || entry.userId === req.user.id)
    : db.audit;
  res.json(entries.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map(entry => ({ ...entry, userName: db.users.find(user => user.id === entry.userId)?.name || '' })));
});

app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found' }));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the 10 MB limit' : err.message });
  }
  if (err?.message === 'Unsupported document type') {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

const port = process.env.PORT || 3001;
const server = app.listen(port, () => console.log(`Dreams BMS API running on http://127.0.0.1:${port}`));
void connectDeletionListener();
server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the existing server before starting another instance.`);
    process.exitCode = 1;
    return;
  }
  throw error;
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async error => {
      if (error) {
        console.error('Failed to close the API server cleanly:', error);
        process.exitCode = 1;
      }
      try {
        await saveQueue;
      } catch (saveError) {
        console.error('Failed to flush business data during shutdown:', saveError);
        process.exitCode = 1;
      }
      if (deletionReconnectTimer) clearTimeout(deletionReconnectTimer);
      if (deletionListener) {
        const listener = deletionListener;
        deletionListener = undefined;
        try {
          await listener.end();
        } catch (listenerError) {
          console.error('Failed to close the database deletion listener cleanly:', listenerError);
          process.exitCode = 1;
        }
      }
      try {
        await database.end();
      } catch (databaseError) {
        console.error('Failed to close the database pool cleanly:', databaseError);
        process.exitCode = 1;
      }
    });
  });
}
