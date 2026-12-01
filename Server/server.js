import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { randomBytes } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataFile = process.env.DREAMS_DATA_FILE || path.join(__dirname, 'data.json');
const uploadDir = path.resolve(__dirname, '..', 'uploads');
const distDir = path.resolve(__dirname, '..', 'dist');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'text/plain', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    cb(allowed.includes(file.mimetype) ? null : new Error('Unsupported document type'), allowed.includes(file.mimetype));
  }
});

function seed() {
  const passwordHash = bcrypt.hashSync('Admin@123', 10);
  return {
    users: [{ id: 'USR-1', name: 'System Administrator', email: 'admin@dreams.co.ke', personalEmail: 'admin@dreams.co.ke', passwordHash, role: 'System Administrator', locationId: '', active: true }],
    locations: [
      { id: 'LOC-1', code: 'MWH', name: 'Main Warehouse' },
      { id: 'LOC-2', code: 'OFF', name: 'Office' },
      { id: 'LOC-3', code: 'SWH', name: 'Second Warehouse' }
    ],
    products: [
      { id: 'PROD-1', code: 'DR-SM-001', name: 'Dreams S/M', size: 'S/M', retail_price: 750, wholesale_price: 720, reorder_level: 24 },
      { id: 'PROD-2', code: 'DR-ML-001', name: 'Dreams M/L', size: 'M/L', retail_price: 800, wholesale_price: 770, reorder_level: 24 },
      { id: 'PROD-3', code: 'DR-LXL-001', name: 'Dreams L/XL', size: 'L/XL', retail_price: 800, wholesale_price: 770, reorder_level: 24 }
    ],
    cartons: [
      { id: 'CART-1', code: 'CART-SM', name: 'S/M Carton', price: 17280, items: [{ productId: 'PROD-1', quantity: 24 }] },
      { id: 'CART-2', code: 'CART-ML', name: 'M/L Carton', price: 18480, items: [{ productId: 'PROD-2', quantity: 24 }] },
      { id: 'CART-3', code: 'CART-LXL', name: 'L/XL Carton', price: 18480, items: [{ productId: 'PROD-3', quantity: 24 }] },
      { id: 'CART-4', code: 'CART-MIX', name: 'Assorted Carton', price: 18080, items: [{ productId: 'PROD-1', quantity: 8 }, { productId: 'PROD-2', quantity: 8 }, { productId: 'PROD-3', quantity: 8 }] }
    ],
    inventory: [
      { location_id: 'LOC-1', product_id: 'PROD-1', quantity: 240, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-1', product_id: 'PROD-2', quantity: 216, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-1', product_id: 'PROD-3', quantity: 192, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-2', product_id: 'PROD-1', quantity: 48, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-2', product_id: 'PROD-2', quantity: 72, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-2', product_id: 'PROD-3', quantity: 36, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-3', product_id: 'PROD-1', quantity: 96, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-3', product_id: 'PROD-2', quantity: 120, reserved_quantity: 0, reorder_level: 24 },
      { location_id: 'LOC-3', product_id: 'PROD-3', quantity: 72, reserved_quantity: 0, reorder_level: 24 }
    ],
    customers: [], sales: [], transfers: [], orders: [], expenses: [], tasks: [], events: [], announcements: [],
    documents: [], stockAdjustments: [], stocktaking: [], returns: [], refunds: [], attendance: [], leave: [],
    priceHistory: [], customerPricing: [], projects: [], rolePermissions: [],
    notifications: [], audit: []
  };
}

let db = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : seed();
for (const key of ['cashierSessions', 'cashMovements', 'paymentMethods']) {
  if (!Array.isArray(db[key])) db[key] = [];
}
for (const key of ['rolePermissions', 'events', 'announcements', 'tasks', 'locations', 'products', 'cartons', 'users']) {
  if (!Array.isArray(db[key])) db[key] = [];
}
for (const user of db.users) {
  if (!user.personalEmail) user.personalEmail = user.email;
  if (!Number.isInteger(user.tokenVersion)) user.tokenVersion = 0;
}
if (db.reservationExpiryHours === undefined) db.reservationExpiryHours = 24;
if (!db.paymentMethods.length) {
  db.paymentMethods.push(
    { id: 'PAY-CASH', name: 'Cash', active: true },
    { id: 'PAY-MPESA', name: 'M-Pesa', active: true },
    { id: 'PAY-BANK', name: 'Bank transfer', active: true },
    { id: 'PAY-CARD', name: 'Card', active: true },
    { id: 'PAY-CREDIT', name: 'Credit', active: true }
  );
}
function save() { fs.writeFileSync(dataFile, JSON.stringify(db, null, 2)); }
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
const supervisorRoles = ['System Administrator', 'Managing Director', 'Operations Manager', 'Finance Officer'];
const permissionCatalog = [
  'dashboard.read', 'pos.use', 'inventory.read', 'stock-adjustments.read', 'stocktaking.read',
  'transfers.read', 'orders.read', 'customers.read', 'finance.read', 'employees.read',
  'attendance.read', 'leave.read', 'calendar.read', 'tasks.read', 'projects.read',
  'announcements.read', 'documents.read', 'reports.read', 'receipts.read', 'pricing.read', 'settings.manage',
  'sales.credit', 'cashier_sessions.approve'
];
const defaultRolePermissions = {
  'System Administrator': permissionCatalog,
  'Managing Director': permissionCatalog,
  'Operations Manager': permissionCatalog,
  'Finance Officer': ['dashboard.read', 'pos.use', 'orders.read', 'customers.read', 'finance.read', 'calendar.read', 'tasks.read', 'announcements.read', 'reports.read', 'receipts.read', 'pricing.read', 'settings.manage', 'sales.credit', 'cashier_sessions.approve'],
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
const isSupervisor = user => hasPermission(user, 'cashier_sessions.approve');
const canAuthorizeCredit = user => hasPermission(user, 'sales.credit');
const canManageSettings = user => hasPermission(user, 'settings.manage');
const canManageAccounts = user => ['System Administrator', 'Managing Director'].includes(user.role);
const canAccessLocation = (user, locationId) => !user.locationId || user.locationId === locationId;
const locationScope = user => rows => rows.filter(row => canAccessLocation(user, row.locationId || row.location_id));
const findActiveSession = userId => db.cashierSessions.find(s => s.cashierId === userId && s.status === 'Open');
function sessionSummary(session) {
  const refunds = db.refunds.filter(r => r.cashierSessionId === session.id);
  const movements = db.cashMovements.filter(m => m.sessionId === session.id && m.status === 'Approved');
  const methodTotals = {};
  for (const sale of db.sales) for (const payment of sale.payments || []) {
    if (payment.cashierSessionId !== session.id && !(payment.cashierSessionId === undefined && sale.cashierSessionId === session.id)) continue;
    const method = payment.method || 'Other';
    methodTotals[method] = (methodTotals[method] || 0) + Number(payment.amount || 0);
  }
  const cashSales = methodTotals.Cash || 0;
  const mpesaSales = methodTotals['M-Pesa'] || 0;
  const cashRefunds = refunds.filter(r => String(r.method).toLowerCase() === 'cash').reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const movementIn = movements.filter(m => m.type === 'in').reduce((sum, m) => sum + Number(m.amount), 0);
  const movementOut = movements.filter(m => m.type === 'out').reduce((sum, m) => sum + Number(m.amount), 0);
  const otherCollections = Object.fromEntries(Object.entries(methodTotals).filter(([method]) => !['Cash', 'M-Pesa', 'Credit'].includes(method)));
  const expectedClosingCash = Number(session.openingCash || 0) + cashSales - cashRefunds + movementIn - movementOut;
  return {
    ...session, cashier_name: db.users.find(u => u.id === session.cashierId)?.name || 'Unknown',
    closing_employee_name: db.users.find(u => u.id === session.closedBy)?.name || '',
    cashSales, mpesaSales, otherCollections, refunds: refunds.reduce((sum, r) => sum + Number(r.amount || 0), 0),
    cashRefunds, movementIn, movementOut, expectedClosingCash,
    actualClosingCash: session.actualClosingCash ?? null,
    cashVariance: session.cashVariance ?? null,
    movements: db.cashMovements.filter(m => m.sessionId === session.id)
  };
}
function paymentMethod(name) {
  return db.paymentMethods.find(m => m.active && m.name.toLowerCase() === String(name || '').trim().toLowerCase());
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
      for (const component of carton.items) needed[component.productId] = (needed[component.productId] || 0) + Number(component.quantity) * Number(item.quantity);
    } else {
      needed[item.productId] = (needed[item.productId] || 0) + Number(item.quantity);
    }
  }
  return needed;
}
function changeOrderReservation(order, release = false) {
  const requirements = orderStockRequirements(order.items || []);
  if (!release) {
    for (const [productId, quantity] of Object.entries(requirements)) {
      if (available(order.locationId, productId) < quantity) throw new Error(`Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}`);
    }
    for (const [productId, quantity] of Object.entries(requirements)) {
      const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
      row.reserved_quantity += quantity;
    }
  } else {
    for (const [productId, quantity] of Object.entries(requirements)) {
      const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
      if (row) row.reserved_quantity = Math.max(0, row.reserved_quantity - quantity);
    }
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

const app = express();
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
const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : randomBytes(32).toString('hex'));
if (!jwtSecret) throw new Error('JWT_SECRET is required in production.');

app.post('/api/auth/login', (req, res) => {
  const user = db.users.find(u => u.email.toLowerCase() === String(req.body.email || '').toLowerCase());
  if (!user || user.active === false || !bcrypt.compareSync(req.body.password || '', user.passwordHash)) return res.status(401).json({ error: 'Invalid email or password' });
  const token = jwt.sign({ id: user.id, role: user.role, tokenVersion: user.tokenVersion }, jwtSecret, { expiresIn: '12h' });
  db.audit.push({ id: id('ACT'), userId: user.id, type: 'USER_LOGIN', reference: user.email, details: {}, location: user.locationId || null, createdAt: new Date().toISOString() });
  save();
  res.json({ token, user: { id: user.id, name: user.name, role: user.role } });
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
app.use('/api', (req, res, next) => {
  const user = req.user;
  if (user) {
    res.on('finish', () => {
      const location = req.body?.locationId || req.body?.fromLocationId || req.body?.toLocationId || req.query?.locationId || user.locationId || null;
      db.audit.push({
        id: id('ACT'), userId: user.id, type: 'API_ACTIVITY',
        reference: `${req.method} ${req.path}`,
        details: { method: req.method, path: req.path, statusCode: res.statusCode },
        location, createdAt: new Date().toISOString()
      });
      save();
    });
  }
  next();
});
app.get('/api/me/permissions', (req, res) => res.json(permissionCatalog.filter(permission => hasPermission(req.user, permission))));
app.use('/api', (req, res, next) => {
  const method = req.method;
  const route = req.path;
  let required = null;
  if (/^\/dashboard$/.test(route)) required = ['dashboard.read'];
  else if (/^\/receipts(\/|$)/.test(route)) required = ['receipts.read'];
  else if (/^\/sales(\/|$)/.test(route)) required = method === 'GET' ? ['pos.use', 'reports.read', 'finance.read'] : ['pos.use'];
  else if (/^\/cashier-sessions(\/|$)/.test(route)) required = ['pos.use'];
  else if (/^\/inventory(\/|$)/.test(route)) required = ['inventory.read'];
  else if (/^\/(stock-adjustments)(\/|$)/.test(route)) required = ['stock-adjustments.read'];
  else if (/^\/stocktaking(\/|$)/.test(route)) required = ['stocktaking.read'];
  else if (/^\/transfers(\/|$)/.test(route)) required = ['transfers.read'];
  else if (/^\/orders(\/|$)/.test(route)) required = ['orders.read'];
  else if (/^\/customers(\/|$)/.test(route)) required = ['customers.read'];
  else if (/^\/(expenses|finance|refunds|returns)(\/|$)/.test(route)) required = ['finance.read'];
  else if (/^\/(attendance)(\/|$)/.test(route)) required = ['attendance.read'];
  else if (/^\/leave(\/|$)/.test(route)) required = ['leave.read'];
  else if (/^\/events(\/|$)/.test(route)) required = ['calendar.read'];
  else if (/^\/tasks(\/|$)/.test(route)) required = ['tasks.read'];
  else if (/^\/projects(\/|$)/.test(route)) required = ['projects.read'];
  else if (/^\/announcements(\/|$)/.test(route)) required = ['announcements.read'];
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
const userResponse = (user, currentUser) => {
  const safeUser = { ...user };
  delete safeUser.passwordHash;
  delete safeUser.tokenVersion;
  if (!canManageAccounts(currentUser)) delete safeUser.personalEmail;
  return { ...safeUser, location_name: db.locations.find(location => location.id === user.locationId)?.name || '' };
};
app.get('/api/users', (req, res) => {
  const users = db.users.filter(user => canAccessLocation(req.user, user.locationId));
  res.json(users.map(user => userResponse(user, req.user)));
});
app.post('/api/users', (req, res) => {
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator or Managing Director may manage user accounts' });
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
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator or Managing Director may manage user accounts' });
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
  if (!active && db.cashierSessions.some(session => session.cashierId === user.id && session.status === 'Open')) return res.status(409).json({ error: 'Close this user’s open cashier session before deactivating the account' });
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
app.get('/api/products', (req, res) => res.json(db.products));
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
app.get('/api/locations', (req, res) => res.json(db.locations.filter(location => canAccessLocation(req.user, location.id))));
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
  Object.assign(carton, { code, name, price, items });
  save(); audit(req, 'CARTON_UPDATED', carton.code);
  res.json(carton);
});

app.get('/api/customers', (req, res) => res.json(db.customers));
app.post('/api/customers', (req, res) => {
  const customer = { id: id('CUS'), customer_number: `CUS-${String(db.customers.length + 1).padStart(5, '0')}`, name: req.body.name, business_name: req.body.businessName || '', phone: req.body.phone || '', email: req.body.email || '', category: req.body.category || 'Individual retail customer', credit_limit: Number(req.body.creditLimit || 0), active: true };
  db.customers.push(customer); save(); audit(req, 'CUSTOMER_CREATED', customer.customer_number);
  res.status(201).json(customer);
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
  for (const item of req.body.items || []) {
    const quantity = Number(item.quantity);
    if (!db.products.find(p => p.id === item.productId) || !Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ error: 'Invalid stock-in item' });
    }
    const row = db.inventory.find(r => r.location_id === req.body.locationId && r.product_id === item.productId);
    if (row) row.quantity += Number(item.quantity);
    else db.inventory.push({ location_id: req.body.locationId, product_id: item.productId, quantity, reserved_quantity: 0, reorder_level: db.products.find(p => p.id === item.productId)?.reorder_level || 0 });
  }
  audit(req, 'STOCK_IN', reference, req.body); res.status(201).json({ reference });
});

app.get('/api/transfers', (req, res) => res.json(db.transfers.filter(t => canAccessLocation(req.user, t.fromLocationId) || canAccessLocation(req.user, t.toLocationId)).map(t => ({
  ...t, from_name: db.locations.find(l => l.id === t.fromLocationId)?.name, to_name: db.locations.find(l => l.id === t.toLocationId)?.name
}))));
app.post('/api/transfers', (req, res) => {
  if (!canAccessLocation(req.user, req.body.fromLocationId) || !canAccessLocation(req.user, req.body.toLocationId)) return res.status(403).json({ error: 'You do not have access to one or more transfer locations' });
  if (!db.locations.find(l => l.id === req.body.fromLocationId) || !db.locations.find(l => l.id === req.body.toLocationId)) {
    return res.status(400).json({ error: 'Transfer location not found' });
  }
  if (req.body.fromLocationId === req.body.toLocationId) {
    return res.status(400).json({ error: 'Sending and receiving locations must be different' });
  }
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'Transfer items are required' });
  for (const item of req.body.items) {
    if (!db.products.find(p => p.id === item.productId) || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
      return res.status(400).json({ error: 'Invalid transfer item' });
    }
  }
  const transfer = { id: id('TRF'), reference: ref('TRF'), fromLocationId: req.body.fromLocationId, toLocationId: req.body.toLocationId, items: req.body.items, status: 'Pending approval', created_at: new Date().toISOString() };
  db.transfers.push(transfer); save(); audit(req, 'STOCK_TRANSFER_CREATED', transfer.reference);
  res.status(201).json(transfer);
});
app.patch('/api/transfers/:id/receive', (req, res) => {
  releaseExpiredReservations();
  const transfer = db.transfers.find(t => t.id === req.params.id);
  if (!transfer) return res.status(404).json({ error: 'Transfer not found' });
  if (!canAccessLocation(req.user, transfer.fromLocationId) || !canAccessLocation(req.user, transfer.toLocationId)) return res.status(403).json({ error: 'You do not have access to this transfer' });
  if (transfer.status === 'Received') return res.status(409).json({ error: 'Transfer already received' });
  for (const item of transfer.items || []) {
    const from = db.inventory.find(r => r.location_id === transfer.fromLocationId && r.product_id === item.productId);
    if (!from || from.quantity - from.reserved_quantity < Number(item.quantity)) {
      return res.status(400).json({ error: 'Insufficient available stock at sending location' });
    }
  }
  for (const item of transfer.items || []) {
    const from = db.inventory.find(r => r.location_id === transfer.fromLocationId && r.product_id === item.productId);
    const to = db.inventory.find(r => r.location_id === transfer.toLocationId && r.product_id === item.productId);
    from.quantity -= Number(item.quantity);
    if (to) to.quantity += Number(item.quantity);
    else db.inventory.push({ location_id: transfer.toLocationId, product_id: item.productId, quantity: Number(item.quantity), reserved_quantity: 0, reorder_level: db.products.find(p => p.id === item.productId)?.reorder_level || 0 });
  }
  transfer.status = 'Received'; save(); audit(req, 'STOCK_TRANSFER_RECEIVED', transfer.reference);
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

app.get('/api/cashier-sessions/current', (req, res) => {
  const session = findActiveSession(req.user.id);
  res.json(session ? sessionSummary(session) : null);
});
app.get('/api/cashier-sessions', (req, res) => res.json(db.cashierSessions.filter(session => canAccessLocation(req.user, session.locationId)).map(sessionSummary)));
app.post('/api/cashier-sessions', (req, res) => {
  if (findActiveSession(req.user.id)) return res.status(409).json({ error: 'You already have an open cashier session' });
  const openingCash = Number(req.body.openingCash);
  if (!Number.isFinite(openingCash) || openingCash < 0) return res.status(400).json({ error: 'Opening cash must be a non-negative amount' });
  if (req.body.locationId && !db.locations.some(l => l.id === req.body.locationId)) return res.status(400).json({ error: 'Location not found' });
  const locationId = req.body.locationId || req.user.locationId || '';
  if (!locationId || !canAccessLocation(req.user, locationId)) return res.status(403).json({ error: 'Select a business location you are authorized to access' });
  const session = {
    id: id('CS'), cashierId: req.user.id, locationId,
    openingCash, openedAt: new Date().toISOString(), status: 'Open', movements: []
  };
  db.cashierSessions.push(session); save(); audit(req, 'CASHIER_SESSION_OPENED', session.id);
  res.status(201).json(sessionSummary(session));
});
app.post('/api/cashier-sessions/:id/movements', (req, res) => {
  const session = db.cashierSessions.find(s => s.id === req.params.id && s.cashierId === req.user.id && s.status === 'Open');
  if (!session) return res.status(404).json({ error: 'Open cashier session not found' });
  const amount = Number(req.body.amount);
  const type = req.body.type;
  if (!['in', 'out'].includes(type) || !Number.isFinite(amount) || amount <= 0 || !String(req.body.reason || '').trim()) {
    return res.status(400).json({ error: 'A valid movement type, positive amount, and reason are required' });
  }
  const movement = {
    id: id('MOV'), sessionId: session.id, cashierId: req.user.id, type, amount,
    reason: String(req.body.reason).trim(), status: isSupervisor(req.user) ? 'Approved' : 'Pending approval',
    approvedBy: isSupervisor(req.user) ? req.user.id : null, createdAt: new Date().toISOString()
  };
  db.cashMovements.push(movement); save(); audit(req, 'CASH_MOVEMENT_RECORDED', movement.id, { type, amount, status: movement.status });
  res.status(201).json(movement);
});
app.patch('/api/cashier-sessions/:id/movements/:movementId/approve', (req, res) => {
  if (!isSupervisor(req.user)) return res.status(403).json({ error: 'Supervisor approval is required' });
  const session = db.cashierSessions.find(entry => entry.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Cashier session not found' });
  if (!canAccessLocation(req.user, session.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const movement = db.cashMovements.find(m => m.id === req.params.movementId && m.sessionId === req.params.id);
  if (!movement) return res.status(404).json({ error: 'Cash movement not found' });
  if (movement.status !== 'Pending approval') return res.status(409).json({ error: 'Cash movement is not pending approval' });
  movement.status = 'Approved'; movement.approvedBy = req.user.id; movement.approvedAt = new Date().toISOString();
  save(); audit(req, 'CASH_MOVEMENT_APPROVED', movement.id);
  res.json(movement);
});
app.post('/api/cashier-sessions/:id/close', (req, res) => {
  const session = db.cashierSessions.find(s => s.id === req.params.id && s.cashierId === req.user.id && s.status === 'Open');
  if (!session) return res.status(404).json({ error: 'Open cashier session not found' });
  if (db.cashMovements.some(m => m.sessionId === session.id && m.status === 'Pending approval')) return res.status(409).json({ error: 'Pending cash movements must be approved before closing' });
  const actualClosingCash = Number(req.body.actualClosingCash);
  if (!Number.isFinite(actualClosingCash) || actualClosingCash < 0) return res.status(400).json({ error: 'Actual closing cash must be a non-negative amount' });
  const expected = sessionSummary(session).expectedClosingCash;
  const variance = actualClosingCash - expected;
  session.actualClosingCash = actualClosingCash; session.cashVariance = variance;
  session.closedAt = new Date().toISOString(); session.closedBy = req.user.id;
  session.status = Math.abs(variance) < 0.01 ? 'Closed' : 'Pending approval';
  save(); audit(req, 'CASHIER_SESSION_CLOSED', session.id, { expected, actualClosingCash, variance, status: session.status });
  res.json(sessionSummary(session));
});
app.patch('/api/cashier-sessions/:id/approve', (req, res) => {
  if (!isSupervisor(req.user)) return res.status(403).json({ error: 'Supervisor approval is required' });
  const session = db.cashierSessions.find(s => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Cashier session not found' });
  if (!canAccessLocation(req.user, session.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (session.status !== 'Pending approval') return res.status(409).json({ error: 'Cashier session is not pending approval' });
  if (session.closedBy === req.user.id) return res.status(403).json({ error: 'A different supervisor must approve the cash variance' });
  session.status = 'Closed'; session.approvedBy = req.user.id; session.approvedAt = new Date().toISOString();
  save(); audit(req, 'CASHIER_VARIANCE_APPROVED', session.id, { variance: session.cashVariance });
  res.json(sessionSummary(session));
});

app.get('/api/sales', (req, res) => res.json(db.sales.filter(s => canAccessLocation(req.user, s.locationId)).map(s => ({
  ...s, location_name: db.locations.find(l => l.id === s.locationId)?.name, cashier_name: db.users.find(u => u.id === s.cashierId)?.name,
  customer_name: db.customers.find(c => c.id === s.customerId)?.name || ''
}))));
app.post('/api/sales', (req, res) => {
  releaseExpiredReservations();
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.find(l => l.id === req.body.locationId)) return res.status(400).json({ error: 'Location not found' });
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'Sale items are required' });
  const session = findActiveSession(req.user.id);
  if (!session) return res.status(409).json({ error: 'Open a cashier session before completing a POS sale' });
  if (session.locationId && session.locationId !== req.body.locationId) return res.status(400).json({ error: 'Sale location must match the open cashier session' });
  const deductions = {};
  const pricedItems = [];
  for (const item of req.body.items || []) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Invalid sale quantity' });
    if (item.cartonId) {
      const carton = db.cartons.find(c => c.id === item.cartonId);
      if (!carton) return res.status(400).json({ error: 'Carton not found' });
      for (const component of carton.items) deductions[component.productId] = (deductions[component.productId] || 0) + component.quantity * Number(item.quantity);
      pricedItems.push({ ...item, quantity, unitPrice: Number(carton.price) });
    } else {
      const product = db.products.find(p => p.id === item.productId);
      if (!product) return res.status(400).json({ error: 'Product not found' });
      const unitPrice = req.body.saleType === 'WHOLESALE' ? Number(product.wholesale_price) : Number(product.retail_price);
      deductions[item.productId] = (deductions[item.productId] || 0) + quantity;
      pricedItems.push({ ...item, quantity, unitPrice });
    }
  }
  const discount = Number(req.body.discount || 0);
  if (!Number.isFinite(discount) || discount < 0) return res.status(400).json({ error: 'Invalid discount' });
  const subtotal = pricedItems.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  if (discount > subtotal) return res.status(400).json({ error: 'Discount cannot exceed subtotal' });
  const total = subtotal - discount;
  for (const [productId, quantity] of Object.entries(deductions)) {
    if (available(req.body.locationId, productId) < quantity) return res.status(400).json({ error: `Insufficient stock for ${db.products.find(p => p.id === productId)?.name}` });
  }
  const payments = [];
  for (const p of req.body.payments || []) {
    const method = paymentMethod(p.method);
    const amount = Number(p.amount);
    if (!method || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Each payment must use an active method and a positive amount' });
    payments.push({ method: method.name, amount, verificationStatus: 'manually_recorded', recordedBy: req.user.id, cashierSessionId: session.id, recordedAt: new Date().toISOString() });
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
  for (const [productId, quantity] of Object.entries(deductions)) {
    const row = db.inventory.find(r => r.location_id === req.body.locationId && r.product_id === productId);
    row.quantity -= quantity;
  }
  const sale = {
    id: id('SALE'), receipt_number: `RCPT-${new Date().getFullYear()}-${String(db.sales.length + 1).padStart(5, '0')}`,
    locationId: req.body.locationId, customerId: req.body.customerId || null, saleType: req.body.saleType,
    locationName: db.locations.find(location => location.id === req.body.locationId)?.name || '',
    customerName: db.customers.find(customer => customer.id === req.body.customerId)?.name || 'Walk-in customer',
    cashierName: db.users.find(user => user.id === req.user.id)?.name || '',
    companyProfile: { ...(db.companyProfile || { name: 'Dreams Sanitary Panties', phone: '', email: '', address: '' }) },
    items: pricedItems.map(item => ({ ...item, name: item.productId ? db.products.find(p => p.id === item.productId)?.name : db.cartons.find(c => c.id === item.cartonId)?.name, size: item.productId ? (db.products.find(p => p.id === item.productId)?.size || '') : '' })),
    payments, discount, subtotal, total, amountPaid: total - creditAmount, balanceDue: creditAmount,
    paymentStatus: creditAmount ? 'Credit outstanding' : 'Paid', status: 'Completed',
    cashierId: req.user.id, cashierSessionId: session.id, created_at: new Date().toISOString()
  };
  db.sales.push(sale); save(); audit(req, 'SALE_COMPLETED', sale.receipt_number);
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
  const session = findActiveSession(req.user.id);
  if (!session) return res.status(409).json({ error: 'Open a cashier session before collecting an outstanding balance' });
  if (session.locationId && session.locationId !== sale.locationId) return res.status(400).json({ error: 'Collection location must match the open cashier session location' });
  const method = paymentMethod(req.body.method);
  const amount = Number(req.body.amount);
  if (!method || method.name.toLowerCase() === 'credit' || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Choose an active collection method and enter a positive amount' });
  }
  if (amount > Number(sale.balanceDue)) return res.status(400).json({ error: 'Collection exceeds the outstanding balance' });
  sale.payments.push({ method: method.name, amount, verificationStatus: 'manually_recorded', recordedBy: req.user.id, cashierSessionId: session.id, recordedAt: new Date().toISOString() });
  sale.amountPaid = Number(sale.amountPaid || 0) + amount; sale.balanceDue -= amount;
  sale.paymentStatus = sale.balanceDue <= 0.01 ? 'Paid' : 'Credit outstanding';
  if (sale.balanceDue <= 0.01) sale.balanceDue = 0;
  save(); audit(req, 'CREDIT_BALANCE_COLLECTED', sale.receipt_number, { method: method.name, amount });
  res.status(201).json(sale);
});

app.get('/api/orders', (req, res) => {
  releaseExpiredReservations();
  res.json(db.orders.filter(o => canAccessLocation(req.user, o.locationId)).map(o => ({
  ...o, customer_name: db.customers.find(c => c.id === o.customerId)?.name, customer_phone: db.customers.find(c => c.id === o.customerId)?.phone || '',
  location_name: db.locations.find(l => l.id === o.locationId)?.name,
  assigned_employee_name: db.users.find(u => u.id === o.assignedEmployeeId)?.name || ''
  })));
});
app.post('/api/orders', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (!db.locations.some(l => l.id === req.body.locationId)) return res.status(400).json({ error: 'Fulfilment location not found' });
  if (!(req.body.items || []).length) return res.status(400).json({ error: 'At least one order item is required' });
  const source = String(req.body.source || '').trim();
  if (!source) return res.status(400).json({ error: 'Order source is required' });
  if (req.body.customerId && !db.customers.some(c => c.id === req.body.customerId)) return res.status(400).json({ error: 'Customer not found' });
  const saleType = req.body.saleType === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
  const items = [];
  for (const input of req.body.items) {
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Order quantities must be positive whole numbers' });
    if (input.cartonId) {
      const carton = db.cartons.find(c => c.id === input.cartonId);
      if (!carton) return res.status(400).json({ error: 'Carton not found' });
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
  const order = {
    id: id('ORD'), order_number: `ORD-${String(db.orders.length + 1).padStart(5, '0')}`,
    customerId: req.body.customerId || null, locationId: req.body.locationId, source, saleType,
    items, subtotal, discount, deliveryCharge, total: subtotal - discount + deliveryCharge,
    payment_status: 'Awaiting payment', amount_paid: 0, payments: [], status: 'New',
    reserveStock: req.body.reserveStock === true, reservationStatus: 'None',
    assignedEmployeeId: req.body.assignedEmployeeId || req.user.id,
    deliveryDetails: req.body.deliveryDetails || '', notes: req.body.notes || '',
    transactionHistory: [], created_at: new Date().toISOString()
  };
  if (!db.users.some(u => u.id === order.assignedEmployeeId)) return res.status(400).json({ error: 'Assigned employee not found' });
  logOrder(order, req, 'Order created', { source, fulfilmentLocationId: order.locationId });
  db.orders.push(order); save(); audit(req, 'ORDER_CREATED', order.order_number);
  res.status(201).json(order);
});
app.patch('/api/orders/:id/status', (req, res) => {
  const order = db.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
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
    if (order.payment_status !== 'Paid') return res.status(409).json({ error: 'Order must be fully paid before dispatch' });
    const requirements = orderStockRequirements(order.items);
    if (order.reservationStatus === 'Reserved') {
      for (const [productId, quantity] of Object.entries(requirements)) {
        const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
        if (!row || row.quantity < quantity || row.reserved_quantity < quantity) return res.status(409).json({ error: 'Reserved stock is no longer available' });
      }
      for (const [productId, quantity] of Object.entries(requirements)) {
        const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
        row.quantity -= quantity; row.reserved_quantity -= quantity;
      }
    } else {
      for (const [productId, quantity] of Object.entries(requirements)) {
        if (available(order.locationId, productId) < quantity) return res.status(400).json({ error: `Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}` });
      }
      for (const [productId, quantity] of Object.entries(requirements)) {
        db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId).quantity -= quantity;
      }
    }
    order.reservationStatus = 'Fulfilled';
  }
  if (status === 'Delivered' && order.status !== 'Dispatched') return res.status(409).json({ error: 'Only dispatched orders can be marked delivered' });
  if (status === 'Completed' && order.status === 'Ready for collection') {
    if (order.payment_status !== 'Paid') return res.status(409).json({ error: 'Order must be fully paid before collection' });
    const requirements = orderStockRequirements(order.items);
    if (order.reservationStatus === 'Reserved') {
      for (const [productId, quantity] of Object.entries(requirements)) {
        const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
        if (!row || row.quantity < quantity || row.reserved_quantity < quantity) return res.status(409).json({ error: 'Reserved stock is no longer available' });
      }
      for (const [productId, quantity] of Object.entries(requirements)) {
        const row = db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId);
        row.quantity -= quantity; row.reserved_quantity -= quantity;
      }
    } else {
      for (const [productId, quantity] of Object.entries(requirements)) {
        if (available(order.locationId, productId) < quantity) return res.status(400).json({ error: `Insufficient stock for ${db.products.find(p => p.id === productId)?.name || productId}` });
      }
      for (const [productId, quantity] of Object.entries(requirements)) {
        db.inventory.find(r => r.location_id === order.locationId && r.product_id === productId).quantity -= quantity;
      }
    }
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
  if (!canAccessLocation(req.user, order.locationId)) return res.status(403).json({ error: 'You do not have access to this order' });
  if (order.status === 'Cancelled') return res.status(409).json({ error: 'Cancelled orders cannot receive payments' });
  const method = paymentMethod(req.body.method);
  const amount = Number(req.body.amount);
  if (!method || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Choose an active payment method and enter a positive amount' });
  if (method.name.toLowerCase() === 'credit') return res.status(400).json({ error: 'Credit allocations must be authorized at POS' });
  const outstanding = Number(order.total) - Number(order.amount_paid || 0);
  if (amount > outstanding) return res.status(400).json({ error: 'Payment exceeds the outstanding order balance' });
  order.payments.push({ method: method.name, amount, verificationStatus: 'manually_recorded', recordedBy: req.user.id, recordedAt: new Date().toISOString() });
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

app.get('/api/expenses', (req, res) => res.json(db.expenses));
app.post('/api/expenses', (req, res) => {
  const expense = { id: id('EXP'), reference: ref('EXP'), category: req.body.category, amount: Number(req.body.amount), description: req.body.description || '', status: 'Pending', expense_date: new Date().toISOString() };
  db.expenses.push(expense); save(); audit(req, 'EXPENSE_RECORDED', expense.reference);
  res.status(201).json(expense);
});
app.get('/api/tasks', (req, res) => {
  const canViewTeamTasks = canManageSettings(req.user) || hasPermission(req.user, 'employees.read');
  const tasks = db.tasks.filter(task => {
    const assignee = db.users.find(user => user.id === task.assignedTo);
    const creator = db.users.find(user => user.id === task.created_by);
    return (canViewTeamTasks || task.assignedTo === req.user.id || task.created_by === req.user.id)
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
app.get('/api/events', (req, res) => res.json(db.events));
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
  db.events.splice(index, 1); save(); audit(req, 'EVENT_CANCELLED', event.id);
  res.status(204).end();
});
app.get('/api/announcements', (req, res) => res.json(db.announcements.map(announcement => ({
  ...announcement,
  replies: Array.isArray(announcement.replies) ? announcement.replies : []
}))));
app.post('/api/announcements', (req, res) => {
  const title = String(req.body.title || '').trim();
  const body = String(req.body.body || '').trim();
  if (!title || !body) return res.status(400).json({ error: 'Announcement title and message are required' });
  const announcement = { id: id('ANN'), title, body, published_name: db.users.find(u => u.id === req.user.id)?.name || 'Management', published_by: req.user.id, published_at: new Date().toISOString(), replies: [] };
  db.announcements.push(announcement); save(); audit(req, 'ANNOUNCEMENT_PUBLISHED', announcement.id);
  res.status(201).json(announcement);
});
app.patch('/api/announcements/:id', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const createdAt = new Date(announcement.published_at).getTime();
  if (announcement.published_by !== req.user.id || !Number.isFinite(createdAt) || Date.now() - createdAt > 10 * 60 * 1000) return res.status(403).json({ error: 'Only the author can edit an announcement within 10 minutes of publishing' });
  const title = String(req.body.title ?? announcement.title).trim();
  const body = String(req.body.body ?? announcement.body).trim();
  if (!title || !body) return res.status(400).json({ error: 'Announcement title and message are required' });
  Object.assign(announcement, { title, body, edited_at: new Date().toISOString() });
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
  replies.push(reply); save(); audit(req, 'ANNOUNCEMENT_REPLIED', announcement.id, { replyId: reply.id });
  res.status(201).json(reply);
});
app.patch('/api/announcements/:id/replies/:replyId', (req, res) => {
  const announcement = db.announcements.find(entry => entry.id === req.params.id);
  if (!announcement) return res.status(404).json({ error: 'Announcement not found' });
  const reply = (announcement.replies || []).find(entry => entry.id === req.params.replyId);
  if (!reply) return res.status(404).json({ error: 'Reply not found' });
  const createdAt = new Date(reply.createdAt).getTime();
  if (reply.authorId !== req.user.id || !Number.isFinite(createdAt) || Date.now() - createdAt > 10 * 60 * 1000) return res.status(403).json({ error: 'Only the author can edit a reply within 10 minutes of posting' });
  const body = String(req.body.body || '').trim();
  if (!body) return res.status(400).json({ error: 'Reply cannot be empty' });
  Object.assign(reply, { body, editedAt: new Date().toISOString() });
  save(); audit(req, 'ANNOUNCEMENT_REPLY_EDITED', announcement.id, { replyId: reply.id });
  res.json(reply);
});

app.post('/api/documents', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const document = { filename: req.file.filename, originalName: req.file.originalname, size: req.file.size, path: `/api/documents/${req.file.filename}`, uploadedAt: new Date().toISOString() };
  db.documents.push(document); save(); audit(req, 'DOCUMENT_UPLOADED', document.filename);
  res.status(201).json(document);
});
app.get('/api/documents', (req, res) => res.json(db.documents));
app.get('/api/documents/:filename', (req, res) => {
  const document = db.documents.find(entry => entry.filename === req.params.filename);
  if (!document) return res.status(404).json({ error: 'Document not found' });
  res.download(path.join(uploadDir, document.filename), document.originalName);
});

app.get('/api/stock-adjustments', (req, res) => res.json(locationScope(req.user)(db.stockAdjustments).map(a => ({ ...a, location_name: db.locations.find(l => l.id === a.locationId)?.name }))));
app.post('/api/stock-adjustments', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const adjustment = { id: id('ADJ'), reference: ref('ADJ'), locationId: req.body.locationId, reason: req.body.reason, items: req.body.items, status: 'Pending', created_at: new Date().toISOString() };
  db.stockAdjustments.push(adjustment); save(); audit(req, 'STOCK_ADJUSTMENT_CREATED', adjustment.reference);
  res.status(201).json(adjustment);
});
app.patch('/api/stock-adjustments/:id/approve', (req, res) => {
  const adjustment = db.stockAdjustments.find(a => a.id === req.params.id);
  if (!adjustment) return res.status(404).json({ error: 'Adjustment not found' });
  if (!canAccessLocation(req.user, adjustment.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  if (adjustment.status === 'Approved') return res.status(409).json({ error: 'Adjustment already approved' });
  for (const item of adjustment.items) {
    const row = db.inventory.find(r => r.location_id === adjustment.locationId && r.product_id === item.productId);
    if (row) row.quantity = Number(item.newQuantity);
  }
  adjustment.status = 'Approved'; save(); audit(req, 'STOCK_ADJUSTMENT_APPROVED', adjustment.reference);
  res.json(adjustment);
});

app.get('/api/stocktaking', (req, res) => res.json(locationScope(req.user)(db.stocktaking).map(s => ({ ...s, location_name: db.locations.find(l => l.id === s.locationId)?.name }))));
app.post('/api/stocktaking', (req, res) => {
  if (!canAccessLocation(req.user, req.body.locationId)) return res.status(403).json({ error: 'You do not have access to this business location' });
  const count = { id: id('CNT'), reference: ref('CNT'), locationId: req.body.locationId, status: 'In progress', counted_at: null, items: db.inventory.filter(r => r.location_id === req.body.locationId).map(r => ({ id: id('CNTI'), productId: r.product_id, name: db.products.find(p => p.id === r.product_id)?.name, recorded_quantity: r.quantity, counted_quantity: r.quantity, variance: 0 })) };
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
      item.counted_quantity = Number(update.countedQuantity);
      item.variance = item.counted_quantity - item.recorded_quantity;
      updatedItems.push({ productId: item.productId, countedQuantity: item.counted_quantity });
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
    const row = db.inventory.find(r => r.location_id === count.locationId && r.product_id === item.productId);
    if (row) row.quantity = item.counted_quantity;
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
  returned.inspection_status = req.body.inspectionStatus;
  if (returned.inspection_status === 'Approved for resale') {
    for (const item of returned.items) {
      const row = db.inventory.find(r => r.location_id === returned.locationId && r.product_id === item.productId);
      if (row) row.quantity += Number(item.quantity);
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
  const refund = { id: id('REF'), returnId: req.body.returnId, amount, method: method.name, reference_number: req.body.referenceNumber || '', cashierSessionId: findActiveSession(req.user.id)?.id || null, verificationStatus: 'manually_recorded', status: 'Processed', processed_at: new Date().toISOString() };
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

app.get('/api/projects', (req, res) => res.json(db.projects));
app.post('/api/projects', (req, res) => {
  const project = { id: id('PRJ'), name: req.body.name, description: req.body.description || '', start_date: req.body.startDate || null, end_date: req.body.endDate || null, status: 'Active', members: [] };
  db.projects.push(project); save(); audit(req, 'PROJECT_CREATED', project.id);
  res.status(201).json(project);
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
  if (!canManageAccounts(req.user)) return res.status(403).json({ error: 'Only a System Administrator or Managing Director may change role access' });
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
server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the existing server before starting another instance.`);
    process.exitCode = 1;
    return;
  }
  throw error;
});
