export function stockScope(user) {
  if (user.role === 'BRANCH_MANAGER') return { branchId: user.branchId };
  if (user.role === 'AGENCY') return { agencyId: user.agencyId };
  return {};
}

export function recordScope(resource, user) {
  const stock = stockScope(user);
  if (user.role === 'BRANCH_MANAGER') {
    return (
      {
        branches: { id: user.branchId },
        agencies: stock,
        stocks: stock,
        sales: { stock },
        purchases: { stock },
        transfers: { source: stock, destination: stock },
        movements: { stock },
        customers: stock,
        suppliers: { purchases: { some: { stock } } },
        sims: { stocks: { some: stock } },
        networks: {},
        packages: {},
      }[resource] ?? null
    );
  }
  if (user.role === 'AGENCY') {
    return (
      {
        agencies: { id: user.agencyId },
        stocks: stock,
        sales: { stock },
        movements: { stock },
        customers: stock,
        sims: { stocks: { some: stock } },
        networks: {},
        packages: {},
      }[resource] ?? null
    );
  }
  return {};
}

function roleCanAccess(user, method, path) {
  if (path === '/notifications' && method === 'GET') return true;
  if (path === '/notification-preferences' && ['GET', 'PUT'].includes(method)) return true;
  if (method === 'POST' && /^\/sales\/[^/]+\/reverse$/.test(path)) return ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user.role);
  if (method === 'GET' && path === '/cash-ownership-reconciliation') return ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(user.role);
  if (method === 'POST' && /^\/cash-ownership-reconciliation\/[^/]+\/request$/.test(path)) return ['ADMIN', 'ACCOUNTANT'].includes(user.role);
  if (user.role === 'BRANCH_MANAGER' && method === 'GET' && ['/journals', '/balances', '/reports'].includes(path)) return true;
  if (method === 'POST' && /^\/legacy-ledger-reconciliation\/[^/]+\/request$/.test(path))
    return ['ADMIN', 'ACCOUNTANT'].includes(user.role);
  if (method === 'GET' && ['/legacy-ledger-reconciliation', '/legacy-ledger-reconciliation/options'].includes(path))
    return ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(user.role);
  if (method === 'POST' && (path === '/periods' || /^\/periods\/[^/]+\/request-close$/.test(path)))
    return ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user.role);
  if (method === 'POST' && /^\/stock-adjustments\/[^/]+\/reverse$/.test(path))
    return ['ADMIN', 'MANAGER'].includes(user.role);
  if (path === '/stock-adjustments' || /^\/stock-adjustments\/[^/]+$/.test(path)) {
    if (method === 'GET') return ['ADMIN', 'MANAGER', 'AUDITOR', 'ACCOUNTANT', 'BRANCH_MANAGER', 'AGENCY'].includes(user.role);
    return method === 'POST' && ['ADMIN', 'MANAGER', 'BRANCH_MANAGER', 'AGENCY'].includes(user.role) && path === '/stock-adjustments';
  }
  if (method === 'POST' && /^\/approvals\/[^/]+\/cancel$/.test(path))
    return true;
  if (
    user.role === 'ADMIN' &&
    ((method === 'GET' && path === '/admin/legacy-assignments') ||
      (method === 'POST' &&
        /^\/admin\/legacy-assignments\/(users|customers)\/[^/]+$/.test(path)))
  )
    return true;
  const [, resource, id, action, extra] = path.replace(/\/$/, '').split('/');
  if (extra !== undefined) return false;
  if (resource === 'backups') return user.role === 'ADMIN';
  const read = method === 'GET';
  const create = method === 'POST' && !id;
  const changeSaleDraft =
    resource === 'sales' &&
    id &&
    ((!action && ['PUT', 'DELETE'].includes(method)) ||
      (method === 'POST' && action === 'submit'));
  if (user.role === 'ADMIN') return true;
  if (user.role === 'MANAGER') return resource !== 'users';
  if (user.role === 'AUDITOR') return read && resource !== 'users';
  if (user.role === 'ACCOUNTANT') {
    if (read)
      return [
        'approvals',
        'approval-policy',
        'commission-policy',
        'commission-contracts',
        'commission-accruals',
        'allocations',
        'fx',
        'periods',
        'dashboard',
        'finance',
        'statements',
        'employees',
        'journals',
        'balances',
        'reports',
        'reconciliation',
        'customers',
        'suppliers',
      ].includes(resource);
    return ['finance', 'employees', 'approvals', 'allocations', 'fx'].includes(
      resource,
    );
  }
  if (user.role === 'SALES') {
    return (
      (read &&
        [
          'dashboard',
          'customers',
          'sales',
          'stocks',
          'networks',
          'sims',
          'packages',
        ].includes(resource)) ||
      (create && ['sales', 'customers'].includes(resource)) ||
      changeSaleDraft ||
      (resource === 'customers' &&
        id &&
        !action &&
        ['PUT', 'DELETE'].includes(method))
    );
  }
  if (user.role === 'PURCHASE') {
    return (
      (read &&
        [
          'dashboard',
          'suppliers',
          'purchases',
          'stocks',
          'networks',
          'sims',
        ].includes(resource)) ||
      (create && ['purchases', 'suppliers'].includes(resource)) ||
      (resource === 'suppliers' &&
        id &&
        !action &&
        ['PUT', 'DELETE'].includes(method))
    );
  }
  if (user.role === 'BRANCH_MANAGER' || user.role === 'AGENCY') {
    if (read)
      return (
        resource === 'dashboard' ||
        resource === 'statements' ||
        (user.role === 'AGENCY' && resource === 'commission-accruals') ||
        recordScope(resource, user) !== null
      );
    if (create)
      return (
        ['sales', 'customers'].includes(resource) ||
        (user.role === 'BRANCH_MANAGER' && resource === 'purchases')
      );
    return (
      changeSaleDraft ||
      (resource === 'customers' &&
        id &&
        !action &&
        ['PUT', 'DELETE'].includes(method))
    );
  }
  return false;
}

const moduleForPath = (method, path) => {
  if (path === '/approval-policy')
    return method === 'GET' ? ['approvals', 'approval-settings'] : 'approval-settings';
  if (path === '/commission-policy' || path.startsWith('/commission-'))
    return 'commissions';
  if (path === '/fx' || path.startsWith('/fx/')) return 'foreignExchange';
  if (path === '/periods' || path.startsWith('/periods/')) return 'accountingPeriods';
  if (path === '/statements' || path.startsWith('/statements/')) return 'statements';
  if (path === '/cash-ownership-reconciliation' || path.startsWith('/cash-ownership-reconciliation/')) return 'finance';
  if (path === '/admin/legacy-assignments' || path.startsWith('/admin/legacy-assignments/')) return 'users';
  const [, resource] = path.replace(/\/$/, '').split('/');
  if (resource === 'approval-policy') return method === 'GET' ? 'approvals' : 'approval-settings';
  if (resource === 'allocations') return 'finance';
  if (resource === 'legacy-ledger-reconciliation') return 'legacy-ledger-reconciliation';
  if (resource === 'services') return 'systemHealth';
  return resource;
};

export function canAccess(user, method, path) {
  // Express matches literal routes case-insensitively and accepts a trailing
  // slash. Normalize the policy input to prevent case-based access bypasses.
  path = path.toLowerCase().replace(/\/+$/, '') || '/';
  method = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  if (user.role !== 'ADMIN' && /^\/(users|backups|admin|system-settings|system-information|registration-requests)(\/|$)/.test(path))
    return false;
  if (path === '/notifications' && method === 'GET') return true;
  if (path === '/notification-preferences' && ['GET', 'PUT'].includes(method)) return true;
  if (user.role === 'ADMIN' || !user.permissionsConfigured)
    return roleCanAccess(user, method, path);
  const permission = moduleForPath(method, path);
  if (permission === 'dashboard') return true;
  const permitted = Array.isArray(permission)
    ? permission.some((item) => user.permissions?.includes(item))
    : user.permissions?.includes(permission);
  if (!permission || !permitted) return false;
  if (method === 'GET') return true;
  return roleCanAccess(user, method, path);
}

export function hasModulePermission(user, permission) {
  return user.role === 'ADMIN' ||
    (user.permissionsConfigured === true && user.permissions?.includes(permission));
}
