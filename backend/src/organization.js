const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

// Company-wide postings intentionally remain unassigned unless the request
// explicitly identifies the business unit. Never infer scope from the actor.
export async function postingScope(tx, input, actor) {
  const branchId = input?.branchId || null;
  const agencyId = input?.agencyId || null;
  if ((branchId && typeof branchId !== 'string') || (agencyId && typeof agencyId !== 'string')) fail('Invalid organization scope');
  if (agencyId && !branchId) fail('Agency scope requires its branch');
  if (!branchId) return null;
  const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true, active: true } });
  if (!branch?.active) fail('Branch is unavailable', 409);
  if (actor.role === 'BRANCH_MANAGER' && actor.branchId !== branchId) fail('Record outside assigned scope', 403);
  if (actor.role === 'AGENCY' && actor.agencyId !== agencyId) fail('Record outside assigned scope', 403);
  if (agencyId) {
    const agency = await tx.agency.findUnique({ where: { id: agencyId }, select: { active: true, branchId: true } });
    if (!agency?.active || agency.branchId !== branchId) fail('Agency does not belong to this active branch', 409);
  }
  return { branchId, agencyId };
}

export async function verifiedCashBalance(tx, currency, scope) {
  const journal = scope
    ? { OR: [scope, { branchId: null, scopeAssignment: { is: scope } }] }
    : { branchId: null, scopeAssignment: { is: { classification: 'COMPANY' } } };
  const result = await tx.journalLine.aggregate({
    where: { account: 'CASH', partyId: '', journal: { currency, ...journal } },
    _sum: { debit: true, credit: true },
  });
  return (result._sum.debit ?? 0n) - (result._sum.credit ?? 0n);
}
