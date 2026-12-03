import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataFile = path.resolve(__dirname, '..', 'Server', 'data.json');

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');

const db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const insert = (sql, values) => pool.query(sql, values);
const toTimestamp = value => value ? new Date(value) : null;

await pool.query('BEGIN');
try {
  for (const x of db.locations || []) {
    await insert('INSERT INTO locations (id, code, name) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name', [x.id, x.code, x.name]);
  }
  for (const x of db.users || []) {
    await insert(`INSERT INTO users (id,name,email,personal_email,password_hash,role,location_id,active,token_version)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,email=EXCLUDED.email,personal_email=EXCLUDED.personal_email,password_hash=EXCLUDED.password_hash,role=EXCLUDED.role,location_id=EXCLUDED.location_id,active=EXCLUDED.active,token_version=EXCLUDED.token_version`,
      [x.id, x.name, x.email, x.personalEmail || x.email, x.passwordHash, x.role, x.locationId || null, x.active !== false, x.tokenVersion || 0]);
  }
  for (const x of db.products || []) {
    await insert(`INSERT INTO products (id,code,name,size,retail_price,wholesale_price,reorder_level)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,size=EXCLUDED.size,retail_price=EXCLUDED.retail_price,wholesale_price=EXCLUDED.wholesale_price,reorder_level=EXCLUDED.reorder_level`,
      [x.id, x.code, x.name, x.size || '', x.retail_price, x.wholesale_price, x.reorder_level || 0]);
  }
  for (const x of db.cartons || []) {
    await insert(`INSERT INTO cartons (id,code,name,price) VALUES ($1,$2,$3,$4)
      ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,price=EXCLUDED.price`, [x.id, x.code, x.name, x.price]);
    for (const item of x.items || []) {
      await insert(`INSERT INTO carton_items (carton_id,product_id,quantity) VALUES ($1,$2,$3)
        ON CONFLICT (carton_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity`, [x.id, item.productId, item.quantity]);
    }
  }
  for (const x of db.inventory || []) {
    const cartonQuantity = Number(x.carton_quantity || 0);
    const loosePackQuantity = Number(x.loose_pack_quantity ?? Math.max(0, Number(x.quantity || 0) - cartonQuantity * 24));
    const reservedCartons = Number(x.reserved_cartons || 0);
    const reservedPacks = Number(x.reserved_packs ?? Math.max(0, Number(x.reserved_quantity || 0) - reservedCartons * 24));
    await insert(`INSERT INTO inventory (location_id,product_id,quantity,reserved_quantity,carton_quantity,loose_pack_quantity,reserved_cartons,reserved_packs,reorder_level)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (location_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity,reserved_quantity=EXCLUDED.reserved_quantity,carton_quantity=EXCLUDED.carton_quantity,loose_pack_quantity=EXCLUDED.loose_pack_quantity,reserved_cartons=EXCLUDED.reserved_cartons,reserved_packs=EXCLUDED.reserved_packs,reorder_level=EXCLUDED.reorder_level`,
      [x.location_id, x.product_id, x.quantity, x.reserved_quantity || 0, cartonQuantity, loosePackQuantity, reservedCartons, reservedPacks, x.reorder_level || 0]);
  }
  for (const x of db.customers || []) {
    await insert(`INSERT INTO customers (id,name,phone,email,address,shop_name,contact_person_name,credit_limit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,phone=EXCLUDED.phone,email=EXCLUDED.email,address=EXCLUDED.address,shop_name=EXCLUDED.shop_name,contact_person_name=EXCLUDED.contact_person_name,credit_limit=EXCLUDED.credit_limit`,
      [x.id, x.name, x.phone || null, x.email || null, x.address || null, x.shop_name || x.business_name || null, x.contact_person_name || null, x.credit_limit || 0]);
  }
  for (const x of db.paymentMethods || []) {
    await insert(`INSERT INTO payment_methods (id,name,active) VALUES ($1,$2,$3)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,active=EXCLUDED.active`, [x.id, x.name, x.active !== false]);
  }
  for (const x of db.cashierSessions || []) {
    await insert(`INSERT INTO cashier_sessions (id,cashier_id,location_id,opening_cash,opened_at,status)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,closed_at=EXCLUDED.closed_at`,
      [x.id, x.cashierId, x.locationId, x.openingCash || 0, toTimestamp(x.openedAt), x.status]);
  }
  for (const x of db.sales || []) {
    await insert(`INSERT INTO sales (id,receipt_number,location_id,customer_id,cashier_id,cashier_session_id,sale_type,discount,subtotal,total,amount_paid,balance_due,payment_status,status,legacy_quantity,legacy_import_key,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      ON CONFLICT (id) DO NOTHING`,
      [x.id, x.receipt_number, x.locationId, x.customerId || null, x.cashierId, x.cashierSessionId || null, x.saleType, x.discount || 0, x.subtotal, x.total, x.amountPaid || 0, x.balanceDue || 0, x.paymentStatus, x.status, x.legacyQuantity || null, x.legacyImportKey || null, toTimestamp(x.created_at)]);
    for (const item of x.items || []) {
      if (!item.productId && !item.cartonId) continue;
      await insert(`INSERT INTO sale_items (sale_id,product_id,carton_id,quantity,unit_price) VALUES ($1,$2,$3,$4,$5)`,
        [x.id, item.productId || null, item.cartonId || null, item.quantity, item.unitPrice]);
    }
    for (const p of x.payments || []) {
      const method = (db.paymentMethods || []).find(m => m.name === p.method);
      await insert(`INSERT INTO sale_payments (sale_id,payment_method_id,method_name,amount,reference_code,verification_status,recorded_by,cashier_session_id,recorded_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [x.id, method?.id || null, p.method, p.amount, p.referenceCode || null, p.verificationStatus || 'manually_recorded', p.recordedBy || null, p.cashierSessionId || null, toTimestamp(p.recordedAt)]);
    }
  }
  for (const x of db.orders || []) {
    await insert(`INSERT INTO orders (id,order_number,customer_id,location_id,assigned_employee_id,source,sale_type,subtotal,discount,delivery_charge,total,amount_paid,payment_status,status,reserve_stock,reservation_status,reservation_expires_at,delivery_details,notes,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO NOTHING`,
      [x.id, x.order_number, x.customerId || null, x.locationId, x.assignedEmployeeId || null, x.source, x.saleType, x.subtotal, x.discount || 0, x.deliveryCharge || 0, x.total, x.amount_paid || 0, x.payment_status, x.status, x.reserveStock || false, x.reservationStatus || 'None', toTimestamp(x.reservationExpiresAt), x.deliveryDetails || null, x.notes || null, toTimestamp(x.created_at)]);
    for (const item of x.items || []) {
      await insert(`INSERT INTO order_items (order_id,product_id,carton_id,quantity,unit_price) VALUES ($1,$2,$3,$4,$5)`,
        [x.id, item.productId || null, item.cartonId || null, item.quantity, item.unitPrice]);
    }
  }
  for (const x of db.tasks || []) {
    await insert(`INSERT INTO tasks (id,title,description,assigned_to,priority,deadline,status,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [x.id, x.title, x.description || null, x.assignedTo || null, x.priority, toTimestamp(x.deadline), x.status, toTimestamp(x.created_at)]);
  }
  for (const x of db.audit || []) {
    await insert(`INSERT INTO audit_log (id,user_id,type,reference,details,location_id,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [x.id, x.userId || null, x.type, x.reference || null, JSON.stringify(x.details || {}), x.location || null, toTimestamp(x.createdAt)]);
  }
  await insert(`INSERT INTO application_settings (key,value) VALUES ('reservationExpiryHours',$1),('companyProfile',$2)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
    [JSON.stringify(db.reservationExpiryHours ?? 24), JSON.stringify(db.companyProfile || {})]);

  await pool.query('COMMIT');
  console.log('Existing JSON data imported into PostgreSQL.');
} catch (error) {
  await pool.query('ROLLBACK');
  throw error;
} finally {
  await pool.end();
}
