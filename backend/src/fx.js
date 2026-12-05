import { cr, dr, ensureLedger, post } from './finance.js';
import { postingScope } from './organization.js';
import { hasModulePermission } from './access.js';

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const text = (value, max = 160) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    fail('Invalid required text');
  return value.trim();
};
const money = (value) => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value))) fail('Invalid amount');
  const [whole, fraction = ''] = String(value).split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents <= 0n) fail('Amount must be positive');
  return cents;
};
const roles = new Set(['ADMIN', 'MANAGER', 'ACCOUNTANT']);
async function executeFx(tx, body, actor) {
  await ensureLedger(tx);
  const { reference, fromCurrency, toCurrency, fromAmount, toAmount, note } =
    body;
  const scope = await postingScope(tx, body, actor);
  await post(
    tx,
    actor,
    `FX:OUT:${reference}`,
    'FX_OUT',
    fromCurrency,
    [dr('FX_CLEARING', fromAmount), cr('CASH', fromAmount)],
    note,
    scope ? { ...scope, enforceCash: true } : null,
  );
  await post(
    tx,
    actor,
    `FX:IN:${reference}`,
    'FX_IN',
    toCurrency,
    [dr('CASH', toAmount), cr('FX_CLEARING', toAmount)],
    note,
    scope,
  );
  const saved = await tx.foreignExchange.create({
    data: {
      reference,
      fromCurrency,
      toCurrency,
      fromAmount,
      toAmount,
      rateNumerator: toAmount,
      rateDenominator: fromAmount,
      note,
      actorId: actor.id,
    },
  });
  await tx.auditLog.create({
    data: { actorId: actor.id, action: 'FOREIGN_EXCHANGE', reference },
  });
  return saved;
}
export async function approveFx(tx, body, actor) {
  return executeFx(
    tx,
    {
      ...body,
      fromAmount: BigInt(body.fromAmount),
      toAmount: BigInt(body.toAmount),
    },
    actor,
  );
}

export function registerFxRoutes(router, db) {
  router.get('/fx', async (req, res) => {
    if (!roles.has(req.user.role) && req.user.role !== 'AUDITOR' && !hasModulePermission(req.user, 'foreignExchange'))
      fail('Forbidden', 403);
    const rows = await db.foreignExchange.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ rows, total: await db.foreignExchange.count() });
  });
  router.post('/fx', async (req, res) => {
    if (!roles.has(req.user.role)) fail('Forbidden', 403);
    const body = req.body;
    const reference = text(body.reference, 100);
    const fromCurrency = text(body.fromCurrency, 3);
    const toCurrency = text(body.toCurrency, 3);
    const fromAmount = money(body.fromAmount);
    const toAmount = money(body.toAmount);
    const note = text(body.note, 500);
    if (
      !['AFN', 'USD'].includes(fromCurrency) ||
      !['AFN', 'USD'].includes(toCurrency) ||
      fromCurrency === toCurrency
    )
      fail('Choose two different supported currencies');
    const row = await db.$transaction(
      async (tx) => {
        const scope = await postingScope(tx, body, req.user);
        const policy =
          (await tx.approvalPolicy.findUnique({
            where: { id: `FINANCE:FX_${fromCurrency}:${fromCurrency}` },
          })) ??
          (await tx.approvalPolicy.findUnique({
            where: { id: `FINANCE:FX:${fromCurrency}` },
          }));
        if (
          policy?.enabled &&
          (policy.threshold === null || fromAmount >= policy.threshold)
        ) {
          const request = await tx.approvalRequest.create({
            data: {
              kind: 'FX',
              reference,
              payload: {
                reference,
                fromCurrency,
                toCurrency,
                fromAmount: fromAmount.toString(),
                toAmount: toAmount.toString(),
                note,
                branchId: scope?.branchId ?? null,
                agencyId: scope?.agencyId ?? null,
              },
              amount: fromAmount,
              currency: fromCurrency,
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
              action: 'FX_APPROVAL_REQUESTED',
              reference,
            },
          });
          return { pending: true, row: request };
        }
        return {
          pending: false,
          row: await executeFx(
            tx,
            { reference, fromCurrency, toCurrency, fromAmount, toAmount, note, ...scope },
            req.user,
          ),
        };
      },
      { isolationLevel: 'Serializable' },
    );
    res.status(row.pending ? 202 : 201).json(row.row);
  });
}
