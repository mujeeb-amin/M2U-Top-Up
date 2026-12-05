import { balance, cr, dr, ensureLedger, post } from './finance.js';
import { financeReversalReference } from './corrections.js';
import { hasModulePermission } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const required = (value, length = 160) => {
  if (typeof value !== 'string' || !value.trim() || value.length > length)
    fail('Invalid required text');
  return value.trim();
};
const money = (value) => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value))) fail('Invalid amount');
  const [w, f = ''] = String(value).split('.');
  const n = BigInt(w) * 100n + BigInt(f.padEnd(2, '0'));
  if (n <= 0n) fail('Amount must be positive');
  return n;
};
const staff = (u) => ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(u.role);
export async function approveAllocation(tx, body, actor) {
  const { invoiceType, invoiceId, method, reference, sourceAdvanceId } = body;
  const amount = BigInt(body.amount);
  await ensureLedger(tx);
  const invoice =
    invoiceType === 'SALE'
      ? await tx.sale.findUnique({ where: { id: invoiceId } })
      : await tx.purchase.findUnique({ where: { id: invoiceId } });
  if (!invoice || (invoiceType === 'SALE' && invoice.status !== 'SUCCESS'))
    fail('Invoice cannot receive allocation', 409);
  const stock = await tx.stock.findUnique({ where: { id: invoice.stockId }, select: { branchId: true, agencyId: true } });
  if (!stock) fail('Invoice stock scope is missing', 409);
  const partyId =
    invoiceType === 'SALE' ? invoice.customerId : invoice.supplierId;
  const due =
    invoiceType === 'SALE'
      ? invoice.price - invoice.paid
      : invoice.cost - invoice.paid;
  const old = await tx.paymentAllocation.aggregate({
    where: { invoiceType, invoiceId },
    _sum: { amount: true },
  });
  if (due - (old._sum.amount ?? 0n) < amount)
    fail('Payment exceeds invoice balance', 409);
  const debt = await balance(
    tx,
    invoiceType === 'SALE' ? 'AR' : 'AP',
    'AFN',
    partyId,
  );
  if (invoiceType === 'SALE' ? debt < amount : -debt < amount)
    fail('Party ledger balance is insufficient for allocation', 409);
  if (method === 'ADVANCE') {
    const source = await tx.financeOperation.findUnique({
      where: { id: sourceAdvanceId },
    });
    const kind =
      invoiceType === 'SALE' ? 'CUSTOMER_ADVANCE' : 'SUPPLIER_ADVANCE';
    if (
      !source ||
      source.kind !== kind ||
      source.partyId !== partyId ||
      source.currency !== 'AFN'
    )
      fail('Advance does not match this invoice', 409);
    const sourceJournal = await tx.journal.findUnique({
      where: { reference: `FIN:${source.reference}` },
      include: { scopeAssignment: true },
    });
    const sourceBranchId = sourceJournal?.branchId ?? sourceJournal?.scopeAssignment?.branchId ?? null;
    const sourceAgencyId = sourceJournal?.branchId ? sourceJournal.agencyId : sourceJournal?.scopeAssignment?.agencyId ?? null;
    if (!sourceJournal || !sourceBranchId || sourceBranchId !== stock.branchId || sourceAgencyId !== stock.agencyId)
      fail('Advance organization is unassigned or differs from the invoice; reconcile it before allocation', 409);
    if (
      await tx.journal.findUnique({
        where: { reference: financeReversalReference(source.reference) },
      })
    )
      fail('Advance has been reversed', 409);
    const used = await tx.paymentAllocation.aggregate({
      where: { sourceAdvanceId },
      _sum: { amount: true },
    });
    if (source.amount - (used._sum.amount ?? 0n) < amount)
      fail('Payment exceeds remaining advance', 409);
    const b = await balance(tx, kind, 'AFN', partyId);
    if (invoiceType === 'SALE' ? -b < amount : b < amount)
      fail('Advance ledger balance is insufficient', 409);
  }
  const lines =
    invoiceType === 'SALE'
      ? method === 'CASH'
        ? [dr('CASH', amount), cr('AR', amount, partyId)]
        : [dr('CUSTOMER_ADVANCE', amount, partyId), cr('AR', amount, partyId)]
      : method === 'CASH'
        ? [dr('AP', amount, partyId), cr('CASH', amount)]
        : [dr('AP', amount, partyId), cr('SUPPLIER_ADVANCE', amount, partyId)];
  await post(
    tx,
    actor,
    'ALLOC:' + reference,
    'ALLOCATION',
    'AFN',
    lines,
    invoiceType + ':' + invoice.reference,
    stock,
  );
  const row = await tx.paymentAllocation.create({
    data: {
      reference,
      invoiceType,
      invoiceId,
      partyId,
      method,
      sourceAdvanceId,
      amount,
      actorId: actor.id,
    },
  });
  await tx.auditLog.create({
    data: { actorId: actor.id, action: 'PAYMENT_ALLOCATION', reference },
  });
  return row;
}
export function registerAllocationRoutes(router, db) {
  router.get('/allocations', async (req, res) => {
    if (!staff(req.user) && req.user.role !== 'AUDITOR' && !hasModulePermission(req.user, 'finance')) fail('Forbidden', 403);
    res.json({
      rows: await db.paymentAllocation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      total: await db.paymentAllocation.count(),
    });
  });
  router.get('/allocations/options', async (req, res) => {
    if (!staff(req.user)) fail('Forbidden', 403);
    const [sales, purchases, advances] = await Promise.all([
      db.sale.findMany({
        where: { status: 'SUCCESS' },
        select: {
          id: true,
          reference: true,
          customerId: true,
          price: true,
          paid: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      db.purchase.findMany({
        select: {
          id: true,
          reference: true,
          supplierId: true,
          cost: true,
          paid: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      db.financeOperation.findMany({
        where: { kind: { in: ['CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE'] } },
        select: {
          id: true,
          reference: true,
          kind: true,
          partyId: true,
          amount: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    const ids = [...sales.map((x) => x.id), ...purchases.map((x) => x.id)];
    const src = advances.map((x) => x.id);
    const [alloc, used] = await Promise.all([
      db.paymentAllocation.groupBy({
        by: ['invoiceId'],
        where: { invoiceId: { in: ids } },
        _sum: { amount: true },
      }),
      db.paymentAllocation.groupBy({
        by: ['sourceAdvanceId'],
        where: { sourceAdvanceId: { in: src } },
        _sum: { amount: true },
      }),
    ]);
    const ai = new Map(alloc.map((x) => [x.invoiceId, x._sum.amount ?? 0n]));
    const as = new Map(
      used.map((x) => [x.sourceAdvanceId, x._sum.amount ?? 0n]),
    );
    res.json({
      invoices: [
        ...sales.map((x) => ({
          id: x.id,
          invoiceType: 'SALE',
          reference: x.reference,
          partyId: x.customerId,
          remaining: x.price - x.paid - (ai.get(x.id) ?? 0n),
        })),
        ...purchases.map((x) => ({
          id: x.id,
          invoiceType: 'PURCHASE',
          reference: x.reference,
          partyId: x.supplierId,
          remaining: x.cost - x.paid - (ai.get(x.id) ?? 0n),
        })),
      ].filter((x) => x.remaining > 0n),
      advances: advances
        .map((x) => ({ ...x, remaining: x.amount - (as.get(x.id) ?? 0n) }))
        .filter((x) => x.remaining > 0n),
    });
  });
  router.post('/allocations', async (req, res) => {
    if (!staff(req.user)) fail('Forbidden', 403);
    const b = req.body,
      invoiceType = required(b.invoiceType),
      invoiceId = required(b.invoiceId),
      method = required(b.method),
      reference = required(b.reference, 100),
      amount = money(b.amount);
    if (
      !['SALE', 'PURCHASE'].includes(invoiceType) ||
      !['CASH', 'ADVANCE'].includes(method)
    )
      fail('Invalid allocation type');
    const sourceAdvanceId =
      method === 'ADVANCE' ? required(b.sourceAdvanceId) : null;
    const result = await db.$transaction(
      async (tx) => {
        const policy = await tx.approvalPolicy.findUnique({
          where: { id: 'FINANCE:ALLOCATION:AFN' },
        });
        if (
          policy?.enabled &&
          (policy.threshold === null || amount >= policy.threshold)
        ) {
          const request = await tx.approvalRequest.create({
            data: {
              kind: 'ALLOCATION',
              reference,
              payload: {
                invoiceType,
                invoiceId,
                method,
                sourceAdvanceId,
                reference,
                amount: amount.toString(),
              },
              amount,
              currency: 'AFN',
              approverRoles: policy.approverRoles,
              requesterId: req.user.id,
            },
          });
          await tx.approvalEvent.create({
            data: {
              requestId: request.id,
              actorId: req.user.id,
              action: 'REQUESTED',
              reason: '',
            },
          });
          await tx.auditLog.create({
            data: {
              actorId: req.user.id,
              action: 'ALLOCATION_APPROVAL_REQUESTED',
              reference,
            },
          });
          return { pending: true, row: request };
        }
        return {
          pending: false,
          row: await approveAllocation(
            tx,
            {
              invoiceType,
              invoiceId,
              method,
              sourceAdvanceId,
              reference,
              amount,
            },
            req.user,
          ),
        };
      },
      { isolationLevel: 'Serializable' },
    );
    res.status(result.pending ? 202 : 201).json(result.row);
  });
}
