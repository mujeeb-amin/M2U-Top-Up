import { cr, dr, post } from './finance.js';

function reject(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

export function commissionAmount(base, rateBps, rounding) {
  if (
    typeof base !== 'bigint' ||
    base < 0n ||
    !Number.isInteger(rateBps) ||
    rateBps < 0 ||
    rateBps > 10000 ||
    !['FLOOR', 'HALF_UP'].includes(rounding)
  )
    reject('Invalid commission policy');
  return (
    (base * BigInt(rateBps) + (rounding === 'HALF_UP' ? 5000n : 0n)) / 10000n
  );
}

export async function accrueSaleCommission(tx, sale, stock, cost, user) {
  const policy = await tx.commissionPolicy.findUnique({
    where: { id: 'SALES' },
  });
  if (!policy?.enabled) return [];
  if (
    !['SALE_PRICE', 'GROSS_MARGIN'].includes(policy.basis) ||
    !['FLOOR', 'HALF_UP'].includes(policy.rounding)
  )
    reject('Commission policy is incomplete');
  const [sim, actor] = await Promise.all([
    tx.sim.findUnique({
      where: { id: stock.simId },
      select: { networkId: true },
    }),
    tx.user.findUnique({
      where: { id: sale.actorId },
      select: { employeeId: true },
    }),
  ]);
  if (!sim) reject('Commission network is missing');
  const targets = [
    { targetType: 'NETWORK', targetId: sim.networkId },
    ...(stock.agencyId
      ? [{ targetType: 'AGENCY', targetId: stock.agencyId }]
      : []),
    ...(actor?.employeeId
      ? [{ targetType: 'EMPLOYEE', targetId: actor.employeeId }]
      : []),
  ];
  const contracts = await tx.commissionContract.findMany({
    where: { status: 'APPROVED', OR: targets },
  });
  const base =
    policy.basis === 'SALE_PRICE'
      ? sale.price
      : sale.price > cost
        ? sale.price - cost
        : 0n;
  const snapshots = contracts.map((contract) => ({
    saleId: sale.id,
    contractId: contract.id,
    targetType: contract.targetType,
    targetId: contract.targetId,
    basis: policy.basis,
    rounding: policy.rounding,
    base,
    rateBps: contract.rateBps,
    amount: commissionAmount(base, contract.rateBps, policy.rounding),
  }));
  for (const snapshot of snapshots)
    await tx.commissionAccrual.create({ data: snapshot });
  const positive = snapshots.filter((snapshot) => snapshot.amount > 0n);
  if (positive.length) {
    const total = positive.reduce((sum, snapshot) => sum + snapshot.amount, 0n);
    await post(
      tx,
      user,
      `COMMISSION:SALE:${sale.reference}`,
      'COMMISSION_ACCRUAL',
      'AFN',
      [
        dr('COMMISSION', total),
        ...positive.map((snapshot) =>
          cr('COMMISSION_PAYABLE', snapshot.amount, snapshot.targetId),
        ),
      ],
      `Commission policy ${policy.basis}/${policy.rounding}`,
      stock,
    );
  }
  return snapshots;
}
