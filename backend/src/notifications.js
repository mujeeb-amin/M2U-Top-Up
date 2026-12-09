import { recordScope, stockScope } from './access.js';

export const notificationDefaults = Object.freeze({
  inApp: true,
  lowStock: true,
  pendingApproval: true,
  failedTransaction: true,
  receivableReminder: true,
  payableReminder: true,
  paymentReminder: false,
});

const preferenceKeys = Object.keys(notificationDefaults);
function canReadEventModule(user, roles, permission) {
  if (user.role === 'ADMIN') return true;
  return user.permissionsConfigured === true
    ? user.permissions?.includes(permission)
    : roles.includes(user.role);
}
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

export function registerNotificationRoutes(router, db, audit) {
  router.get('/notification-preferences', async (req, res) => {
    const row = await db.notificationPreference.findUnique({ where: { userId: req.user.id } });
    res.json({ ...notificationDefaults, ...(row ?? {}) });
  });

  router.put('/notification-preferences', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        !Object.keys(body).length || Object.keys(body).some((key) => !preferenceKeys.includes(key)) ||
        Object.values(body).some((value) => typeof value !== 'boolean')) fail('Invalid notification preferences');
    if (body.paymentReminder === true) fail('Payment reminders require a configured due-date workflow');
    const saved = await db.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id: req.user.id }, select: { id: true, active: true } });
      if (!current?.active) fail('Forbidden', 403);
      const existing = await tx.notificationPreference.findUnique({ where: { userId: current.id } });
      const data = { ...notificationDefaults, ...(existing ?? {}), ...body };
      const row = await tx.notificationPreference.upsert({
        where: { userId: current.id },
        create: { userId: current.id, ...data },
        update: Object.fromEntries(Object.entries(body)),
      });
      await audit(tx, req.user, 'UPDATE_NOTIFICATION_PREFERENCES', Object.keys(body).sort().join(','));
      return row;
    }, { isolationLevel: 'Serializable' });
    res.json(saved);
  });

  router.get('/notifications', async (req, res) => {
    const prefs = { ...notificationDefaults, ...(await db.notificationPreference.findUnique({ where: { userId: req.user.id } }) ?? {}) };
    if (!prefs.inApp) return res.json({ rows: [], total: 0 });
    const rows = [];
    const add = (type, id, createdAt, data) => {
      if (prefs[type]) rows.push({ id: `${type}:${id}`, type, createdAt, ...data });
    };
    const scope = stockScope(req.user);
    if (prefs.lowStock && canReadEventModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER', 'AGENCY'], 'stocks')) {
      const branchId = scope.branchId ?? null;
      const agencyId = scope.agencyId ?? null;
      const lowStocks = await db.$queryRaw`
        SELECT n.id, n.name, n."lowStock" AS threshold,
          SUM(s.available)::bigint AS available, MAX(s."updatedAt") AS "updatedAt"
        FROM "Stock" s
        JOIN "Sim" sim ON sim.id = s."simId" AND sim.active = true
        JOIN "Network" n ON n.id = sim."networkId" AND n.active = true
        WHERE s.active = true
          AND (${branchId}::text IS NULL OR s."branchId" = ${branchId})
          AND (${agencyId}::text IS NULL OR s."agencyId" = ${agencyId})
        GROUP BY n.id, n.name, n."lowStock"
        HAVING n."lowStock" > 0 AND SUM(s.available) < n."lowStock"
      `;
      for (const item of lowStocks)
        add('lowStock', item.id, item.updatedAt, { titleKey: 'notificationLowStock', values: { name: item.name, available: String(item.available), threshold: String(item.threshold) } });
    }
    if (prefs.pendingApproval && canReadEventModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'approvals')) {
      const pending = await db.approvalRequest.findMany({
        where: { status: 'PENDING', requesterId: { not: req.user.id }, approverRoles: { has: req.user.role } },
        orderBy: { createdAt: 'desc' }, take: 100,
        select: { id: true, kind: true, reference: true, createdAt: true, currency: true, amount: true },
      });
      for (const item of pending) add('pendingApproval', item.id, item.createdAt, { titleKey: 'notificationPendingApproval', values: { reference: item.reference, kind: item.kind, amount: String(item.amount), currency: item.currency } });
    }
    const salesScope = recordScope('sales', req.user);
    if (prefs.failedTransaction && salesScope !== null && canReadEventModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'SALES', 'BRANCH_MANAGER', 'AGENCY'], 'sales')) {
      const failed = await db.sale.findMany({ where: { ...salesScope, status: 'FAILED' }, orderBy: { updatedAt: 'desc' }, take: 100, select: { id: true, reference: true, updatedAt: true, destination: true } });
      for (const item of failed) add('failedTransaction', item.id, item.updatedAt, { titleKey: 'notificationFailedTransaction', values: { reference: item.reference, destination: item.destination } });
    }
    if (prefs.receivableReminder && salesScope !== null && canReadEventModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER', 'AGENCY'], 'statements')) {
      const invoices = await db.sale.findMany({ where: { ...salesScope, status: 'SUCCESS' }, orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, reference: true, customerId: true, price: true, paid: true, createdAt: true, customer: { select: { name: true } } } });
      const allocations = invoices.length ? await db.paymentAllocation.groupBy({ by: ['invoiceId'], where: { invoiceType: 'SALE', invoiceId: { in: invoices.map((row) => row.id) } }, _sum: { amount: true } }) : [];
      const allocated = new Map(allocations.map((row) => [row.invoiceId, row._sum.amount ?? 0n]));
      for (const item of invoices) {
        const due = item.price - item.paid - (allocated.get(item.id) ?? 0n);
        if (due > 0n) add('receivableReminder', item.id, item.createdAt, { titleKey: 'notificationReceivable', values: { reference: item.reference, party: item.customer.name, amount: String(due), currency: 'AFN' } });
      }
    }
    const purchaseScope = recordScope('purchases', req.user);
    if (prefs.payableReminder && purchaseScope !== null && canReadEventModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'statements')) {
      const invoices = await db.purchase.findMany({ where: { ...purchaseScope }, orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, reference: true, supplierId: true, cost: true, paid: true, createdAt: true, supplier: { select: { name: true } } } });
      const allocations = invoices.length ? await db.paymentAllocation.groupBy({ by: ['invoiceId'], where: { invoiceType: 'PURCHASE', invoiceId: { in: invoices.map((row) => row.id) } }, _sum: { amount: true } }) : [];
      const allocated = new Map(allocations.map((row) => [row.invoiceId, row._sum.amount ?? 0n]));
      for (const item of invoices) {
        const due = item.cost - item.paid - (allocated.get(item.id) ?? 0n);
        if (due > 0n) add('payableReminder', item.id, item.createdAt, { titleKey: 'notificationPayable', values: { reference: item.reference, party: item.supplier.name, amount: String(due), currency: 'AFN' } });
      }
    }
    rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt) || a.id.localeCompare(b.id));
    res.json({ rows: rows.slice(0, 100), total: rows.length });
  });
}
