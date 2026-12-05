import { balance, checkLines, ensureLedger, post, dr, cr } from './finance.js';
import { recordScope } from './access.js';

const saleCancellationRoles = ['ADMIN', 'MANAGER'];
const financeReversalRoles = ['ADMIN', 'MANAGER', 'ACCOUNTANT'];
const financeReversalKind = 'FINANCE_REVERSAL';
const recordedScope = (journal) => journal?.branchId
  ? { branchId: journal.branchId, agencyId: journal.agencyId }
  : journal?.scopeAssignment?.branchId
    ? { branchId: journal.scopeAssignment.branchId, agencyId: journal.scopeAssignment.agencyId }
    : null;
const reversalPolicyId = (operationType, currency) =>
  `FINANCE:REVERSAL_${operationType}:${currency}`;

// Finance operations post one debit and one credit, with a party on the
// receivable, payable, or advance side only.
const financeAccounts = {
  CAPITAL: ['CASH', 'CAPITAL'],
  DRAW: ['DRAW', 'CASH'],
  EXPENSE: ['EXPENSE', 'CASH'],
  COMMISSION: ['COMMISSION', 'CASH'],
  COMMISSION_PAYOUT: ['COMMISSION_PAYABLE', 'CASH', 'debit'],
  CUSTOMER_PAYMENT: ['CASH', 'AR', 'credit'],
  SUPPLIER_PAYMENT: ['AP', 'CASH', 'debit'],
  CUSTOMER_ADVANCE: ['CASH', 'CUSTOMER_ADVANCE', 'credit'],
  SUPPLIER_ADVANCE: ['SUPPLIER_ADVANCE', 'CASH', 'debit'],
  SALARY_ACCRUAL: ['SALARY', 'SALARY_PAYABLE', 'credit'],
  SALARY_PAYMENT: ['SALARY_PAYABLE', 'CASH', 'debit'],
  EMPLOYEE_ADVANCE: ['EMPLOYEE_ADVANCE', 'CASH', 'debit'],
};
const creditBalanceAccounts = new Set([
  'CAPITAL',
  'AP',
  'SALARY_PAYABLE',
  'CUSTOMER_ADVANCE',
  'COMMISSION_PAYABLE',
]);

function reject(message, status) {
  throw Object.assign(new Error(message), { status });
}

function correctionReason(user, roles, input) {
  if (!roles.includes(user?.role)) reject('Forbidden', 403);
  const reason = typeof input === 'string' ? input.trim() : '';
  if (!reason || reason.length > 500)
    reject('Enter a correction reason of up to 500 characters', 400);
  return reason;
}

export const financeReversalReference = (reference) => `REV:FIN:${reference}`;

async function writeAudit(tx, user, action, reference, reason) {
  // AuditLog has a reference column but no note column.
  await tx.auditLog.create({
    data: {
      actorId: user.id,
      action,
      reference: JSON.stringify({ reference, reason }),
    },
  });
}

async function validateReversalPeriod(tx, createdAt) {
  const now = new Date();
  if (
    await tx.accountingPeriod.findFirst({
      where: {
        OR: [
          { startsAt: { lte: now }, endsAt: { gt: now } },
          { startsAt: { lte: createdAt }, endsAt: { gt: createdAt } },
        ],
      },
    })
  )
    reject('Accounting period is closed', 409);
}

async function queueReversal(tx, user, operation, input) {
  const reason = input.reason;
  const operationType = input.operationType;
  const policy = await tx.approvalPolicy.findUnique({
    where: { id: reversalPolicyId(operationType, operation.currency) },
  });
  if (policy && !policy.enabled)
    reject('Reversal approvals are disabled for this operation', 409);
  const approverRoles =
    policy?.approverRoles ??
    (['PURCHASE', 'TRANSFER'].includes(operationType)
      ? ['ADMIN', 'MANAGER']
      : financeReversalRoles);
  const existingRequest = await tx.approvalRequest.findUnique({
    where: { reference: operation.reference },
    select: { id: true },
  });
  if (existingRequest) reject('A reversal request already exists', 409);
  const request = await tx.approvalRequest.create({
    data: {
      kind: 'REVERSAL',
      reference: operation.reference,
      payload: {
        targetType: input.targetType,
        targetId: input.targetId,
        operationType,
        reason,
      },
      amount: operation.amount,
      currency: operation.currency,
      approverRoles,
      requesterId: user.id,
    },
  });
  await tx.approvalEvent.create({
    data: {
      requestId: request.id,
      actorId: user.id,
      action: 'REQUESTED',
      reason,
    },
  });
  await writeAudit(
    tx,
    user,
    'REVERSAL_APPROVAL_REQUESTED',
    operation.reference,
    reason,
  );
  return request;
}

export async function cancelPendingSale(tx, user, id, input) {
  const reason = correctionReason(user, saleCancellationRoles, input);
  const sale = await tx.sale.findUnique({ where: { id } });
  if (!sale) reject('Sale not found', 404);
  if (sale.status !== 'PENDING' || sale.providerReference !== null)
    reject('Only an unresolved pending sale can be cancelled', 409);
  const [movements, journal] = await Promise.all([
    tx.movement.findMany({
      where: {
        stockId: sale.stockId,
        reference: sale.reference,
        kind: { in: ['RESERVE', 'RELEASE', 'SALE'] },
      },
      select: { kind: true, amount: true },
    }),
    tx.journal.findUnique({
      where: { reference: `SALE:${sale.reference}` },
      select: { id: true },
    }),
  ]);
  if (
    journal ||
    sale.amount <= 0n ||
    sale.cost !== 0n ||
    movements.length !== 1 ||
    movements[0].kind !== 'RESERVE' ||
    movements[0].amount !== -sale.amount
  ) {
    reject('Stock reservation needs reconciliation', 409);
  }

  const cancelled = await tx.sale.updateMany({
    where: { id, status: 'PENDING', providerReference: null },
    data: { status: 'CANCELLED' },
  });
  if (cancelled.count !== 1) reject('Sale already resolved', 409);

  const released = await tx.stock.updateMany({
    where: { id: sale.stockId, reserved: { gte: sale.amount } },
    data: {
      reserved: { decrement: sale.amount },
      available: { increment: sale.amount },
    },
  });
  if (released.count !== 1)
    reject('Stock reservation needs reconciliation', 409);

  await tx.movement.create({
    data: {
      actorId: user.id,
      stockId: sale.stockId,
      reference: sale.reference,
      kind: 'RELEASE',
      amount: sale.amount,
    },
  });
  await writeAudit(tx, user, 'SALE_CANCELLED', sale.reference, reason);
  return tx.sale.findUniqueOrThrow({ where: { id } });
}

function reversalLines(original, operation) {
  const expectedAccounts = Object.hasOwn(financeAccounts, operation.kind)
    ? financeAccounts[operation.kind]
    : null;
  if (
    !original ||
    !expectedAccounts ||
    original.kind !== operation.kind ||
    original.currency !== operation.currency ||
    original.lines.length !== 2 ||
    operation.amount <= 0n
  ) {
    reject('Original journal needs reconciliation before reversal', 409);
  }

  const [debitAccount, creditAccount, partySide] = expectedAccounts;
  const debitParty = partySide === 'debit' ? operation.partyId : '';
  const creditParty = partySide === 'credit' ? operation.partyId : '';
  const expectedDebit = original.lines.some(
    (line) =>
      line.account === debitAccount &&
      line.partyId === debitParty &&
      line.debit === operation.amount &&
      line.credit === 0n,
  );
  const expectedCredit = original.lines.some(
    (line) =>
      line.account === creditAccount &&
      line.partyId === creditParty &&
      line.credit === operation.amount &&
      line.debit === 0n,
  );
  if (!expectedDebit || !expectedCredit || (partySide && !operation.partyId))
    reject('Original journal needs reconciliation before reversal', 409);

  const lines = original.lines.map(({ account, partyId, debit, credit }) => ({
    account,
    partyId,
    debit: credit,
    credit: debit,
  }));
  checkLines(lines);
  return lines;
}

async function checkReversalBalances(tx, currency, lines) {
  for (const line of lines) {
    // post() checks cash using the same transaction.
    if (line.account === 'CASH') continue;
    const sign = creditBalanceAccounts.has(line.account) ? -1n : 1n;
    const delta = sign * (line.debit - line.credit);
    if (delta >= 0n) continue;
    const current = await balance(tx, line.account, currency, line.partyId);
    if (sign * current + delta < 0n)
      reject(`Reversal would overdraw the ${line.account} balance`, 409);
  }
}

export async function reverseFinanceOperation(tx, user, id, input) {
  const reason = correctionReason(user, financeReversalRoles, input);
  const operation = await tx.financeOperation.findUnique({ where: { id } });
  if (!operation) reject('Finance operation not found', 404);
  if (
    ['CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE'].includes(operation.kind) &&
    (await tx.paymentAllocation.findFirst({
      where: { sourceAdvanceId: operation.id },
      select: { id: true },
    }))
  )
    reject(
      'Allocated advances need an allocation correction before reversal',
      409,
    );

  const reference = financeReversalReference(operation.reference);
  await validateReversalPeriod(tx, operation.createdAt);
  const [existing, original] = await Promise.all([
    tx.journal.findUnique({ where: { reference }, select: { id: true } }),
    tx.journal.findUnique({
      where: { reference: `FIN:${operation.reference}` },
      include: { lines: true, scopeAssignment: true },
    }),
  ]);
  if (existing) reject('Finance operation already reversed', 409);
  const lines = reversalLines(original, operation);
  await ensureLedger(tx);
  await checkReversalBalances(tx, operation.currency, lines);
  const reversal = await post(
    tx,
    user,
    reference,
    financeReversalKind,
    operation.currency,
    lines,
    reason,
    recordedScope(original) ? { ...recordedScope(original), enforceCash: true } : null,
  );
  await writeAudit(tx, user, financeReversalKind, operation.reference, reason);
  return {
    id: operation.id,
    reference: operation.reference,
    reversalId: reversal.id,
    reversalReference: reversal.reference,
  };
}

function requireManager(user, input) {
  return correctionReason(user, saleCancellationRoles, input);
}

export async function reversePurchase(tx, user, id, input, approvalRequestId = null) {
  const reason = requireManager(user, input);
  const purchase = await tx.purchase.findUnique({ where: { id } });
  if (!purchase) reject('Purchase not found', 404);
  await validateReversalPeriod(tx, purchase.createdAt);
  const reference = `REV:PURCHASE:${purchase.reference}`;
  if (await tx.journal.findUnique({ where: { reference } }))
    reject('Purchase already reversed', 409);
  if (
    await tx.paymentAllocation.findFirst({
      where: { invoiceType: 'PURCHASE', invoiceId: id },
    })
  )
    reject('Allocated purchase payments must be corrected first', 409);
  const original = await tx.journal.findUnique({
    where: { reference: `PURCHASE:${purchase.reference}` },
    include: { lines: true, scopeAssignment: true, cashOwnershipReview: true },
  });
  const expected = [
    ['INVENTORY', '', purchase.cost, 0n],
    ...(purchase.paid ? [['CASH', '', 0n, purchase.paid]] : []),
    ...(purchase.cost > purchase.paid
      ? [['AP', purchase.supplierId, 0n, purchase.cost - purchase.paid]]
      : []),
  ];
  if (
    !original ||
    original.kind !== 'PURCHASE' ||
    original.currency !== 'AFN' ||
    original.lines.length !== expected.length ||
    !expected.every(([account, partyId, debit, credit]) =>
      original.lines.some(
        (line) =>
          line.account === account &&
          line.partyId === partyId &&
          line.debit === debit &&
          line.credit === credit,
      ),
    )
  )
    reject('Purchase journal needs reconciliation before reversal', 409);
  const stock = await tx.stock.findUnique({ where: { id: purchase.stockId } });
  const originalScope = recordedScope(original);
  if (stock && originalScope && (stock.branchId !== originalScope.branchId || stock.agencyId !== originalScope.agencyId))
    reject('Purchase organization differs from the reviewed journal; manual reconciliation required', 409);
  const review = original.cashOwnershipReview;
  let reviewedCash = null;
  if (review && purchase.paid > 0n) {
    const target = review.branchId ? { branchId: review.branchId, agencyId: review.agencyId } : null;
    const differs = (originalScope?.branchId ?? null) !== (target?.branchId ?? null) || (originalScope?.agencyId ?? null) !== (target?.agencyId ?? null);
    if (differs) {
      if (!originalScope || !approvalRequestId) reject('This reviewed company-wide purchase needs manual compensation reconciliation', 409);
      const [origin, owner, approval] = await Promise.all([
        tx.journal.findUnique({ where: { reference: `CASHOWNER:ORIGIN:${original.id}` }, include: { lines: true, scopeAssignment: true } }),
        tx.journal.findUnique({ where: { reference: `CASHOWNER:OWNER:${original.id}` }, include: { lines: true, scopeAssignment: true } }),
        tx.approvalRequest.findUnique({ where: { id: approvalRequestId } }),
      ]);
      const matches = (journal, scope, debit, credit) => journal && journal.kind === 'CASH_OWNERSHIP_CLEARING' && journal.currency === original.currency &&
        journal.branchId === (scope?.branchId ?? null) && journal.agencyId === (scope?.agencyId ?? null) &&
        (scope || journal.scopeAssignment?.classification === 'COMPANY') && journal.lines.length === 2 &&
        journal.lines.some((line) => line.account === debit && !line.partyId && line.debit === purchase.paid && line.credit === 0n) &&
        journal.lines.some((line) => line.account === credit && !line.partyId && line.credit === purchase.paid && line.debit === 0n);
      if (!approval || approval.kind !== 'REVERSAL' || approval.status !== 'PENDING' || approval.requesterId === user.id ||
        !matches(origin, originalScope, 'CASH', 'TRANSFER_CLEARING') || !matches(owner, target, 'TRANSFER_CLEARING', 'CASH'))
        reject('Cash ownership clearing needs reconciliation before reversal', 409);
      await validateReversalPeriod(tx, origin.createdAt);
      await validateReversalPeriod(tx, owner.createdAt);
      reviewedCash = { target, approval, evidenceReference: review.evidenceReference };
    }
  }
  if (
    !stock ||
    stock.available < purchase.amount ||
    stock.value < purchase.cost ||
    stock.available + stock.reserved === 0n ||
    (stock.value * purchase.amount) / (stock.available + stock.reserved) !==
      purchase.cost
  )
    reject(
      'Purchase inventory has changed; manual reconciliation required',
      409,
    );
  const unpaid = purchase.cost - purchase.paid;
  if (unpaid && -(await balance(tx, 'AP', 'AFN', purchase.supplierId)) < unpaid)
    reject('Supplier debt has changed; manual reconciliation required', 409);
  const movements = await tx.movement.findMany({
    where: {
      reference: purchase.reference,
      stockId: purchase.stockId,
      kind: 'PURCHASE',
    },
  });
  if (movements.length !== 1 || movements[0].amount !== purchase.amount)
    reject('Purchase movement needs reconciliation', 409);
  await ensureLedger(tx);
  const lines = original.lines.map(({ account, partyId, debit, credit }) => ({
    account,
    partyId,
    debit: credit,
    credit: debit,
  }));
  await post(tx, user, reference, 'PURCHASE_REVERSAL', 'AFN', lines, reason, originalScope);
  if (reviewedCash) {
    const owner = await post(tx, user, `REV:CASHOWNER:OWNER:${original.id}`, 'CASH_OWNERSHIP_CLEARING_REVERSAL', original.currency, [dr('CASH', purchase.paid), cr('TRANSFER_CLEARING', purchase.paid)], reason, reviewedCash.target);
    if (!reviewedCash.target) await tx.journalScopeAssignment.create({ data: {
      journalId: owner.id, classification: 'COMPANY', evidenceReference: reviewedCash.evidenceReference, reason,
      requesterId: reviewedCash.approval.requesterId, approverId: user.id, approvalRequestId,
    } });
    await post(tx, user, `REV:CASHOWNER:ORIGIN:${original.id}`, 'CASH_OWNERSHIP_CLEARING_REVERSAL', original.currency, [dr('TRANSFER_CLEARING', purchase.paid), cr('CASH', purchase.paid)], reason, originalScope);
  }
  await tx.stock.update({
    where: { id: stock.id },
    data: {
      available: { decrement: purchase.amount },
      value: { decrement: purchase.cost },
    },
  });
  await tx.movement.create({
    data: {
      stockId: stock.id,
      reference: purchase.reference,
      kind: 'PURCHASE_REVERSAL',
      amount: -purchase.amount,
      actorId: user.id,
    },
  });
  await writeAudit(tx, user, 'PURCHASE_REVERSAL', purchase.reference, reason);
  return { id, reference: purchase.reference, reversalReference: reference };
}

export async function reverseTransfer(tx, user, id, input) {
  const reason = requireManager(user, input);
  const transfer = await tx.transfer.findUnique({ where: { id } });
  if (!transfer) reject('Transfer not found', 404);
  await validateReversalPeriod(tx, transfer.createdAt);
  const marker = `REV:TRANSFER:${transfer.reference}`;
  if (await tx.movement.findFirst({ where: { reference: marker } }))
    reject('Transfer already reversed', 409);
  const [source, destination, movements] = await Promise.all([
    tx.stock.findUnique({ where: { id: transfer.sourceId } }),
    tx.stock.findUnique({ where: { id: transfer.destinationId } }),
    tx.movement.findMany({
      where: {
        reference: transfer.reference,
        kind: { in: ['TRANSFER_OUT', 'TRANSFER_IN'] },
      },
    }),
  ]);
  if (
    !source ||
    !destination ||
    movements.length !== 2 ||
    !movements.some(
      (m) =>
        m.stockId === source.id &&
        m.kind === 'TRANSFER_OUT' &&
        m.amount === -transfer.amount,
    ) ||
    !movements.some(
      (m) =>
        m.stockId === destination.id &&
        m.kind === 'TRANSFER_IN' &&
        m.amount === transfer.amount,
    )
  )
    reject('Transfer movements need reconciliation', 409);
  if (
    destination.available < transfer.amount ||
    destination.value < transfer.cost ||
    destination.available + destination.reserved === 0n ||
    (destination.value * transfer.amount) /
      (destination.available + destination.reserved) !==
      transfer.cost
  )
    reject(
      'Transferred inventory has changed; manual reconciliation required',
      409,
    );
  await ensureLedger(tx);
  if (source.branchId !== destination.branchId && transfer.cost > 0n) {
    const [outbound, inbound] = await Promise.all([
      tx.journal.findUnique({ where: { reference: `TRANSFER:OUT:${transfer.reference}` }, include: { lines: true } }),
      tx.journal.findUnique({ where: { reference: `TRANSFER:IN:${transfer.reference}` }, include: { lines: true } }),
    ]);
    const matches = (journal, stock, kind, debitAccount, creditAccount) => journal &&
      journal.kind === kind && journal.currency === 'AFN' && journal.branchId === stock.branchId &&
      journal.agencyId === stock.agencyId && journal.lines.length === 2 &&
      journal.lines.some((line) => line.account === debitAccount && !line.partyId && line.debit === transfer.cost && line.credit === 0n) &&
      journal.lines.some((line) => line.account === creditAccount && !line.partyId && line.debit === 0n && line.credit === transfer.cost);
    if (!matches(outbound, source, 'TRANSFER_CLEARING_OUT', 'TRANSFER_CLEARING', 'INVENTORY') || !matches(inbound, destination, 'TRANSFER_CLEARING_IN', 'INVENTORY', 'TRANSFER_CLEARING'))
      reject('Cross-branch clearing needs reconciliation before reversal', 409);
    await validateReversalPeriod(tx, outbound.createdAt);
    await validateReversalPeriod(tx, inbound.createdAt);
    await post(tx, user, `REV:TRANSFER:OUT:${transfer.reference}`, 'TRANSFER_CLEARING_OUT_REVERSAL', 'AFN', [dr('INVENTORY', transfer.cost), cr('TRANSFER_CLEARING', transfer.cost)], reason, source);
    await post(tx, user, `REV:TRANSFER:IN:${transfer.reference}`, 'TRANSFER_CLEARING_IN_REVERSAL', 'AFN', [dr('TRANSFER_CLEARING', transfer.cost), cr('INVENTORY', transfer.cost)], reason, destination);
  }
  await tx.stock.update({
    where: { id: destination.id },
    data: {
      available: { decrement: transfer.amount },
      value: { decrement: transfer.cost },
    },
  });
  await tx.stock.update({
    where: { id: source.id },
    data: {
      available: { increment: transfer.amount },
      value: { increment: transfer.cost },
    },
  });
  await tx.movement.createMany({
    data: [
      {
        stockId: destination.id,
        reference: marker,
        kind: 'TRANSFER_REV_OUT',
        amount: -transfer.amount,
        actorId: user.id,
      },
      {
        stockId: source.id,
        reference: marker,
        kind: 'TRANSFER_REV_IN',
        amount: transfer.amount,
        actorId: user.id,
      },
    ],
  });
  await writeAudit(tx, user, 'TRANSFER_REVERSAL', transfer.reference, reason);
  return { id, reference: transfer.reference, reversalReference: marker };
}

export function registerCorrectionRoutes(router, db) {
  const transactionOptions = { isolationLevel: 'Serializable' };
  router.post('/sales/:id/cancel', async (req, res) => {
    const row = await db.$transaction(
      (tx) => cancelPendingSale(tx, req.user, req.params.id, req.body?.reason),
      transactionOptions,
    );
    res.json(row);
  });
  router.post('/sales/:id/reverse', async (req, res) => {
    const reason = correctionReason(req.user, financeReversalRoles, req.body?.reason);
    const providerReference = typeof req.body?.providerReference === 'string' ? req.body.providerReference.trim() : '';
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim() : '';
    const evidenceDigest = typeof req.body?.evidenceDigest === 'string' ? req.body.evidenceDigest.trim().toLowerCase() : '';
    if (!providerReference || providerReference.length > 160 || !evidenceReference || evidenceReference.length > 200 || !/^[a-f0-9]{64}$/.test(evidenceDigest)) reject('Provider reference, evidence reference and SHA-256 evidence digest are required', 400);
    const request = await db.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id: req.params.id, ...recordScope('sales', req.user) }, include: { stock: true, reversalVerification: true } });
      if (!sale) reject('Sale not found', 404);
      if (sale.status !== 'SUCCESS' || !sale.providerReference) reject('Only a provider-confirmed successful sale can request reversal', 409);
      if (sale.reversalVerification || await tx.approvalRequest.findFirst({ where: { kind: 'REVERSAL', reference: `REV:SALE:${sale.reference}` } })) reject('Sale reversal request already exists', 409);
      if (await tx.journal.findUnique({ where: { reference: `REV:SALE:${sale.reference}` }, select: { id: true } })) reject('Sale already reversed', 409);
      await validateReversalPeriod(tx, sale.createdAt);
      const policy = await tx.approvalPolicy.findUnique({ where: { id: reversalPolicyId('SALE', 'AFN') } });
      if (policy && !policy.enabled) reject('Sale reversal approval policy is disabled', 409);
      const approverRoles = policy?.approverRoles ?? ['ADMIN', 'MANAGER'];
      const amount = sale.price;
      const result = await tx.approvalRequest.create({ data: { kind: 'REVERSAL', reference: `REV:SALE:${sale.reference}`, payload: { targetType: 'SALE', targetId: sale.id, operationType: 'SALE', reason, providerReference, evidenceReference, evidenceDigest, blockedUntilProviderVerifierConfigured: true }, amount, currency: 'AFN', approverRoles, requesterId: req.user.id } });
      await tx.approvalEvent.create({ data: { requestId: result.id, actorId: req.user.id, action: 'REQUESTED', reason } });
      await writeAudit(tx, req.user, 'SALE_REVERSAL_REQUESTED', sale.reference, reason);
      return result;
    }, transactionOptions);
    res.status(202).json(request);
  });
  router.post('/finance/:id/reverse', async (req, res) => {
    const request = await db.$transaction(async (tx) => {
      const reason = correctionReason(
        req.user,
        financeReversalRoles,
        req.body?.reason,
      );
      const operation = await tx.financeOperation.findUnique({
        where: { id: req.params.id },
      });
      if (!operation) reject('Finance operation not found', 404);
      if (!Object.hasOwn(financeAccounts, operation.kind))
        reject('This finance operation cannot be reversed', 409);
      if (
        await tx.journal.findUnique({
          where: {
            reference: financeReversalReference(operation.reference),
          },
          select: { id: true },
        })
      )
        reject('Finance operation already reversed', 409);
      return queueReversal(
        tx,
        req.user,
        {
          reference: financeReversalReference(operation.reference),
          amount: operation.amount,
          currency: operation.currency,
        },
        {
          targetType: 'FINANCE',
          targetId: operation.id,
          operationType: operation.kind,
          reason,
        },
      );
    }, transactionOptions);
    res.status(202).json(request);
  });
  router.post('/purchases/:id/reverse', async (req, res) => {
    const request = await db.$transaction(async (tx) => {
      const reason = requireManager(req.user, req.body?.reason);
      const purchase = await tx.purchase.findUnique({
        where: { id: req.params.id },
      });
      if (!purchase) reject('Purchase not found', 404);
      const reference = `REV:PURCHASE:${purchase.reference}`;
      if (
        await tx.journal.findUnique({
          where: { reference },
          select: { id: true },
        })
      )
        reject('Purchase already reversed', 409);
      return queueReversal(
        tx,
        req.user,
        {
          reference,
          amount: purchase.cost,
          currency: 'AFN',
        },
        {
          targetType: 'PURCHASE',
          targetId: purchase.id,
          operationType: 'PURCHASE',
          reason,
        },
      );
    }, transactionOptions);
    res.status(202).json(request);
  });
  router.post('/transfers/:id/reverse', async (req, res) => {
    const request = await db.$transaction(async (tx) => {
      const reason = requireManager(req.user, req.body?.reason);
      const transfer = await tx.transfer.findUnique({
        where: { id: req.params.id },
      });
      if (!transfer) reject('Transfer not found', 404);
      const reference = `REV:TRANSFER:${transfer.reference}`;
      if (
        await tx.movement.findFirst({
          where: { reference },
          select: { id: true },
        })
      )
        reject('Transfer already reversed', 409);
      return queueReversal(
        tx,
        req.user,
        {
          reference,
          amount: transfer.cost,
          currency: 'AFN',
        },
        {
          targetType: 'TRANSFER',
          targetId: transfer.id,
          operationType: 'TRANSFER',
          reason,
        },
      );
    }, transactionOptions);
    res.status(202).json(request);
  });
}
