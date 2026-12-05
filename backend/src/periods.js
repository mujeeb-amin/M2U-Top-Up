import { balance, ensureLedger } from './finance.js';
import { hasModulePermission } from './access.js';

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const date = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail('Use YYYY-MM-DD dates');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    fail('Invalid date');
  return parsed;
};

export function registerPeriodRoutes(router, db) {
  router.get('/periods', async (req, res) => {
    if (!['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(req.user.role) && !hasModulePermission(req.user, 'accountingPeriods'))
      fail('Forbidden', 403);
    res.json({
      plans: await db.accountingPeriodPlan.findMany({ orderBy: { startsAt: 'desc' }, take: 100 }),
      rows: await db.accountingPeriod.findMany({
        orderBy: { startsAt: 'desc' },
        take: 100,
      }),
    });
  });
  router.post('/periods', async (req, res) => {
    if (!['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(req.user.role)) fail('Forbidden', 403);
    const startsAt = date(req.body.startsAt), endsAt = date(req.body.endsAt);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (startsAt >= endsAt || !reason || reason.length > 500) fail('Invalid period or reason');
    const row = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('LOCK TABLE "AccountingPeriodPlan", "AccountingPeriod" IN SHARE ROW EXCLUSIVE MODE');
      const overlap = { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };
      if (await tx.accountingPeriodPlan.findFirst({ where: overlap }) || await tx.accountingPeriod.findFirst({ where: overlap })) fail('Accounting period overlaps an existing period', 409);
      const plan = await tx.accountingPeriodPlan.create({ data: { startsAt, endsAt, reason, createdById: req.user.id } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'ACCOUNTING_PERIOD_CREATED', reference: plan.id } });
      return plan;
    }, { isolationLevel: 'Serializable' });
    res.status(201).json(row);
  });
  router.post('/periods/:id/request-close', async (req, res) => {
    if (!['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(req.user.role)) fail('Forbidden', 403);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (!reason || reason.length > 500) fail('Close reason is required');
    const row = await db.$transaction(async (tx) => {
      const plan = await tx.accountingPeriodPlan.findUnique({ where: { id: req.params.id } });
      if (!plan) fail('Period not found', 404);
      if (plan.closedPeriodId || plan.closeRequestedById) fail('Period close already requested or completed', 409);
      if (plan.endsAt > new Date()) fail('Period has not ended', 409);
      const updated = await tx.accountingPeriodPlan.update({ where: { id: plan.id }, data: { closeRequestedById: req.user.id, closeReason: reason, closeRequestedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'ACCOUNTING_PERIOD_CLOSE_REQUESTED', reference: plan.id } });
      return updated;
    }, { isolationLevel: 'Serializable' });
    res.json(row);
  });
  router.post('/periods/:id/correct', async (req) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    fail('Reopening or restating a closed period requires a configured correction policy and independent authorization. Post an authorized compensating transaction in an open period instead.', 409);
  });
  router.post('/periods/close', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const startsAt = date(req.body.startsAt);
    const endsAt = date(req.body.endsAt);
    const reason =
      typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (
      startsAt >= endsAt ||
      endsAt > new Date() ||
      !reason ||
      reason.length > 500
    )
      fail('Invalid period or close reason');
    const row = await db.$transaction(
      async (tx) => {
        // Freeze posting tables before validation and snapshot creation. Writers
        // already in progress finish first; later writers recheck closed dates.
        await tx.$executeRawUnsafe('LOCK TABLE "Stock", "Journal", "JournalLine", "Movement", "Sale", "Purchase", "Transfer", "FinanceOperation", "ApprovalRequest", "PaymentAllocation", "ForeignExchange", "AccountingPeriod" IN SHARE ROW EXCLUSIVE MODE');
        const plan = await tx.accountingPeriodPlan.findFirst({ where: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
        if (plan) {
          if (+plan.startsAt !== +startsAt || +plan.endsAt !== +endsAt) fail('Close the exact planned period; overlapping date changes cannot bypass authorization', 409);
          if (plan.closedPeriodId || !plan.closeRequestedById) fail('Request period closing before approval', 409);
          if (plan.closeRequestedById === req.user.id) fail('A different administrator must authorize period closing', 403);
        }
        if (
          await tx.accountingPeriod.findFirst({
            where: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
          })
        )
          fail('Accounting period overlaps an existing close', 409);
        await ensureLedger(tx);
        const pending = await tx.sale.count({
          where: {
            createdAt: { gte: startsAt, lt: endsAt },
            status: { in: ['PENDING', 'DRAFT', 'AWAITING_APPROVAL'] },
          },
        });
        if (pending)
          fail('Resolve pending sales before closing this period', 409);
        const approvals = await tx.approvalRequest.count({
          where: { status: 'PENDING', createdAt: { lt: endsAt } },
        });
        if (approvals) fail('Resolve pending approvals before closing this period', 409);
        const unbalanced = await tx.$queryRaw`
        SELECT j.id FROM "Journal" j LEFT JOIN "JournalLine" l ON l."journalId" = j.id
        WHERE j."createdAt" >= ${startsAt} AND j."createdAt" < ${endsAt}
        GROUP BY j.id HAVING COUNT(l.id) < 2 OR COALESCE(SUM(l.debit - l.credit), 0) <> 0 LIMIT 1`;
        if (unbalanced.length) fail('Journal entries need reconciliation', 409);
        const stockMismatch = await tx.$queryRaw`
        WITH movement_totals AS (
          SELECT "stockId", SUM(CASE WHEN kind = 'SALE' THEN 0 ELSE amount END) AS available,
          SUM(CASE WHEN kind IN ('RESERVE', 'RELEASE') THEN -amount WHEN kind = 'SALE' THEN amount ELSE 0 END) AS reserved
          FROM "Movement" GROUP BY "stockId"
        ) SELECT s.id FROM "Stock" s LEFT JOIN movement_totals m ON m."stockId" = s.id
        WHERE s.available <> COALESCE(m.available, 0) OR s.reserved <> COALESCE(m.reserved, 0) LIMIT 1`;
        const inventory = await tx.stock.aggregate({ _sum: { value: true } });
        if (
          stockMismatch.length ||
          (inventory._sum.value ?? 0n) !==
            (await balance(tx, 'INVENTORY', 'AFN'))
        )
          fail('Inventory needs reconciliation before closing', 409);
        const lines = await tx.$queryRaw`
        SELECT j.currency, l.account,
          SUM(l.debit)::text AS debit, SUM(l.credit)::text AS credit
        FROM "Journal" j JOIN "JournalLine" l ON l."journalId" = j.id
        WHERE j."createdAt" >= ${startsAt} AND j."createdAt" < ${endsAt}
        GROUP BY j.currency, l.account ORDER BY j.currency, l.account`;
        const snapshot = {
          version: 2,
          interval: '[startsAt, endsAt)',
          inventoryValue: String(inventory._sum.value ?? 0n),
          validatedAt: new Date().toISOString(),
          journalCount: await tx.journal.count({
            where: { createdAt: { gte: startsAt, lt: endsAt } },
          }),
          lines,
        };
        const saved = await tx.accountingPeriod.create({
          data: { startsAt, endsAt, reason, closedById: req.user.id, snapshot },
        });
        if (plan) await tx.accountingPeriodPlan.update({ where: { id: plan.id }, data: { closedPeriodId: saved.id } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ACCOUNTING_PERIOD_CLOSED',
            reference: saved.id,
          },
        });
        return saved;
      },
      { isolationLevel: 'Serializable' },
    );
    res.status(201).json(row);
  });
}
