const forbidden = (message) => {
  throw Object.assign(new Error(message), { status: 403 });
};

// Use the immutable journal snapshot; current stock or user assignments do not
// establish where an older posting belonged when it was made.
export async function accountingScope(db, user, query = {}) {
  if (user.role === 'AGENCY') forbidden('Company accounting is unavailable to agency users; use scoped statements');
  const company = ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(user.role);
  if (!company && user.role !== 'BRANCH_MANAGER') forbidden('Forbidden');
  if (user.role === 'BRANCH_MANAGER' && !user.branchId) forbidden('Branch assignment required');
  const branchId = query.branchId || (user.role === 'BRANCH_MANAGER' ? user.branchId : null);
  if (user.role === 'BRANCH_MANAGER' && branchId !== user.branchId) forbidden('Record outside assigned scope');
  if (query.agencyId) forbidden('Use agency statements for agency accounting');
  if (!branchId) return {};
  if (typeof branchId !== 'string') forbidden('Invalid branch scope');
  if (!(await db.branch.findUnique({ where: { id: branchId }, select: { id: true } })))
    throw Object.assign(new Error('Branch not found'), { status: 404 });
  return { OR: [{ branchId }, { scopeAssignment: { is: { branchId } } }] };
}

export async function assertBranchLedgerComplete(db, branchId) {
  // An unclassified journal could belong to any branch. Until an independent
  // reviewer classifies it, no branch total can be represented as complete.
  if (await db.journal.findFirst({ where: { branchId: null, scopeAssignment: null }, select: { id: true } }))
    throw Object.assign(new Error('Unassigned journals require authorized reconciliation before branch balances are available'), { status: 409 });
  const crossBranch = await db.$queryRaw`
    SELECT t.id FROM "Transfer" t
    JOIN "Stock" a ON a.id = t."sourceId"
    JOIN "Stock" b ON b.id = t."destinationId"
    WHERE a."branchId" <> b."branchId" AND t.cost <> 0
      AND (a."branchId" = ${branchId} OR b."branchId" = ${branchId})
      AND (
        NOT EXISTS (
          SELECT 1 FROM "Journal" j WHERE j.reference = 'TRANSFER:OUT:' || t.reference
          AND j.kind = 'TRANSFER_CLEARING_OUT' AND j.currency = 'AFN' AND j."branchId" = a."branchId"
          AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId" = j.id) = 2
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'TRANSFER_CLEARING' AND l.debit = t.cost AND l.credit = 0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'INVENTORY' AND l.debit = 0 AND l.credit = t.cost)
        ) OR NOT EXISTS (
          SELECT 1 FROM "Journal" j WHERE j.reference = 'TRANSFER:IN:' || t.reference
          AND j.kind = 'TRANSFER_CLEARING_IN' AND j.currency = 'AFN' AND j."branchId" = b."branchId"
          AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId" = j.id) = 2
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'INVENTORY' AND l.debit = t.cost AND l.credit = 0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'TRANSFER_CLEARING' AND l.debit = 0 AND l.credit = t.cost)
        ) OR (
          EXISTS (SELECT 1 FROM "Movement" m WHERE m.reference = 'REV:TRANSFER:' || t.reference AND m.kind = 'TRANSFER_REV_OUT')
          AND (
            NOT EXISTS (
              SELECT 1 FROM "Journal" j WHERE j.reference = 'REV:TRANSFER:OUT:' || t.reference
              AND j.kind = 'TRANSFER_CLEARING_OUT_REVERSAL' AND j.currency = 'AFN' AND j."branchId" = a."branchId"
              AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId" = j.id) = 2
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'INVENTORY' AND l.debit = t.cost AND l.credit = 0)
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'TRANSFER_CLEARING' AND l.debit = 0 AND l.credit = t.cost)
            ) OR NOT EXISTS (
              SELECT 1 FROM "Journal" j WHERE j.reference = 'REV:TRANSFER:IN:' || t.reference
              AND j.kind = 'TRANSFER_CLEARING_IN_REVERSAL' AND j.currency = 'AFN' AND j."branchId" = b."branchId"
              AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId" = j.id) = 2
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'TRANSFER_CLEARING' AND l.debit = t.cost AND l.credit = 0)
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId" = j.id AND l.account = 'INVENTORY' AND l.debit = 0 AND l.credit = t.cost)
            )
          )
        )
      ) LIMIT 1`;
  if (crossBranch.length)
    throw Object.assign(new Error('Cross-branch inventory clearing requires reconciliation before branch balances are available'), { status: 409 });
  // Stock ownership alone does not prove which branch paid or received cash.
  // Existing sale/purchase and allocation records do not carry a separate,
  // verified cash-owner snapshot, so their branch cash cannot be inferred.
  const ambiguousCash = await db.$queryRaw`
    SELECT id FROM (
      SELECT p.id FROM "Purchase" p JOIN "Stock" s ON s.id=p."stockId"
        LEFT JOIN "Journal" j ON j.reference='PURCHASE:' || p.reference
        LEFT JOIN "JournalCashOwnershipReview" r ON r."journalId"=j.id
        WHERE s."branchId"=${branchId} AND p.paid > 0 AND r.id IS NULL
      UNION ALL
      SELECT s.id FROM "Sale" s JOIN "Stock" st ON st.id=s."stockId"
        LEFT JOIN "Journal" j ON j.reference='SALE:' || s.reference
        LEFT JOIN "JournalCashOwnershipReview" r ON r."journalId"=j.id
        WHERE st."branchId"=${branchId} AND s.status='SUCCESS' AND s.paid > 0 AND r.id IS NULL
      UNION ALL
      SELECT a.id FROM "PaymentAllocation" a JOIN "Purchase" p ON a."invoiceType"='PURCHASE' AND p.id=a."invoiceId" JOIN "Stock" st ON st.id=p."stockId"
        LEFT JOIN "Journal" j ON j.reference='ALLOC:' || a.reference
        LEFT JOIN "JournalCashOwnershipReview" r ON r."journalId"=j.id
        WHERE st."branchId"=${branchId} AND a.method='CASH' AND r.id IS NULL
      UNION ALL
      SELECT a.id FROM "PaymentAllocation" a JOIN "Sale" s ON a."invoiceType"='SALE' AND s.id=a."invoiceId" JOIN "Stock" st ON st.id=s."stockId"
        LEFT JOIN "Journal" j ON j.reference='ALLOC:' || a.reference
        LEFT JOIN "JournalCashOwnershipReview" r ON r."journalId"=j.id
        WHERE st."branchId"=${branchId} AND a.method='CASH' AND r.id IS NULL
    ) unresolved_cash LIMIT 1`;
  if (ambiguousCash.length)
    throw Object.assign(new Error('Payment ownership requires reconciliation before branch balances are available'), { status: 409 });
  const invalidAdvance = await db.$queryRaw`
    SELECT a.id FROM "PaymentAllocation" a
    LEFT JOIN "Purchase" p ON a."invoiceType"='PURCHASE' AND p.id=a."invoiceId"
    LEFT JOIN "Sale" sale ON a."invoiceType"='SALE' AND sale.id=a."invoiceId"
    JOIN "Stock" stock ON stock.id=COALESCE(p."stockId", sale."stockId")
    LEFT JOIN "FinanceOperation" f ON f.id=a."sourceAdvanceId"
    LEFT JOIN "Journal" source ON source.reference='FIN:' || f.reference
    LEFT JOIN "JournalScopeAssignment" source_scope ON source_scope."journalId"=source.id
    LEFT JOIN "Journal" allocation ON allocation.reference='ALLOC:' || a.reference
    LEFT JOIN "JournalScopeAssignment" allocation_scope ON allocation_scope."journalId"=allocation.id
    WHERE a.method='ADVANCE' AND stock."branchId"=${branchId}
    AND (
      f.id IS NOT NULL AND f."partyId"=a."partyId" AND f.currency='AFN' AND source.currency='AFN' AND allocation.currency='AFN'
      AND source.kind=f.kind AND allocation.kind='ALLOCATION'
      AND ((a."invoiceType"='SALE' AND f.kind='CUSTOMER_ADVANCE') OR (a."invoiceType"='PURCHASE' AND f.kind='SUPPLIER_ADVANCE'))
      AND COALESCE(source."branchId", source_scope."branchId")=stock."branchId"
      AND COALESCE(source."agencyId", source_scope."agencyId") IS NOT DISTINCT FROM stock."agencyId"
      AND COALESCE(allocation."branchId", allocation_scope."branchId")=stock."branchId"
      AND COALESCE(allocation."agencyId", allocation_scope."agencyId") IS NOT DISTINCT FROM stock."agencyId"
      AND NOT EXISTS (SELECT 1 FROM "Journal" reversed WHERE reversed.reference='REV:FIN:' || f.reference)
      AND (SELECT COALESCE(SUM(other.amount),0) FROM "PaymentAllocation" other WHERE other."sourceAdvanceId"=f.id) <= f.amount
      AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=source.id)=2
      AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=allocation.id)=2
      AND (
        (a."invoiceType"='SALE'
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=source.id AND l.account='CUSTOMER_ADVANCE' AND l."partyId"=a."partyId" AND l.credit=f.amount AND l.debit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=source.id AND l.account='CASH' AND l."partyId"='' AND l.debit=f.amount AND l.credit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=allocation.id AND l.account='CUSTOMER_ADVANCE' AND l."partyId"=a."partyId" AND l.debit=a.amount AND l.credit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=allocation.id AND l.account='AR' AND l."partyId"=a."partyId" AND l.credit=a.amount AND l.debit=0))
        OR
        (a."invoiceType"='PURCHASE'
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=source.id AND l.account='SUPPLIER_ADVANCE' AND l."partyId"=a."partyId" AND l.debit=f.amount AND l.credit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=source.id AND l.account='CASH' AND l."partyId"='' AND l.credit=f.amount AND l.debit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=allocation.id AND l.account='AP' AND l."partyId"=a."partyId" AND l.debit=a.amount AND l.credit=0)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=allocation.id AND l.account='SUPPLIER_ADVANCE' AND l."partyId"=a."partyId" AND l.credit=a.amount AND l.debit=0))
      )
    ) IS NOT TRUE LIMIT 1`;
  if (invalidAdvance.length)
    throw Object.assign(new Error('Advance allocation scope or accounting requires reconciliation before branch balances are available'), { status: 409 });
  const invalidCashClearing = await db.$queryRaw`
    SELECT r.id FROM "JournalCashOwnershipReview" r
    JOIN "Journal" original ON original.id=r."journalId"
    LEFT JOIN "JournalScopeAssignment" assigned ON assigned."journalId"=original.id
    JOIN "JournalLine" cash ON cash."journalId"=original.id AND cash.account='CASH'
    WHERE (COALESCE(original."branchId", assigned."branchId")=${branchId} OR r."branchId"=${branchId})
      AND ROW(COALESCE(original."branchId", assigned."branchId"), COALESCE(original."agencyId", assigned."agencyId"))
          IS DISTINCT FROM ROW(r."branchId", r."agencyId")
      AND (
        NOT EXISTS (
          SELECT 1 FROM "Journal" j LEFT JOIN "JournalScopeAssignment" s ON s."journalId"=j.id
          WHERE j.reference='CASHOWNER:ORIGIN:' || original.id AND j.kind='CASH_OWNERSHIP_CLEARING' AND j.currency=original.currency
          AND j."branchId" IS NOT DISTINCT FROM COALESCE(original."branchId", assigned."branchId")
          AND j."agencyId" IS NOT DISTINCT FROM COALESCE(original."agencyId", assigned."agencyId")
          AND (j."branchId" IS NOT NULL OR s.classification='COMPANY')
          AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=j.id)=2
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='CASH' AND l."partyId"='' AND l.debit=cash.credit AND l.credit=cash.debit)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='TRANSFER_CLEARING' AND l."partyId"='' AND l.debit=cash.debit AND l.credit=cash.credit)
        ) OR NOT EXISTS (
          SELECT 1 FROM "Journal" j LEFT JOIN "JournalScopeAssignment" s ON s."journalId"=j.id
          WHERE j.reference='CASHOWNER:OWNER:' || original.id AND j.kind='CASH_OWNERSHIP_CLEARING' AND j.currency=original.currency
          AND j."branchId" IS NOT DISTINCT FROM r."branchId" AND j."agencyId" IS NOT DISTINCT FROM r."agencyId"
          AND (j."branchId" IS NOT NULL OR s.classification='COMPANY')
          AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=j.id)=2
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='CASH' AND l."partyId"='' AND l.debit=cash.debit AND l.credit=cash.credit)
          AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='TRANSFER_CLEARING' AND l."partyId"='' AND l.debit=cash.credit AND l.credit=cash.debit)
        ) OR (
          original.kind='PURCHASE' AND EXISTS (SELECT 1 FROM "Journal" rev WHERE rev.reference='REV:' || original.reference AND rev.kind='PURCHASE_REVERSAL')
          AND (
            NOT EXISTS (
              SELECT 1 FROM "Journal" j LEFT JOIN "JournalScopeAssignment" s ON s."journalId"=j.id
              WHERE j.reference='REV:CASHOWNER:ORIGIN:' || original.id AND j.kind='CASH_OWNERSHIP_CLEARING_REVERSAL' AND j.currency=original.currency
              AND j."branchId" IS NOT DISTINCT FROM COALESCE(original."branchId", assigned."branchId")
              AND j."agencyId" IS NOT DISTINCT FROM COALESCE(original."agencyId", assigned."agencyId")
              AND (j."branchId" IS NOT NULL OR s.classification='COMPANY')
              AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=j.id)=2
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='CASH' AND l."partyId"='' AND l.debit=cash.debit AND l.credit=cash.credit)
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='TRANSFER_CLEARING' AND l."partyId"='' AND l.debit=cash.credit AND l.credit=cash.debit)
            ) OR NOT EXISTS (
              SELECT 1 FROM "Journal" j LEFT JOIN "JournalScopeAssignment" s ON s."journalId"=j.id
              WHERE j.reference='REV:CASHOWNER:OWNER:' || original.id AND j.kind='CASH_OWNERSHIP_CLEARING_REVERSAL' AND j.currency=original.currency
              AND j."branchId" IS NOT DISTINCT FROM r."branchId" AND j."agencyId" IS NOT DISTINCT FROM r."agencyId"
              AND (j."branchId" IS NOT NULL OR s.classification='COMPANY')
              AND (SELECT COUNT(*) FROM "JournalLine" l WHERE l."journalId"=j.id)=2
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='CASH' AND l."partyId"='' AND l.debit=cash.credit AND l.credit=cash.debit)
              AND EXISTS (SELECT 1 FROM "JournalLine" l WHERE l."journalId"=j.id AND l.account='TRANSFER_CLEARING' AND l."partyId"='' AND l.debit=cash.debit AND l.credit=cash.credit)
            )
          )
        )
      ) LIMIT 1`;
  if (invalidCashClearing.length)
    throw Object.assign(new Error('Cash ownership clearing requires reconciliation before branch balances are available'), { status: 409 });
}
