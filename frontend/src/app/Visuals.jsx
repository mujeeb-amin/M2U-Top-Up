const paths = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  settings: 'M12.22 2h-.44a2 2 0 0 0-2 1.72l-.06.38a2 2 0 0 1-1.2 1.57l-.37.15a2 2 0 0 1-1.82-.17l-.32-.2a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.32.2a2 2 0 0 1 .92 1.58v.39a2 2 0 0 1-.92 1.58l-.32.2a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.32-.2a2 2 0 0 1 1.82-.17l.37.15a2 2 0 0 1 1.2 1.57l.06.38a2 2 0 0 0 2 1.72h.44a2 2 0 0 0 2-1.72l.06-.38a2 2 0 0 1 1.2-1.57l.37-.15a2 2 0 0 1 1.82.17l.32.2a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.32-.2a2 2 0 0 1-.92-1.58v-.39a2 2 0 0 1 .92-1.58l.32-.2a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.32.2a2 2 0 0 1-1.82.17l-.37-.15a2 2 0 0 1-1.2-1.57l-.06-.38a2 2 0 0 0-2-1.72z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  sales: 'M3 3h2l3 12h11l3-9H6 M9 20h.01 M18 20h.01',
  purchases: 'M4 7h16l1 14H3z M8 7V5a4 4 0 0 1 8 0v2',
  networks:
    'M12 12v9 M8 21h8 M9 9a4 4 0 0 1 6 0 M5 5a10 10 0 0 1 14 0 M12 12h.01',
  sims: 'M6 2h8l4 4v16H6z M9 12h6v6H9z',
  packages: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10',
  stocks: 'M3 7l9-5 9 5-9 5z M3 12l9 5 9-5 M3 17l9 5 9-5',
  agencies:
    'M3 10l2-7h14l2 7 M4 10v11h16V10 M9 21v-7h6v7 M3 10q3 4 6 0 3 4 6 0 3 4 6 0',
  branches:
    'M3 21h18 M5 21V3h14v18 M9 7h1 M14 7h1 M9 12h1 M14 12h1 M10 21v-5h4v5',
  customers:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M22 21v-2a4 4 0 0 0-4-4',
  finance: 'M3 5h16v14H3z M19 9h3v6h-7V9z M17 12h.01',
  reports: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  users: 'M12 22s8-4 8-12V5l-8-3-8 3v5c0 8 8 12 8 12z M9 12l2 2 4-5',
  key: 'M21 2l-2 2m-7.5 7.5a5 5 0 1 1-7.07 7.07 5 5 0 0 1 7.07-7.07z M14 10l-4 4m1-5 2 2m-5 5 2 2',
  audit: 'M9 3h6 M8 3H5v18h14V3h-3 M8 12l3 3 5-6',
  approvals: 'M12 22s8-4 8-12V5l-8-3-8 3v5c0 8 8 12 8 12 M8 12l2.5 2.5L16 9',
  suppliers: 'M3 7h12v11H3z M15 11h4l3 3v4h-7 M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  employees: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 8v6 M17 11h6',
  salary: 'M12 2v20 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  expense: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6 M9 16h3',
  commissions: 'M19 5L5 19 M7 7h.01 M17 17h.01',
  exchange: 'M4 7h15l-3-3 M20 17H5l3 3 M12 4v4 M12 16v4',
  periods: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h3 M8 17h3',
  reconciliation: 'M9 6h11 M9 12h11 M9 18h11 M4 6l1 1 2-2 M4 12l1 1 2-2 M4 18l1 1 2-2',
  transfers: 'M3 7h17l-4-4 M21 17H4l4 4',
  movements: 'M3 5h18 M3 12h18 M3 19h18',
  journals: 'M5 3h14v18H5z M9 3v18 M12 8h4 M12 12h4',
  balances: 'M12 3v18 M4 6h16 M5 6l-3 8h6z M19 6l-3 8h6z M8 21h8',
  credit: 'M3 6h18v12H3z M3 10h18 M7 15h4 M17 15h.01',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  search: 'M10 17a7 7 0 1 1 0-14 7 7 0 0 1 0 14 M15 15l6 6',
  chevron: 'M9 5l7 7-7 7',
  plus: 'M12 5v14 M5 12h14',
  refresh: 'M20 7a9 9 0 1 0 1 9 M20 3v5h-5',
  infinity: 'M6.5 7.5C3.5 7.5 2 9.5 2 12s1.5 4.5 4.5 4.5c3 0 6-9 9-9 3 0 4.5 2 4.5 4.5s-1.5 4.5-4.5 4.5c-3 0-6-9-9-9z',
  sync: 'M4 11a8 8 0 0 1 13.7-5.7L20 8 M20 3v5h-5 M20 13a8 8 0 0 1-13.7 5.7L4 16 M4 21v-5h5',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z',
  logout: 'M10 3H4v18h6 M10 12h11 M17 8l4 4-4 4',
  print: 'M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  bolt: 'M13 2L4 14h7l-1 8 10-13h-7z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  eyeOff: 'M3 3l18 18 M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.2A10.8 10.8 0 0 1 12 5c6 0 10 7 10 7a16 16 0 0 1-3 3.7 M6.2 6.2C3.5 8 2 12 2 12s4 7 10 7a10 10 0 0 0 4-.8',
  edit: 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4z',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 15H6L5 6 M10 11v6 M14 11v6',
  close: 'M5 5l14 14 M19 5L5 19',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  mail: 'M3 5h18v14H3z M3 7l9 6 9-6',
  check: 'M5 12l4 4L19 6',
};
export function Icon({ name, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.customers} />
    </svg>
  );
}
