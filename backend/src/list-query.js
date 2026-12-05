const catalog = {
  branches: { search: ['name', 'code', 'province', 'district'], active: true },
  networks: { search: ['name', 'code'], active: true, sort: ['lowStock'] },
  sims: { search: ['number'], active: true },
  packages: { search: ['name', 'validity', 'dataAllowance'], sort: ['price'] },
  suppliers: { search: ['name', 'phone'], active: true },
  customers: { search: ['name', 'phone'], active: true, sort: ['creditLimit'] },
  agencies: { search: ['name', 'code', 'phone'], active: true },
  stocks: { search: ['code'], active: true, sort: ['available', 'reserved', 'value'] },
  purchases: { search: ['reference'], sort: ['amount', 'cost', 'paid'] },
  sales: {
    search: ['reference', 'destination', 'kind', 'status'],
    status: true,
    sort: ['amount', 'price', 'paid'],
  },
  transfers: { search: ['reference'], sort: ['amount', 'cost'] },
  movements: {
    search: ['reference', 'kind'],
    filter: ['kind'],
    sort: ['amount'],
  },
  employees: { search: ['name', 'phone'], active: true, sort: ['salary'] },
  finance: {
    search: ['reference', 'kind', 'currency', 'note'],
    filter: ['currency', 'kind'],
    sort: ['amount'],
  },
  audit: { search: ['action', 'reference'], filter: ['action'] },
  users: { search: ['name', 'email', 'role'], active: true, filter: ['role'] },
  journals: {
    search: ['reference', 'kind', 'currency', 'note'],
    filter: ['currency', 'kind'],
  },
};

const relationFilters = {
  branchId: {
    branches: ['id'],
    agencies: ['branchId'],
    customers: ['branchId'],
    stocks: ['branchId'],
    users: ['branchId'],
    purchases: ['stock.branchId'],
    sales: ['stock.branchId'],
    movements: ['stock.branchId'],
    transfers: ['source.branchId', 'destination.branchId'],
    journals: ['branchId'],
  },
  agencyId: {
    agencies: ['id'],
    customers: ['agencyId'],
    stocks: ['agencyId'],
    users: ['agencyId'],
    purchases: ['stock.agencyId'],
    sales: ['stock.agencyId'],
    movements: ['stock.agencyId'],
    transfers: ['source.agencyId', 'destination.agencyId'],
  },
  networkId: {
    networks: ['id'],
    sims: ['networkId'],
    packages: ['networkId'],
    stocks: ['sim.networkId'],
    purchases: ['stock.sim.networkId'],
    sales: ['stock.sim.networkId'],
    movements: ['stock.sim.networkId'],
    transfers: ['source.sim.networkId', 'destination.sim.networkId'],
  },
};

function queryError(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function parameter(query, name, maximum = 128) {
  const value = query[name];
  if (value === undefined || value === '') return '';
  if (
    typeof value !== 'string' ||
    value.length > maximum ||
    value.includes('\0')
  )
    queryError(`Invalid ${name}`);
  return value.trim();
}

export function dateBoundary(value, name, dayOffset = 0) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) queryError(`Invalid ${name} date`);
  const midnight = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(midnight.valueOf()) ||
    midnight.toISOString().slice(0, 10) !== value
  )
    queryError(`Invalid ${name} date`);
  return new Date(midnight.valueOf() + dayOffset * 86400000 - 270 * 60000);
}

function matchesAny(fields, value) {
  return { OR: fields.map((field) => ({ [field]: value })) };
}

function nestedFilter(path, value) {
  return path.split('.').reduceRight((child, key) => ({ [key]: child }), value);
}

export function listPage(query, defaultPageSize = 25) {
  const pageValue = parameter(query, 'page', 12);
  const sizeValue = parameter(query, 'pageSize', 3);
  if (pageValue && !/^[1-9]\d*$/.test(pageValue)) queryError('Invalid page');
  if (sizeValue && !/^[1-9]\d*$/.test(sizeValue))
    queryError('Invalid page size');
  const page = Math.min(10000, Number(pageValue || 1));
  const pageSize = Number(sizeValue || defaultPageSize);
  if (pageSize > 100) queryError('Page size cannot exceed 100');
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function buildListQuery(resource, query, scope = {}, role) {
  if (!Object.hasOwn(catalog, resource))
    queryError('Unknown records resource', 404);
  if (scope === null) queryError('Forbidden', 403);
  const options = catalog[resource];
  const clauses = [scope];
  const search = parameter(query, 'q');
  if (search)
    clauses.push(
      matchesAny(options.search, {
        contains: search.replace(/[\\%_]/g, '\\$&'),
        mode: 'insensitive',
      }),
    );

  const filter = parameter(query, 'filter') || parameter(query, 'status');
  if (filter) {
    if (
      options.active &&
      ['active', 'inactive'].includes(filter.toLowerCase())
    ) {
      clauses.push({ active: filter.toLowerCase() === 'active' });
    } else if (options.status) {
      clauses.push({ status: filter.toUpperCase() });
    } else if (options.filter) {
      clauses.push(matchesAny(options.filter, filter.toUpperCase()));
    } else {
      queryError('Unsupported filter');
    }
  }

  const from = parameter(query, 'from');
  const to = parameter(query, 'to');
  if (from || to) {
    const createdAt = {};
    if (from) createdAt.gte = dateBoundary(from, 'start');
    if (to) createdAt.lt = dateBoundary(to, 'end', 1);
    if (createdAt.gte && createdAt.lt && createdAt.gte >= createdAt.lt)
      queryError('Start date must not follow end date');
    clauses.push({ createdAt });
  }

  for (const [field, mapping] of Object.entries(relationFilters)) {
    const value = parameter(query, field);
    if (!value) continue;
    const paths = mapping[resource];
    if (!paths) queryError(`Unsupported ${field} filter`);
    clauses.push({ OR: paths.map((path) => nestedFilter(path, value)) });
  }

  const sort = parameter(query, 'sort') || 'createdAt';
  const order = parameter(query, 'order') || 'desc';
  if (!['asc', 'desc'].includes(order)) queryError('Invalid sort order');
  if (
    ![
      ...options.search,
      ...(options.sort ?? []),
      'createdAt',
      ...(options.active ? ['active'] : []),
    ].includes(sort)
  )
    queryError('Unsupported sort field');
  if (role === 'AGENCY' && ['value', 'paid', 'cost'].includes(sort))
    queryError('Unsupported sort field');

  return {
    ...listPage(query),
    where: clauses.length === 1 ? scope : { AND: clauses },
    orderBy: [{ [sort]: order }, { id: order }],
  };
}
