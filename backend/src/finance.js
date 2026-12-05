import { verifiedCashBalance } from './organization.js';

export const accounts = [
  'CASH',
  'CAPITAL',
  'DRAW',
  'INVENTORY',
  'INVENTORY_LOSS',
  'INVENTORY_ADJUSTMENT',
  'AR',
  'AP',
  'REVENUE',
  'COGS',
  'EXPENSE',
  'COMMISSION',
  'COMMISSION_PAYABLE',
  'SALARY',
  'SALARY_PAYABLE',
  'EMPLOYEE_ADVANCE',
  'SUPPLIER_ADVANCE',
  'CUSTOMER_ADVANCE',
  'FX_CLEARING',
  'TRANSFER_CLEARING',
];
export function checkLines(lines) {
  if (
    lines.length < 2 ||
    lines.some(
      (l) =>
        !accounts.includes(l.account) ||
        typeof l.debit !== 'bigint' ||
        typeof l.credit !== 'bigint' ||
        l.debit < 0n ||
        l.credit < 0n ||
        l.debit > 0n === l.credit > 0n,
    )
  )
    throw Error('Invalid journal lines');
  if (lines.reduce((s, l) => s + l.debit - l.credit, 0n) !== 0n)
    throw Error('Unbalanced journal');
}
export const dr = (account, n, partyId = '') => ({
  account,
  partyId,
  debit: n,
  credit: 0n,
});
export const cr = (account, n, partyId = '') => ({
  account,
  partyId,
  debit: 0n,
  credit: n,
});
export async function balance(t, account, currency = 'AFN', partyId = '') {
  const x = await t.journalLine.aggregate({
    where: { account, partyId, journal: { currency } },
    _sum: { debit: true, credit: true },
  });
  return (x._sum.debit ?? 0n) - (x._sum.credit ?? 0n);
}
export async function post(t, u, reference, kind, currency, lines, note = '', scope = null) {
  lines = lines.filter((l) => l.debit || l.credit);
  checkLines(lines);
  const cash = lines
    .filter((l) => l.account === 'CASH')
    .reduce((s, l) => s + l.debit - l.credit, 0n);
  if (cash < 0n && (await balance(t, 'CASH', currency)) + cash < 0n)
    throw Object.assign(Error('Insufficient cash; record capital first'), {
      status: 400,
    });
  if (cash < 0n && scope?.enforceCash) {
    const owner = { branchId: scope.branchId, agencyId: scope.agencyId ?? null };
    if ((await verifiedCashBalance(t, currency, owner)) + cash < 0n)
      throw Object.assign(Error('Insufficient attributed cash in the selected organization'), { status: 409 });
  }
  return t.journal.create({
    data: {
      reference,
      kind,
      currency,
      note,
      actorId: u.id,
      ...(scope ? { branchId: scope.branchId, agencyId: scope.agencyId ?? null } : {}),
      lines: { create: lines },
    },
  });
}
export async function ensureLedger(t) {
  const [check] = await t.$queryRaw`
   SELECT EXISTS (
     SELECT 1 FROM "Purchase" p WHERE NOT EXISTS (
       SELECT 1 FROM "Journal" j WHERE j.reference = 'PURCHASE:' || p.reference AND j.kind = 'PURCHASE' AND j.currency = 'AFN'
     )
     UNION ALL
     SELECT 1 FROM "Sale" s WHERE s.status = 'SUCCESS' AND NOT EXISTS (
       SELECT 1 FROM "Journal" j WHERE j.reference = 'SALE:' || s.reference AND j.kind = 'SALE' AND j.currency = 'AFN'
     )
     UNION ALL
     SELECT 1 FROM "Journal" j WHERE
       (j.kind = 'PURCHASE' AND NOT EXISTS (SELECT 1 FROM "Purchase" p WHERE j.reference = 'PURCHASE:' || p.reference))
       OR (j.kind = 'SALE' AND NOT EXISTS (SELECT 1 FROM "Sale" s WHERE j.reference = 'SALE:' || s.reference AND s.status = 'SUCCESS'))
     UNION ALL
     SELECT 1 FROM "CommissionAccrual" a JOIN "Sale" s ON s.id = a."saleId"
       WHERE a.amount > 0 AND NOT EXISTS (
         SELECT 1 FROM "Journal" j WHERE j.reference = 'COMMISSION:SALE:' || s.reference AND j.kind = 'COMMISSION_ACCRUAL'
       )
     UNION ALL
     SELECT 1 FROM "PaymentAllocation" a WHERE NOT EXISTS (
       SELECT 1 FROM "Journal" j WHERE j.reference = 'ALLOC:' || a.reference AND j.kind = 'ALLOCATION'
     )
     UNION ALL
     SELECT 1 FROM "ForeignExchange" f WHERE
       NOT EXISTS (SELECT 1 FROM "Journal" j WHERE j.reference = 'FX:OUT:' || f.reference AND j.kind = 'FX_OUT' AND j.currency = f."fromCurrency")
       OR NOT EXISTS (SELECT 1 FROM "Journal" j WHERE j.reference = 'FX:IN:' || f.reference AND j.kind = 'FX_IN' AND j.currency = f."toCurrency")
   ) AS unreconciled
 `;
  if (check.unreconciled)
    throw Object.assign(
      Error(
        'Historical transactions require accountant reconciliation before posting',
      ),
      { status: 409 },
    );
}
