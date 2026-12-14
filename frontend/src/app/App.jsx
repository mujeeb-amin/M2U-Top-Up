import { useEffect, useState, useRef } from 'react';
import { Icon } from './Visuals.jsx';
import { Dashboard } from './Dashboard.jsx';
import { SidebarBrand } from './SidebarBrand.jsx';
import {
  workspaceCopy,
  workspaceLabels,
  PageStats,
  NetworkWorkspace,
  AgencyWorkspace,
  TransactionSummary,
  transactionPages,
} from './Workspaces.jsx';
import { LanguageMenu } from './LanguageMenu.jsx';
import StockAdjustments from './StockAdjustments.jsx';
import LegacyLedgerReconciliation from './LegacyLedgerReconciliation.jsx';
import SystemSettings, { ReauthenticationFields } from './SystemSettings.jsx';
import NotificationCenter from './NotificationCenter.jsx';
import { PasswordInput } from './PasswordInput.jsx';
import { errorText, errorKey } from './error-messages.js';
import { useLanguage } from '../i18n/LanguageProvider.jsx';
import { decimalFromMinorUnits } from '../i18n/display-format.js';
import { repairMojibake } from '../i18n/messages.js';
import { downloadXlsx } from '../services/xlsx-export.js';
const base =
  import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const registrationAllowedByBuild =
  import.meta.env.VITE_DEMO_MODE !== 'true' && import.meta.env.VITE_PUBLIC_REGISTRATION_ENABLED !== 'false';
const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
const pages = {
  branches: ['name', 'code', 'province', 'district', 'active'],
  networks: ['name', 'code', 'lowStock', 'active'],
  sims: ['number', 'networkId', 'active'],
  packages: ['name', 'networkId', 'price', 'validity', 'dataAllowance'],
  suppliers: ['name', 'phone', 'active'],
  customers: ['name', 'phone', 'creditLimit', 'branchId', 'agencyId', 'active'],
  agencies: ['name', 'code', 'phone', 'branchId', 'parentId', 'active'],
  stocks: ['code', 'simId', 'branchId', 'agencyId', 'active'],
  purchases: ['reference', 'supplierId', 'stockId', 'amount', 'cost', 'paid'],
  sales: [
    'reference',
    'customerId',
    'stockId',
    'destination',
    'kind',
    'amount',
    'price',
    'paid',
  ],
  transfers: ['reference', 'sourceId', 'destinationId', 'amount'],
  movements: [],
  finance: ['reference', 'kind', 'currency', 'amount', 'partyId', 'branchId', 'agencyId', 'note'],
  employees: ['name', 'phone', 'salary', 'active'],
  journals: [],
  balances: [],
  reports: [],
  reconciliation: [],
  users: [
    'name',
    'email',
    'phone',
    'password',
    'role',
    'permissions',
    'branchId',
    'agencyId',
    'employeeId',
    'active',
  ],
  audit: [],
  statements: [],
};
const translations = {
  tableSearch: ['Search records', 'Ø«Ø¨ØªÙˆÙ†Ù‡ ÙˆÙ„Ù¼ÙˆØ¦', 'Ø¬Ø³ØªØ¬ÙˆÛŒ Ø±Ú©ÙˆØ±Ø¯Ù‡Ø§'],
  pageSize: ['Rows per page', 'Ù¾Ù‡ Ù‡Ø±Ù‡ Ù¾Ø§Ú¼Ù‡ Ú©Û Ú©ØªØ§Ø±ÙˆÙ†Ù‡', 'Ø±Ø¯ÛŒÙâ€ŒÙ‡Ø§ Ø¯Ø± Ù‡Ø± ØµÙØ­Ù‡'],
  throughDate: ['Through date', 'ØªØ± Ù†ÛÙ¼Û Ù¾ÙˆØ±Û', 'ØªØ§ ØªØ§Ø±ÛŒØ®'],
  dashboardDate: ['Business date', 'Ú©Ø§Ø±ÙŠ Ù†ÛÙ¼Ù‡', 'ØªØ§Ø±ÛŒØ® Ú©Ø§Ø±ÛŒ'],
  dashboardAllTime: ['All Time', 'ټوله موده', 'تمام مدت'],
  dashboardLastMonth: ['Last Month', 'تېره میاشت', 'ماه گذشته'],
  dashboardCustom: ['Custom', 'ځانګړې موده', 'بازه دلخواه'],
  dashboardEndDate: ['To', 'تر', 'تا'],
  dateRangeInvalid: ['The end date must be on or after the start date.', 'د پای نېټه باید د پیل له نېټې وروسته یا له هغې سره برابره وي.', 'تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.'],
  archive: ['Archive', 'Ø¢Ø±Ø´ÛŒÙ', 'Ø¨Ø§ÛŒÚ¯Ø§Ù†ÛŒ'],
  restore: ['Restore', 'Ø¨ÛØ±ØªÙ‡ ÙØ¹Ø§Ù„ÙˆÙ„', 'ÙØ¹Ø§Ù„â€ŒØ³Ø§Ø²ÛŒ Ù…Ø¬Ø¯Ø¯'],
  saved: ['Changes saved', 'Ø¨Ø¯Ù„ÙˆÙ†ÙˆÙ†Ù‡ Ø«Ø¨Øª Ø´ÙˆÙ„', 'ØªØºÛŒÛŒØ±Ø§Øª Ø°Ø®ÛŒØ±Ù‡ Ø´Ø¯'],
  removed: ['Record deleted', 'Ø«Ø¨Øª Ú“Ù†Ú« Ø´Ùˆ', 'Ø±Ú©ÙˆØ±Ø¯ Ø­Ø°Ù Ø´Ø¯'],
  reason: ['Reason', 'Ø¯Ù„ÛŒÙ„', 'Ø¯Ù„ÛŒÙ„'],
  providerVerification: ['Provider verification', 'Ø¯ Ø¨Ø±Ø§Ø¨Ø±ÙˆÙ†Ú©ÙŠ ØªØ§ÛŒÛŒØ¯', 'ØªØ£ÛŒÛŒØ¯ Ø§Ø±Ø§Ø¦Ù‡â€ŒØ¯Ù‡Ù†Ø¯Ù‡'],
  independentVerificationRequired: ['Independent provider verification required; execution is disabled.', 'Ø®Ù¾Ù„ÙˆØ§Ú© Ø¯ Ø¨Ø±Ø§Ø¨Ø±ÙˆÙ†Ú©ÙŠ ØªØ§ÛŒÛŒØ¯ Ø§Ú“ÛŒÙ† Ø¯ÛŒØ› Ø§Ø¬Ø±Ø§ Ø¨Ù†Ø¯ Ø¯ÛŒ.', 'ØªØ£ÛŒÛŒØ¯ Ù…Ø³ØªÙ‚Ù„ Ø§Ø±Ø§Ø¦Ù‡â€ŒØ¯Ù‡Ù†Ø¯Ù‡ Ù„Ø§Ø²Ù… Ø§Ø³ØªØ› Ø§Ø¬Ø±Ø§ Ù…Ø³Ø¯ÙˆØ¯ Ø§Ø³Øª.'],
  cancelSale: [
    'Cancel pending sale',
    'ÚÙ†Ú‰ÛØ¯Ù„ÛŒ Ù¾Ù„ÙˆØ± Ù„ØºÙˆÙ‡ Ú©Ú“Ø¦',
    'Ù„ØºÙˆ ÙØ±ÙˆØ´ Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø±',
  ],
  reverseFinance: ['Reverse transaction', 'Ù…Ø¹Ø§Ù…Ù„Ù‡ Ù…Ø¹Ú©ÙˆØ³ Ú©Ú“Ø¦', 'Ø¨Ø±Ú¯Ø´Øª Ù…Ø¹Ø§Ù…Ù„Ù‡'],
  reverseSuccessfulSale: ['Request successful sale reversal', 'Ø¯ Ø¨Ø±ÛŒØ§Ù„ÙŠ Ù¾Ù„ÙˆØ± Ø¯ Ø¨ÛØ±ØªÙ‡ Ú«Ø±ÚÙˆÙ„Ùˆ ØºÙˆÚšØªÙ†Ù‡', 'Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø¨Ø±Ú¯Ø´Øª ÙØ±ÙˆØ´ Ù…ÙˆÙÙ‚'],
  providerReference: ['Provider reference', 'Ø¯ Ø¨Ø±Ø§Ø¨Ø±ÙˆÙ†Ú©ÙŠ Ø­ÙˆØ§Ù„Ù‡', 'Ø´Ù†Ø§Ø³Ù‡ Ø§Ø±Ø§Ø¦Ù‡â€ŒØ¯Ù‡Ù†Ø¯Ù‡'],
  providerEvidence: ['Provider evidence reference', 'Ø¯ ØªØ§ÛŒÛŒØ¯ Ø³Ù†Ø¯ Ø­ÙˆØ§Ù„Ù‡', 'Ù…Ø±Ø¬Ø¹ Ù…Ø¯Ø±Ú© Ø§Ø±Ø§Ø¦Ù‡â€ŒØ¯Ù‡Ù†Ø¯Ù‡'],
  evidenceDigest: ['Evidence SHA-256 digest', 'Ø¯ Ø³Ù†Ø¯ SHA-256 Ù„Ù†Ú‰ÛŒØ²', 'Ú†Ú©ÛŒØ¯Ù‡ SHA-256 Ù…Ø¯Ø±Ú©'],
  transactions: ['Transactions', 'معاملې', 'تراکنش‌ها'],
  commissionContracts: ['Contracts', 'تړونونه', 'قراردادها'],
  commissionPolicySettings: ['Settings', 'تنظیمات', 'تنظیمات'],
  CANCELLED: ['Cancelled', 'Ù„ØºÙˆÙ‡ Ø´ÙˆÛŒ', 'Ù„ØºÙˆØ´Ø¯Ù‡'],
  FINANCE_REVERSAL: ['Finance reversal', 'Ù…Ø§Ù„ÙŠ Ù…Ø¹Ú©ÙˆØ³ Ø«Ø¨Øª', 'Ø³Ù†Ø¯ Ø¨Ø±Ú¯Ø´Øª Ù…Ø§Ù„ÛŒ'],
  reversed: ['Reversed', 'Ù…Ø¹Ú©ÙˆØ³ Ø´ÙˆÛŒ', 'Ø¨Ø±Ú¯Ø´Øªâ€ŒØ®ÙˆØ±Ø¯Ù‡'],
  offlineWrite: [
    'Connect to the internet before submitting.',
    'Ù„Ù‡ Ø«Ø¨Øª Ù…Ø®Ú©Û Ø§Ù†Ù¼Ø±Ù†ÛÙ¼ Ø³Ø±Ù‡ ÙˆØµÙ„ Ø´Ø¦.',
    'Ù‚Ø¨Ù„ Ø§Ø² Ø«Ø¨Øª Ø¨Ù‡ Ø§ÛŒÙ†ØªØ±Ù†Øª Ù…ØªØµÙ„ Ø´ÙˆÛŒØ¯.',
  ],
  changePassword: ['Change password', 'Ù¾Ù¼Ù†ÙˆÙ… Ø¨Ø¯Ù„ÙˆÙ„', 'ØªØºÛŒÛŒØ± Ø±Ù…Ø² Ø¹Ø¨ÙˆØ±'],
  profile: ['My profile', 'زما پېژندپاڼه', 'پروفایل شخصی'],
  profileDetails: ['Personal information', 'شخصي معلومات', 'اطلاعات شخصی'],
  currentPassword: ['Current password', 'Ø§ÙˆØ³Ù†ÛŒ Ù¾Ù¼Ù†ÙˆÙ…', 'Ø±Ù…Ø² Ø¹Ø¨ÙˆØ± ÙØ¹Ù„ÛŒ'],
  reconciliation: [
    'Inventory reconciliation',
    'Ø¯ Ø²ÛØ±Ù…Û Ù¾Ø®Ù„Ø§ÛŒÙ†Ù‡',
    'ØªØ·Ø¨ÛŒÙ‚ Ù…ÙˆØ¬ÙˆØ¯ÛŒ',
  ],
  expectedAvailable: [
    'Expected available',
    'ØªÙ…Ù‡ Ø´ÙˆÛ Ù…ÙˆØ¬ÙˆØ¯ÙŠ',
    'Ù…ÙˆØ¬ÙˆØ¯ÛŒ Ù…ÙˆØ±Ø¯ Ø§Ù†ØªØ¸Ø§Ø±',
  ],
  expectedReserved: [
    'Expected reserved',
    'ØªÙ…Ù‡ Ø´ÙˆÛ Ø³Ø§ØªÙ„ Ø´ÙˆÛ Ø§Ù†Ø¯Ø§Ø²Ù‡',
    'Ø°Ø®ÛŒØ±Ù‡ Ù…ÙˆØ±Ø¯ Ø§Ù†ØªØ¸Ø§Ø±',
  ],
  ledgerValue: [
    'Ledger inventory value',
    'Ù¾Ù‡ Ø¯ÙØªØ± Ú©Û Ø¯ Ø²ÛØ±Ù…Û Ø§Ø±Ø²ÚšØª',
    'Ø§Ø±Ø²Ø´ Ù…ÙˆØ¬ÙˆØ¯ÛŒ Ø¯Ø± Ø¯ÙØªØ±',
  ],
  agencyReceivables: [
    'Receivables from agency customers',
    'Ø¯ Ø§Ø³ØªØ§Ø²ÙˆÙ„ÛŒÙˆ Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©Ùˆ Ù¾ÙˆØ±ÙˆÙ†Ù‡',
    'Ù…Ø·Ø§Ù„Ø¨Ø§Øª Ø§Ø² Ù…Ø´ØªØ±ÛŒØ§Ù† Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒâ€ŒÙ‡Ø§',
  ],
  simBalances: ['SIM balances', 'Ø¯ Ø³ÛŒÙ… Ú©Ø§Ø±ØªÙˆÙ†Ùˆ Ø¨ÛŒÙ„Ø§Ù†Ø³', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ Ø³ÛŒÙ…â€ŒÚ©Ø§Ø±Øªâ€ŒÙ‡Ø§'],
  pdf: ['Save PDF', 'PDF Ø®ÙˆÙ†Ø¯ÙŠ Ú©Ú“Ø¦', 'Ø°Ø®ÛŒØ±Ù‡ PDF'],
  narrowExport: [
    'Filter to 10,000 records or fewer before exporting.',
    'Ù„Ù‡ ØµØ§Ø¯Ø±ÙˆÙ„Ùˆ Ù…Ø®Ú©Û ØªØ± Û±Û°Ù¬Û°Û°Û° Ù¾ÙˆØ±Û Ø«Ø¨ØªÙˆÙ†Ù‡ ÙˆÙ¼Ø§Ú©Ø¦.',
    'Ù¾ÛŒØ´ Ø§Ø² ØµØ¯ÙˆØ± ØªØ¹Ø¯Ø§Ø¯ Ø±Ú©ÙˆØ±Ø¯Ù‡Ø§ Ø±Ø§ Ø¨Ù‡ Û±Û°Ù¬Û°Û°Û° ÛŒØ§ Ú©Ù…ØªØ± Ù…Ø­Ø¯ÙˆØ¯ Ú©Ù†ÛŒØ¯.',
  ],
  dashboard: ['Dashboard', 'Ú‰Ø´Ø¨ÙˆØ±Ú‰', 'Ø¯Ø§Ø´Ø¨ÙˆØ±Ø¯'],
  branches: ['Branches', 'Ú…Ø§Ù†Ú«Û', 'Ø´Ø¹Ø¨Ø§Øª'],
  networks: ['Networks', 'Ø´Ø¨Ú©Û', 'Ø´Ø¨Ú©Ù‡â€ŒÙ‡Ø§'],
  sims: ['SIM cards', 'Ø³ÛŒÙ… Ú©Ø§Ø±ØªÙˆÙ†Ù‡', 'Ø³ÛŒÙ…â€ŒÚ©Ø§Ø±Øªâ€ŒÙ‡Ø§'],
  packages: ['Packages', 'Ø¨Ø³ØªÛ', 'Ø¨Ø³ØªÙ‡â€ŒÙ‡Ø§'],
  suppliers: ['Suppliers', 'Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©ÙŠ', 'ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ú¯Ø§Ù†'],
  customers: ['Customers', 'Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©ÙŠ', 'Ù…Ø´ØªØ±ÛŒØ§Ù†'],
  agencies: ['Agencies', 'Ø§Ø³ØªØ§Ø²ÙˆÙ„Û', 'Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒâ€ŒÙ‡Ø§'],
  stocks: ['Inventory', 'Ø²ÛØ±Ù…Ù‡', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  purchases: ['Purchases', 'Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ù‡', 'Ø®Ø±ÛŒØ¯Ù‡Ø§'],
  sales: ['Sales', 'Ù¾Ù„ÙˆØ±', 'ÙØ±ÙˆØ´â€ŒÙ‡Ø§'],
  transfers: ['Transfers', 'Ù„ÛÚ–Ø¯ÙˆÙ†Ù‡', 'Ø§Ù†ØªÙ‚Ø§Ù„Ø§Øª'],
  movements: ['Movements', 'Ø®ÙˆÚÚšØªÙˆÙ†Ù‡', 'Ú¯Ø±Ø¯Ø´ Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  'stock-adjustments': ['Stock Adjustments', 'Ø¯ Ø²ÛØ±Ù…Û Ø³Ù…ÙˆÙ†ÙˆÙ†Ù‡', 'ØªØ¹Ø¯ÛŒÙ„Ø§Øª Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  name: ['Name', 'Ù†ÙˆÙ…', 'Ù†Ø§Ù…'],
  code: ['Code', 'Ú©ÙˆÚ‰', 'Ú©Ø¯'],
  province: ['Province', 'ÙˆÙ„Ø§ÛŒØª', 'ÙˆÙ„Ø§ÛŒØª'],
  district: ['District', 'ÙˆÙ„Ø³ÙˆØ§Ù„ÙŠ', 'ÙˆÙ„Ø³ÙˆØ§Ù„ÛŒ'],
  lowStock: ['Low stock threshold', 'Ø¯ Ø²ÛØ±Ù…Û Ø­Ø¯', 'Ø­Ø¯Ø§Ù‚Ù„ Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  number: ['Number', 'Ø´Ù…ÛØ±Ù‡', 'Ø´Ù…Ø§Ø±Ù‡'],
  networkId: ['Network', 'Ø´Ø¨Ú©Ù‡', 'Ø´Ø¨Ú©Ù‡'],
  price: ['Price', 'Ø¨ÛŒÙ‡', 'Ù‚ÛŒÙ…Øª'],
  validity: ['Validity', 'Ø§Ø¹ØªØ¨Ø§Ø±', 'Ù…Ø¯Øª Ø§Ø¹ØªØ¨Ø§Ø±'],
  dataAllowance: ['Data allowance', 'Ø¯ Ø§Ù†Ù¼Ø±Ù†ÛÙ¼ Ø§Ù†Ø¯Ø§Ø²Ù‡', 'Ø­Ø¬Ù… Ø§ÛŒÙ†ØªØ±Ù†Øª'],
  phone: ['Phone', 'Ù¼ÛŒÙ„ÛŒÙÙˆÙ†', 'ØªÙ„ÙÙ†'],
  creditLimit: ['Credit limit', 'Ø¯ Ù¾ÙˆØ± Ø­Ø¯', 'Ø³Ù‚Ù Ø§Ø¹ØªØ¨Ø§Ø±'],
  branchId: ['Branch', 'Ú…Ø§Ù†Ú«Ù‡', 'Ø´Ø¹Ø¨Ù‡'],
  parentId: ['Parent agency', 'Ø§ØµÙ„ÙŠ Ø§Ø³ØªØ§Ø²ÙˆÙ„ÙŠ', 'Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒ Ø§ØµÙ„ÛŒ'],
  agencyId: ['Agency', 'Ø§Ø³ØªØ§Ø²ÙˆÙ„ÙŠ', 'Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒ'],
  simId: ['SIM', 'Ø³ÛŒÙ…', 'Ø³ÛŒÙ…'],
  reference: ['Reference', 'Ù…Ø±Ø¬Ø¹', 'Ù…Ø±Ø¬Ø¹'],
  supplierId: ['Supplier', 'Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©ÛŒ', 'ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ù‡'],
  stockId: ['Inventory account', 'Ø¯ Ø²ÛØ±Ù…Û Ø­Ø³Ø§Ø¨', 'Ø­Ø³Ø§Ø¨ Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  amount: ['Credit amount', 'Ø¯ Ø§Ø¹ØªØ¨Ø§Ø± Ø§Ù†Ø¯Ø§Ø²Ù‡', 'Ù…Ø¨Ù„Øº Ø§Ø¹ØªØ¨Ø§Ø±'],
  cost: ['Cost', 'Ù„Ú«ÚšØª', 'Ù‚ÛŒÙ…Øª ØªÙ…Ø§Ù…â€ŒØ´Ø¯Ù‡'],
  paid: ['Paid', 'ÙˆØ±Ú©Ú“Ù„ Ø´ÙˆÙŠ', 'Ù¾Ø±Ø¯Ø§Ø®Øªâ€ŒØ´Ø¯Ù‡'],
  customerId: ['Customer', 'Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©ÛŒ', 'Ù…Ø´ØªØ±ÛŒ'],
  destination: ['Destination phone', 'Ø¯ ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÙˆÙˆÙ†Ú©ÙŠ Ø´Ù…ÛØ±Ù‡', 'Ø´Ù…Ø§Ø±Ù‡ Ù…Ù‚ØµØ¯'],
  kind: ['Type', 'Ú‰ÙˆÙ„', 'Ù†ÙˆØ¹'],
  sourceId: ['Source', 'Ø³Ø±Ú†ÛŒÙ†Ù‡', 'Ù…Ø¨Ø¯Ø£'],
  destinationId: ['Destination', 'Ù…ÙˆØ®Ù‡', 'Ù…Ù‚ØµØ¯'],
  available: ['Available', 'Ø´ØªÙ‡', 'Ù…ÙˆØ¬ÙˆØ¯'],
  reserved: ['Reserved', 'Ø³Ø§ØªÙ„ Ø´ÙˆÙŠ', 'Ø±Ø²Ø±ÙˆØ´Ø¯Ù‡'],
  value: ['Inventory cost', 'Ø¯ Ø²ÛØ±Ù…Û Ø§Ø±Ø²ÚšØª', 'Ø§Ø±Ø²Ø´ Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  pending: ['Pending', 'Ù¾Ù‡ ØªÙ…Ù‡', 'Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø±'],
  failed: ['Failed', 'Ù†Ø§Ú©Ø§Ù…', 'Ù†Ø§Ù…ÙˆÙÙ‚'],
  status: ['Status', 'Ø­Ø§Ù„Øª', 'ÙˆØ¶Ø¹ÛŒØª'],
  createdAt: ['Created', 'Ù†ÛÙ¼Ù‡', 'ØªØ§Ø±ÛŒØ®'],
  login: ['Sign in', 'Ù†Ù†ÙˆØªÙ„', 'ÙˆØ±ÙˆØ¯'],
  createAccount: ['Create Account', 'حساب جوړ کړئ', 'ایجاد حساب'],
  fullName: ['Full Name', 'بشپړ نوم', 'نام کامل'],
  phoneNumber: ['Phone Number', 'د تلیفون شمېره', 'شماره تلفن'],
  confirmPassword: ['Confirm Password', 'پاسورډ تایید کړئ', 'تأیید رمز عبور'],
  showPassword: ['Show password', 'پاسورډ ښکاره کړئ', 'نمایش رمز عبور'],
  hidePassword: ['Hide password', 'پاسورډ پټ کړئ', 'پنهان کردن رمز عبور'],
  alreadyAccount: ['Already have an account? Sign in', 'مخکې حساب لرئ؟ ننوتل', 'از قبل حساب دارید؟ ورود'],
  passwordStrength: ['Password strength', 'د پاسورډ پیاوړتیا', 'قدرت رمز عبور'],
  weak: ['Weak', 'کمزوری', 'ضعیف'],
  fair: ['Fair', 'منځنی', 'متوسط'],
  strong: ['Strong', 'پیاوړی', 'قوی'],
  passwordsMismatch: ['Passwords do not match.', 'پاسورډونه سره سمون نه لري.', 'رمزها مطابقت ندارند.'],
  passwordPolicy: ['Use a password between 12 and 256 characters.', 'پاسورډ باید د ۱۲ او ۲۵۶ تورو ترمنځ وي.', 'رمز باید بین ۱۲ تا ۲۵۶ نویسه باشد.'],
  registrationPending: ['Registration successful. Your account is awaiting administrator approval.', 'ثبت‌نام بریالی شو. ستاسو حساب د مدیر تایید ته په تمه دی.', 'ثبت‌نام موفق بود. حساب شما در انتظار تأیید مدیر است.'],
  registrationApproved: ['Registration successful. You can now sign in to your account.', 'ثبت‌نام بریالی شو. اوس کولی شئ خپل حساب ته ننوځئ.', 'ثبت‌نام موفق بود. اکنون می‌توانید به حساب خود وارد شوید.'],
  logout: ['Sign out', 'ÙˆØªÙ„', 'Ø®Ø±ÙˆØ¬'],
  email: ['Email', 'Ø¨Ø±ÛÚšÙ†Ø§Ù„ÛŒÚ©', 'Ø§ÛŒÙ…ÛŒÙ„'],
  password: ['Password', 'Ù¾Ù¼Ù†ÙˆÙ…', 'Ø±Ù…Ø² Ø¹Ø¨ÙˆØ±'],
  save: ['Save', 'Ø®ÙˆÙ†Ø¯ÙŠ Ú©ÙˆÙ„', 'Ø°Ø®ÛŒØ±Ù‡'],
  add: ['New record', 'Ù†ÙˆÛŒ Ø«Ø¨Øª', 'Ø«Ø¨Øª Ø¬Ø¯ÛŒØ¯'],
  refresh: ['Refresh', 'ØªØ§Ø²Ù‡ Ú©ÙˆÙ„', 'ØªØ§Ø²Ù‡â€ŒØ³Ø§Ø²ÛŒ'],
  empty: ['No records', 'Ø«Ø¨Øª Ù†Ø´ØªÙ‡', 'Ø§Ø·Ù„Ø§Ø¹Ø§Øª Ù…ÙˆØ¬ÙˆØ¯ Ù†ÛŒØ³Øª'],
  prev: ['Previous', 'Ù…Ø®Ú©ÛŒÙ†ÛŒ', 'Ù‚Ø¨Ù„ÛŒ'],
  next: ['Next', 'Ø±Ø§ØªÙ„ÙˆÙ†Ú©ÛŒ', 'Ø¨Ø¹Ø¯ÛŒ'],
  search: ['Search this page', 'Ù¾Ù‡ Ø¯Û Ù¾Ø§Ú¼Ù‡ Ú©Û Ù„Ù¼ÙˆÙ†', 'Ø¬Ø³ØªØ¬ÙˆÛŒ Ø§ÛŒÙ† ØµÙØ­Ù‡'],
  resolve: ['Resolve sale', 'Ø¯ Ù¾Ù„ÙˆØ± Ù¾Ø§ÛŒÙ„Ù‡', 'Ø«Ø¨Øª Ù†ØªÛŒØ¬Ù‡ ÙØ±ÙˆØ´'],
  SUCCESS: ['Successful', 'Ø¨Ø±ÛŒØ§Ù„ÛŒ', 'Ù…ÙˆÙÙ‚'],
  FAILED: ['Failed', 'Ù†Ø§Ú©Ø§Ù…', 'Ù†Ø§Ù…ÙˆÙÙ‚'],
  PENDING: ['Pending', 'Ù¾Ù‡ ØªÙ…Ù‡', 'Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø±'],
  AWAITING_APPROVAL: [
    'Awaiting approval',
    'ØªØ§ÛŒÛŒØ¯ ØªÙ‡ Ù¾Ù‡ ØªÙ…Ù‡',
    'Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø± ØªØ£ÛŒÛŒØ¯',
  ],
  loading: ['Loading…', 'Ø¨Ø§Ø±ÛÚ–ÙŠ…', 'Ø¯Ø± Ø­Ø§Ù„ Ø¨Ø§Ø±Ú¯Ø°Ø§Ø±ÛŒ…'],
  cancel: ['Cancel', 'Ù„ØºÙˆÙ‡', 'Ø§Ù†ØµØ±Ø§Ù'],
  print: ['Print', 'Ú†Ø§Ù¾', 'Ú†Ø§Ù¾'],
};
Object.assign(translations, {
  finance: ['Cash & payments', 'Ù†ØºØ¯Û Ø§Ùˆ ØªØ§Ø¯ÛŒØ§Øª', 'ØµÙ†Ø¯ÙˆÙ‚ Ùˆ Ù¾Ø±Ø¯Ø§Ø®Øªâ€ŒÙ‡Ø§'],
  employees: ['Employees', 'Ú©Ø§Ø±Ú©ÙˆÙˆÙ†Ú©ÙŠ', 'Ú©Ø§Ø±Ù…Ù†Ø¯Ø§Ù†'],
  journals: ['Journal', 'Ù…Ø§Ù„ÙŠ Ø¯ÙØªØ±', 'Ø±ÙˆØ²Ù†Ø§Ù…Ú†Ù‡'],
  balances: ['Trial balance', 'Ø¨ÛŒÙ„Ø§Ù†Ø³', 'Ø¨ÛŒÙ„Ø§Ù†Ø³ Ø¢Ø²Ù…Ø§ÛŒØ´ÛŒ'],
  reports: ['Profit & loss', 'Ú«Ù¼Ù‡ Ø§Ùˆ ØªØ§ÙˆØ§Ù†', 'Ù…ÙØ§Ø¯ Ùˆ Ø²ÛŒØ§Ù†'],
  users: ['Users', 'Ú©Ø§Ø±Ù†Ø§Ù†', 'Ú©Ø§Ø±Ø¨Ø±Ø§Ù†'],
  audit: ['Audit log', 'Ø¯ ÙØ¹Ø§Ù„ÛŒØªÙˆÙ†Ùˆ Ø«Ø¨Øª', 'ØªØ§Ø±ÛŒØ®Ú†Ù‡ ÙØ¹Ø§Ù„ÛŒØªâ€ŒÙ‡Ø§'],
  currency: ['Currency', 'Ø§Ø³Ø¹Ø§Ø±', 'Ø§Ø±Ø²'],
  note: ['Note', 'ÛŒØ§Ø¯ÚšØª', 'Ù…Ù„Ø§Ø­Ø¸Ø§Øª'],
  partyId: ['Party', 'Ø§Ú“Ø®', 'Ø·Ø±Ù Ø­Ø³Ø§Ø¨'],
  salary: ['Salary', 'Ù…Ø¹Ø§Ø´', 'Ù…Ø¹Ø§Ø´'],
  account: ['Account', 'Ø­Ø³Ø§Ø¨', 'Ø­Ø³Ø§Ø¨'],
  debit: ['Debit', 'Ú‰ÛŒØ¨ÛŒÙ¼', 'Ø¨Ø¯Ù‡Ú©Ø§Ø±'],
  credit: ['Credit', 'Ú©Ø±ÛŒÚ‰ÛŒÙ¼', 'Ø¨Ø³ØªØ§Ù†Ú©Ø§Ø±'],
  balance: ['Balance', 'Ø¨ÛŒÙ„Ø§Ù†Ø³', 'Ø¨ÛŒÙ„Ø§Ù†Ø³'],
  entries: ['Entries (minor units)', 'Ø«Ø¨ØªÙˆÙ†Ù‡', 'Ø§Ø³Ù†Ø§Ø¯ (Ù¾ÙˆÙ„ Ø®Ø±Ø¯)'],
  revenue: ['Revenue', 'Ø¹Ø§ÛŒØ¯', 'Ø¹Ø§ÛŒØ¯'],
  expenses: ['Expenses', 'Ù„Ú«ÚšØªÙˆÙ†Ù‡', 'Ù…ØµØ§Ø±Ù'],
  commission: ['Commission', 'Ú©Ù…ÛØ´Ù†', 'Ú©Ù…ÛŒØ´Ù†'],
  profit: ['Net profit', 'Ø®Ø§Ù„ØµÙ‡ Ú«Ù¼Ù‡', 'Ù…ÙØ§Ø¯ Ø®Ø§Ù„Øµ'],
  role: ['Role', 'Ø±ÙˆÙ„', 'Ù†Ù‚Ø´'],
  action: ['Action', 'Ø¹Ù…Ù„', 'Ø¹Ù…Ù„ÛŒØ§Øª'],
  actorId: ['Actor', 'Ú©Ø§Ø±Ù†', 'Ú©Ø§Ø±Ø¨Ø±'],
});
Object.assign(translations, {
  welcome: ['Welcome', 'ÚšÙ‡ Ø±Ø§ØºÙ„Ø§Ø³Øª', 'Ø®ÙˆØ´ Ø¢Ù…Ø¯ÛŒØ¯'],
  overview: [
    'Your business at a glance',
    'Ø³ØªØ§Ø³Û Ø³ÙˆØ¯Ø§Ú«Ø±ÙŠ Ù¾Ù‡ ÛŒÙˆÙ‡ Ú©ØªÙ†Ù‡',
    'Ù†Ù…Ø§ÛŒ Ú©Ù„ÛŒ Ú©Ø³Ø¨â€ŒÙˆÚ©Ø§Ø± Ø´Ù…Ø§',
  ],
  todaySales: ['Sales today', 'Ù†Ù†Ù†ÛŒ Ù¾Ù„ÙˆØ±', 'ÙØ±ÙˆØ´ Ø§Ù…Ø±ÙˆØ²'],
  availableCredit: ['Total available credit', 'ټول شته پور', 'اعتبار قابل استفاده'],
  activeSimCards: ['Active SIM cards', 'فعال سیم کارتونه', 'سیم‌کارت‌های فعال'],
  internetPackages: ['Internet packages', 'انټرنېټ بستې', 'بسته‌های اینترنتی'],
  pendingApprovals: ['Pending approvals', 'د تایید په تمه', 'تاییدهای در انتظار'],
  successfulTransactions: ['Successful transactions', 'بریالۍ راکړې ورکړې', 'تراکنش‌های موفق'],
  failedTransactions: ['Failed transactions', 'ناکامې راکړې ورکړې', 'تراکنش‌های ناموفق'],
  pendingTransactions: ['Pending transactions', 'د بشپړېدو په تمه', 'تراکنش‌های در انتظار'],
  directoryOverview: ['Directory', 'د معلوماتو ټولګه', 'نمای کلی اطلاعات'],
  transactionOverview: ['Transactions', 'د راکړې ورکړې لنډیز', 'خلاصه تراکنش‌ها'],
  financialOverview: ['Financial summary', 'مالي لنډیز', 'خلاصه مالی'],
  salesComparison: ['Sales & purchases · 7 days', 'د ۷ ورځو پلور او پېرود', 'فروش و خرید · ۷ روز'],
  salesTrend: ['Sales trend', 'د پلور بهیر', 'روند فروش'],
  salesByService: ['Sales by service type', 'د خدمت له مخې پلور', 'فروش بر اساس نوع خدمت'],
  incomeExpenses: ['Income and expenses', 'عاید او لګښتونه', 'درآمد و هزینه‌ها'],
  income: ['Income', 'عاید', 'درآمد'],
  topAgencies: ['Top agencies', 'غوره نمایندګۍ', 'نمایندگی‌های برتر'],
  recentActivities: ['Recent system activities', 'د سیستم وروستي فعالیتونه', 'فعالیت‌های اخیر سیستم'],
  lowStockAlerts: ['Low stock alerts', 'د کم موجودي خبرتیاوې', 'هشدار موجودی کم'],
  systemHealth: ['System health', 'د سیستم وضعیت', 'وضعیت سیستم'],
  noDashboardData: ['No data for this period', 'د ټاکلې مودې لپاره معلومات نشته', 'برای دوره انتخاب‌شده داده‌ای وجود ندارد'],
  netProfit: ['Net profit today', 'Ù†Ù†Ù†Û Ø®Ø§Ù„ØµÙ‡ Ú«Ù¼Ù‡', 'Ù…ÙØ§Ø¯ Ø®Ø§Ù„Øµ Ø§Ù…Ø±ÙˆØ²'],
  successfulToday: [
    'Successful sales today',
    'Ù†Ù† Ø¨Ø±ÛŒØ§Ù„ÛŒ Ù¾Ù„ÙˆØ±',
    'ÙØ±ÙˆØ´ Ù…ÙˆÙÙ‚ Ø§Ù…Ø±ÙˆØ²',
  ],
  ledgerToday: ['AFN ledger today', 'Ù†Ù†Ù†ÛŒ Ø§ÙØºØ§Ù†ÙŠ Ø¯ÙØªØ±', 'Ø¯ÙØªØ± Ø§ÙØºØ§Ù†ÛŒ Ø§Ù…Ø±ÙˆØ²'],
  currentTotal: ['Current total', 'Ø§ÙˆØ³Ù†ÛŒ Ù¼ÙˆÙ„Ù¼Ø§Ù„', 'Ù…Ø¬Ù…ÙˆØ¹ ÙØ¹Ù„ÛŒ'],
  sevenDays: [
    'Sales & purchases · 7 days',
    'Ù¾Ù„ÙˆØ± Ø§Ùˆ Ù¾ÛØ±ÙˆØ¯ · Û· ÙˆØ±ÚÛ',
    'ÙØ±ÙˆØ´ Ùˆ Ø®Ø±ÛŒØ¯ · Û· Ø±ÙˆØ²',
  ],
  networkShare: [
    'Sales by network today',
    'Ù†Ù†Ù†ÛŒ Ù¾Ù„ÙˆØ± Ø¯ Ø´Ø¨Ú©Û Ù„Ù‡ Ù…Ø®Û',
    'Ø³Ù‡Ù… ÙØ±ÙˆØ´ Ø§Ù…Ø±ÙˆØ² Ø´Ø¨Ú©Ù‡â€ŒÙ‡Ø§',
  ],
  quickActions: ['Quick actions', 'Ú†Ù¼Ú© Ø¹Ù…Ù„ÛŒØ§Øª', 'Ø¹Ù…Ù„ÛŒØ§Øª Ø³Ø±ÛŒØ¹'],
  newSale: ['New sale', 'Ù†ÙˆÛŒ Ù¾Ù„ÙˆØ±', 'ÙØ±ÙˆØ´ Ø¬Ø¯ÛŒØ¯'],
  newPurchase: ['New purchase', 'Ù†ÙˆÛŒ Ù¾ÛØ±ÙˆØ¯', 'Ø®Ø±ÛŒØ¯ Ø¬Ø¯ÛŒØ¯'],
  invalidAmountField: ['Enter a valid amount.', 'سم مقدار ولیکئ.', 'مبلغ معتبر وارد کنید.'],
  positiveAmountField: ['Amount must be greater than zero.', 'مقدار باید له صفر څخه زیات وي.', 'مبلغ باید بیشتر از صفر باشد.'],
  requiredField: ['This field is required.', 'دا ډګر اړین دی.', 'این فیلد الزامی است.'],
  paidExceedsPrice: ['Paid amount cannot exceed the sale price.', 'ورکړل شوی مبلغ د پلور له بیې زیاتېدای نه شي.', 'مبلغ پرداخت‌شده نمی‌تواند از قیمت فروش بیشتر باشد.'],
  paidExceedsCost: ['Paid amount cannot exceed the purchase cost.', 'ورکړل شوی مبلغ د پېرود له لګښت زیاتېدای نه شي.', 'مبلغ پرداخت‌شده نمی‌تواند از هزینه خرید بیشتر باشد.'],
  invalidPhoneField: ['Enter a valid phone number.', 'سم د ټیلیفون شمېره ولیکئ.', 'شماره تلفن معتبر وارد کنید.'],
  invalidEmailField: ['Enter a valid email address.', 'سم برېښنالیک پته ولیکئ.', 'نشانی ایمیل معتبر وارد کنید.'],
  invalidSaleType: ['Choose a valid sale type.', 'د پلور سم ډول وټاکئ.', 'نوع فروش معتبر انتخاب کنید.'],
  inactiveParty: ['Choose an active customer or supplier.', 'فعال پېرودونکی یا عرضه کوونکی وټاکئ.', 'مشتری یا تأمین‌کننده فعال انتخاب کنید.'],
  outOfScopeCustomer: ['Choose a customer available to your account.', 'د خپل حساب لپاره پېرودونکی وټاکئ.', 'مشتری در دسترس حساب خود را انتخاب کنید.'],
  outOfScopeSupplier: ['Choose a supplier available to your account.', 'د خپل حساب لپاره عرضه کوونکی وټاکئ.', 'تأمین‌کننده در دسترس حساب خود را انتخاب کنید.'],
  newPayment: ['Cash transaction', 'Ù†ØºØ¯ÙŠ Ù…Ø¹Ø§Ù…Ù„Ù‡', 'Ù…Ø¹Ø§Ù…Ù„Ù‡ ØµÙ†Ø¯ÙˆÙ‚'],
  recentSales: ['Recent sales', 'ÙˆØ±ÙˆØ³ØªÛŒ Ù¾Ù„ÙˆØ±', 'ÙØ±ÙˆØ´â€ŒÙ‡Ø§ÛŒ Ø§Ø®ÛŒØ±'],
  viewAll: ['View all', 'Ù¼ÙˆÙ„ ÙˆÚ«ÙˆØ±Ø¦', 'Ù…Ø´Ø§Ù‡Ø¯Ù‡ Ù‡Ù…Ù‡'],
  networkStock: ['Network inventory', 'Ø¯ Ø´Ø¨Ú©Ùˆ Ø²ÛØ±Ù…Ù‡', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ Ø´Ø¨Ú©Ù‡â€ŒÙ‡Ø§'],
  systemOverview: ['System & balances', 'Ø³ÛŒØ³ØªÙ… Ø§Ùˆ Ø¨ÛŒÙ„Ø§Ù†Ø³', 'Ø³ÛŒØ³ØªÙ… Ùˆ Ø¨ÛŒÙ„Ø§Ù†Ø³'],
  cashAFN: ['Cash AFN', 'Ø§ÙØºØ§Ù†ÙŠ ØµÙ†Ø¯ÙˆÙ‚', 'ØµÙ†Ø¯ÙˆÙ‚ AFN'],
  cashUSD: ['Cash USD', 'Ú‰Ø§Ù„Ø±ÙŠ ØµÙ†Ø¯ÙˆÙ‚', 'ØµÙ†Ø¯ÙˆÙ‚ USD'],
  receivables: [
    'Receivables AFN',
    'ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÛØ¯ÙˆÙ†Ú©ÙŠ Ù¾ÙˆØ±ÙˆÙ†Ù‡',
    'Ø­Ø³Ø§Ø¨ Ø¯Ø±ÛŒØ§ÙØªÙ†ÛŒ AFN',
  ],
  payables: ['Payables AFN', 'ÙˆØ±Ú©ÙˆÙ„ Ú©ÛØ¯ÙˆÙ†Ú©ÙŠ Ù¾ÙˆØ±ÙˆÙ†Ù‡', 'Ø­Ø³Ø§Ø¨ Ù¾Ø±Ø¯Ø§Ø®ØªÙ†ÛŒ AFN'],
  postgres: ['PostgreSQL', 'PostgreSQL', 'PostgreSQL'],
  connected: ['Connected', 'ÙˆØµÙ„', 'Ù…ØªØµÙ„'],
  unverified: ['Not verified', 'Ù†Ù‡ Ø¯ÛŒ ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÛŒ', 'ØªØ£ÛŒÛŒØ¯ Ù†Ø´Ø¯Ù‡'],
  active: ['Active', 'ÙØ¹Ø§Ù„', 'ÙØ¹Ø§Ù„'],
  inactive: ['Inactive', 'ØºÛŒØ±ÙØ¹Ø§Ù„', 'ØºÛŒØ±ÙØ¹Ø§Ù„'],
  low: ['Low stock', 'Ú©Ù…Ù‡ Ø²ÛØ±Ù…Ù‡', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ Ú©Ù…'],
  operations: ['Operations', 'Ø¹Ù…Ù„ÛŒØ§Øª', 'Ø¹Ù…Ù„ÛŒØ§Øª'],
  catalog: ['Networks & products', 'Ø´Ø¨Ú©Û Ø§Ùˆ Ù…Ø­ØµÙˆÙ„Ø§Øª', 'Ø´Ø¨Ú©Ù‡â€ŒÙ‡Ø§ Ùˆ Ù…Ø­ØµÙˆÙ„Ø§Øª'],
  inventoryGroup: ['Inventory', 'Ø²ÛØ±Ù…Ù‡', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  partners: ['Agencies & branches', 'Ø§Ø³ØªØ§Ø²ÙˆÙ„Û Ø§Ùˆ Ú…Ø§Ù†Ú«Û', 'Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒâ€ŒÙ‡Ø§ Ùˆ Ø´Ø¹Ø¨Ø§Øª'],
  contacts: ['Contacts', 'Ø§Ú“ÛŒÚ©Û', 'Ø·Ø±Ùâ€ŒÙ‡Ø§ÛŒ Ø­Ø³Ø§Ø¨'],
  accounting: ['Accounting & cash', 'Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±ÙŠ Ø§Ùˆ ØµÙ†Ø¯ÙˆÙ‚', 'Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±ÛŒ Ùˆ ØµÙ†Ø¯ÙˆÙ‚'],
  reportGroup: ['Reports', 'Ø±Ø§Ù¾ÙˆØ±ÙˆÙ†Ù‡', 'Ú¯Ø²Ø§Ø±Ø´Ø§Øª'],
  settings: ['Administration', 'Ø§Ø¯Ø§Ø±Ù‡', 'Ù…Ø¯ÛŒØ±ÛŒØª Ø³ÛŒØ³ØªÙ…'],
  findPage: ['Find a page…', 'پاڼه ولټوئ…', 'جستجوی صفحه…'],
  records: ['Records', 'Ø«Ø¨ØªÙˆÙ†Ù‡', 'Ø±Ú©ÙˆØ±Ø¯Ù‡Ø§'],
  details: ['Details', 'Ø¬Ø²Ø¦ÛŒØ§Øª', 'Ø¬Ø²Ø¦ÛŒØ§Øª'],
  from: ['From', 'Ù„Ù‡', 'Ø§Ø²'],
  to: ['To (exclusive)', 'ØªØ± (Ù†Ù‡ Ø´Ø§Ù…Ù„)', 'ØªØ§ (ØºÛŒØ±Ø´Ø§Ù…Ù„)'],
  apply: ['Apply', 'ØªØ·Ø¨ÛŒÙ‚', 'Ø§Ø¹Ù…Ø§Ù„'],
  TOPUP: ['Top-up', 'Ú©Ø±ÛŒÚ‰ÛŒÙ¼', 'ØªØ§Ù¾â€ŒØ¢Ù¾'],
  M2U: ['M2U', 'M2U', 'M2U'],
  INTERNET: ['Internet', 'Ø§Ù†Ù¼Ø±Ù†ÛÙ¼', 'Ø§ÛŒÙ†ØªØ±Ù†Øª'],
  CAPITAL: ['Capital', 'Ù¾Ø§Ù†Ú«Ù‡', 'Ø³Ø±Ù…Ø§ÛŒÙ‡'],
  DRAW: ['Owner draw', 'Ø¯ Ù…Ø§Ù„Ú© Ø¨Ø±Ø¯Ø§Ø´Øª', 'Ø¨Ø±Ø¯Ø§Ø´Øª Ù…Ø§Ù„Ú©'],
  EXPENSE: ['Expense', 'Ù„Ú«ÚšØª', 'Ù…ØµØ±Ù'],
  COMMISSION: ['Commission', 'Ú©Ù…ÛØ´Ù†', 'Ú©Ù…ÛŒØ´Ù†'],
  COMMISSION_PAYOUT: ['Commission payout', 'Ø¯ Ú©Ù…ÛØ´Ù† ÙˆØ±Ú©Ú“Ù‡', 'Ù¾Ø±Ø¯Ø§Ø®Øª Ú©Ù…ÛŒØ³ÛŒÙˆÙ†'],
  CUSTOMER_PAYMENT: [
    'Customer payment',
    'Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©ÙŠ ØªØ§Ø¯ÛŒÙ‡',
    'Ø¯Ø±ÛŒØ§ÙØª Ù‚Ø±Ø¶ Ù…Ø´ØªØ±ÛŒ',
  ],
  SUPPLIER_PAYMENT: [
    'Supplier payment',
    'Ø¯ Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©ÙŠ ØªØ§Ø¯ÛŒÙ‡',
    'Ù¾Ø±Ø¯Ø§Ø®Øª ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ù‡',
  ],
  CUSTOMER_ADVANCE: [
    'Customer advance',
    'Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©ÙŠ Ù¾ÛŒØ´Ú©ÙŠ',
    'Ù¾ÛŒØ´â€ŒÙ¾Ø±Ø¯Ø§Ø®Øª Ù…Ø´ØªØ±ÛŒ',
  ],
  SUPPLIER_ADVANCE: [
    'Supplier advance',
    'Ø¯ Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©ÙŠ Ù¾ÛŒØ´Ú©ÙŠ',
    'Ù¾ÛŒØ´â€ŒÙ¾Ø±Ø¯Ø§Ø®Øª ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ù‡',
  ],
  SALARY_ACCRUAL: ['Salary accrual', 'Ø¯ Ù…Ø¹Ø§Ø´ Ø«Ø¨Øª', 'Ø«Ø¨Øª Ù…Ø¹Ø§Ø´'],
  SALARY_PAYMENT: ['Salary payment', 'Ø¯ Ù…Ø¹Ø§Ø´ ØªØ§Ø¯ÛŒÙ‡', 'Ù¾Ø±Ø¯Ø§Ø®Øª Ù…Ø¹Ø§Ø´'],
  EMPLOYEE_ADVANCE: ['Employee advance', 'Ø¯ Ú©Ø§Ø±Ú©ÙˆÙˆÙ†Ú©ÙŠ Ù¾ÛŒØ´Ú©ÙŠ', 'Ù…Ø³Ø§Ø¹Ø¯Ù‡ Ú©Ø§Ø±Ù…Ù†Ø¯'],
  ADMIN: ['Administrator', 'Ù…Ø¯ÛŒØ±', 'Ù…Ø¯ÛŒØ± Ø³ÛŒØ³ØªÙ…'],
  MANAGER: ['Manager', 'Ù…Ø¯ÛŒØ±', 'Ù…Ø¯ÛŒØ± Ø¹Ù…ÙˆÙ…ÛŒ'],
  ACCOUNTANT: ['Accountant', 'Ù…Ø­Ø§Ø³Ø¨', 'Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±'],
  SALES: ['Sales officer', 'Ø¯ Ù¾Ù„ÙˆØ± Ù…Ø³Ø¦ÙˆÙ„', 'Ù…Ø³Ø¦ÙˆÙ„ ÙØ±ÙˆØ´'],
  PURCHASE: ['Purchase officer', 'Ø¯ Ù¾ÛØ±ÙˆØ¯ Ù…Ø³Ø¦ÙˆÙ„', 'Ù…Ø³Ø¦ÙˆÙ„ Ø®Ø±ÛŒØ¯'],
  AUDITOR: ['Auditor', 'Ù¾Ù„Ù¼ÙˆÙ†Ú©ÛŒ', 'Ø¨Ø§Ø²Ø±Ø³'],
});
Object.assign(translations, workspaceLabels);
Object.assign(translations, {
  install: [
    'Install app',
    '\u0627\u067e\u0644\u06cc\u06a9\u06cc\u0634\u0646 \u0646\u0635\u0628 \u06a9\u0693\u0626',
    '\u0646\u0635\u0628 \u0628\u0631\u0646\u0627\u0645\u0647',
  ],
  DRAFT: ['Draft', 'Ù…Ø³ÙˆØ¯Ù‡', 'Ù¾ÛŒØ´â€ŒÙ†ÙˆÛŒØ³'],
  saveDraft: ['Save draft', 'Ù…Ø³ÙˆØ¯Ù‡ Ø®ÙˆÙ†Ø¯ÙŠ Ú©Ú“Ø¦', 'Ø°Ø®ÛŒØ±Ù‡ Ù¾ÛŒØ´â€ŒÙ†ÙˆÛŒØ³'],
  submitDraft: ['Submit draft', 'Ù…Ø³ÙˆØ¯Ù‡ ÙˆØ³Ù¾Ø§Ø±Ø¦', 'Ø§Ø±Ø³Ø§Ù„ Ù¾ÛŒØ´â€ŒÙ†ÙˆÛŒØ³'],
  restore: ['Restore', 'Ø¨ÛŒØ§ ÙØ¹Ø§Ù„ÙˆÙ„', 'Ø¨Ø§Ø²Ú¯Ø±Ø¯Ø§Ù†ÛŒ'],
  moduleAccess: ['Module access', 'ماډیولونو ته لاسرسی', 'دسترسی به بخش‌ها'],
  dashboardAlwaysAvailable: ['Dashboard is always available; its data follows the selected modules.', 'ډشبورډ تل موجود دی؛ معلومات یې د ټاکل شویو ماډیولونو له مخې ښودل کېږي.', 'داشبورد همیشه در دسترس است؛ اطلاعات آن بر اساس بخش‌های انتخاب‌شده نمایش داده می‌شود.'],
  adminFullAccess: ['Administrators always have full access.', 'مدیران تل بشپړ لاسرسی لري.', 'مدیران همیشه دسترسی کامل دارند.'],
  emailOtpCode: ['Email verification code', 'د برېښنالیک تایید کوډ', 'کد تأیید ایمیل'],
  verifyLogin: ['Verify', 'تایید', 'تأیید'],
  backToSignIn: ['Back to login', 'بېرته ننوتلو ته', 'بازگشت به ورود'],
  verifyOldEmail: ['Step 1 of 2: verify your current email.', 'لومړی پړاو: خپله اوسنۍ برېښنالیک پته تایید کړئ.', 'مرحله ۱ از ۲: ایمیل فعلی خود را تأیید کنید.'],
  verifyNewEmail: ['Step 2 of 2: verify your new email.', 'دوهم پړاو: خپله نوې برېښنالیک پته تایید کړئ.', 'مرحله ۲ از ۲: ایمیل جدید خود را تأیید کنید.'],
  emailOtpSent: ['We sent a six-digit code to {email}.', 'موږ شپږ عددي کوډ دې برېښنالیک ته ولېږه: {email}.', 'کد شش رقمی به این ایمیل ارسال شد: {email}.'],
  emailOtpExpires: ['Code expires in {time}', 'کوډ په {time} کې پای ته رسېږي', 'کد تا {time} دیگر منقضی می‌شود'],
  emailOtpResend: ['Resend code', 'کوډ بیا ولېږئ', 'ارسال دوباره کد'],
  emailOtpResendIn: ['Resend available in {time}', 'بیا لېږل په {time} کې شوني دي', 'ارسال دوباره تا {time} دیگر ممکن است'],
  emailChangedSignIn: ['Email address updated. Sign in again with your new address.', 'برېښنالیک بدل شو. د نوې پتې سره بیا ننوځئ.', 'ایمیل تغییر کرد. با نشانی جدید دوباره وارد شوید.'],
  emailOtpRequiredSetting: ['Require Email OTP for non-administrator users', 'د مدیرانو پرته نورو کاروونکو لپاره د برېښنالیک کوډ اړین کړئ', 'کد ایمیل را برای کاربران غیرمدیر الزامی کنید'],
  adminEmailOtpRequired: ['Email OTP is always mandatory for administrators.', 'د مدیرانو لپاره د برېښنالیک کوډ تل اړین دی.', 'کد ایمیل برای مدیران همیشه الزامی است.'],
  emailOwnershipRequired: ['Verify your email address to finish signing in.', 'د ننوتلو بشپړولو لپاره خپل برېښنالیک تایید کړئ.', 'برای تکمیل ورود، ایمیل خود را تأیید کنید.'],
  changeEmail: ['Change email address', 'برېښنالیک بدلول', 'تغییر نشانی ایمیل'],
  emailVerified: ['Email ownership verified', 'د برېښنالیک مالکیت تایید شو', 'مالکیت ایمیل تأیید شده است'],
  emailNotVerified: ['Email ownership is not verified', 'د برېښنالیک مالکیت نه دی تایید شوی', 'مالکیت ایمیل تأیید نشده است'],
  verifyIdentity: ['Verify your identity', 'خپل هویت تایید کړئ', 'هویت خود را تأیید کنید'],
  accountMenu: ['Account', 'حساب', 'حساب'],
  legacyAssignments: [
    'Resolve legacy assignments',
    'Ø²Ø§Ú“Ù‡ Ú«Ù…Ø§Ø±Ù†Û Ø³Ù…Û Ú©Ú“Ø¦',
    'Ø§ØµÙ„Ø§Ø­ ØªØ®ØµÛŒØµâ€ŒÙ‡Ø§ÛŒ Ù‚Ø¯ÛŒÙ…ÛŒ',
  ],
  legacyWarning: [
    'Historical sales must match the selected branch and agency. Unattributed ledger history requires reconciliation.',
    'Ù¾Ø®ÙˆØ§Ù†ÙŠ Ù¾Ù„ÙˆØ±ÙˆÙ†Ù‡ Ø¨Ø§ÛŒØ¯ Ù„Ù‡ Ù¼Ø§Ú©Ù„Û Ú…Ø§Ù†Ú«Û Ø§Ùˆ Ø§Ø³ØªØ§Ø²ÙˆÙ„Û Ø³Ø±Ù‡ Ø³Ù…ÙˆÙ† ÙˆÙ„Ø±ÙŠ.',
    'ÙØ±ÙˆØ´â€ŒÙ‡Ø§ÛŒ Ù‚Ø¯ÛŒÙ…ÛŒ Ø¨Ø§ÛŒØ¯ Ø¨Ø§ Ø´Ø¹Ø¨Ù‡ Ùˆ Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒ Ø§Ù†ØªØ®Ø§Ø¨â€ŒØ´Ø¯Ù‡ Ù…Ø·Ø§Ø¨Ù‚Øª Ø¯Ø§Ø´ØªÙ‡ Ø¨Ø§Ø´Ù†Ø¯Ø› Ø³Ø§Ø¨Ù‚Ù‡Ù” Ù…Ø§Ù„ÛŒ Ø¨Ø¯ÙˆÙ† Ø§Ù†ØªØ³Ø§Ø¨ Ù†ÛŒØ§Ø²Ù…Ù†Ø¯ ØªØ·Ø¨ÛŒÙ‚ Ø§Ø³Øª.',
  ],
  assign: ['Assign', 'Ú«Ù…Ø§Ø±Ù„', 'ØªØ®ØµÛŒØµ'],
  approvals: ['Finance approvals', 'Ø¯ Ù…Ø§Ù„ÙŠ Ú†Ø§Ø±Ùˆ ØªØ§ÛŒÛŒØ¯ÙˆÙ†Ù‡', 'ØªØ£ÛŒÛŒØ¯Ù‡Ø§ÛŒ Ù…Ø§Ù„ÛŒ'],
  statements: ['Scoped statements', 'Ø¯ Ø³Ø§Ø­Û Ø­Ø³Ø§Ø¨ÙˆÙ†Ù‡', 'ØµÙˆØ±Øªâ€ŒØ­Ø³Ø§Ø¨â€ŒÙ‡Ø§ÛŒ Ù…Ø­Ø¯ÙˆØ¯'],
  employeeId: ['Employee', 'Ú©Ø§Ø±Ú©ÙˆÙˆÙ†Ú©ÛŒ', 'Ú©Ø§Ø±Ù…Ù†Ø¯'],
  receivable: ['Receivable', 'ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÛØ¯ÙˆÙ†Ú©ÛŒ', 'Ø·Ù„Ø¨'],
  customerAdvances: [
    'Customer advances',
    'Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©Ùˆ Ù¾ÛŒØ´Ú©ÙŠ',
    'Ù¾ÛŒØ´â€ŒÙ¾Ø±Ø¯Ø§Ø®Øª Ù…Ø´ØªØ±ÛŒØ§Ù†',
  ],
  salesRevenue: ['Sales revenue', 'Ø¯ Ù¾Ù„ÙˆØ± Ø¹Ø§ÛŒØ¯', 'Ø¯Ø±Ø¢Ù…Ø¯ ÙØ±ÙˆØ´'],
  statementLimit: [
    'Customer accounts only. Cash and supplier balances need attributed postings.',
    'ÛŒÙˆØ§Ø²Û Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©Ùˆ Ø­Ø³Ø§Ø¨ÙˆÙ†Ù‡. Ù†ØºØ¯Û Ø§Ùˆ Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©ÙŠ ÚØ§Ù†Ú«Ú“ÙŠ Ø«Ø¨Øª ØªÙ‡ Ø§Ú“ØªÛŒØ§ Ù„Ø±ÙŠ.',
    'ÙÙ‚Ø· Ø­Ø³Ø§Ø¨ Ù…Ø´ØªØ±ÛŒØ§Ù†Ø› Ù…Ø§Ù†Ø¯Ù‡Ù” Ù†Ù‚Ø¯ Ùˆ ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ú¯Ø§Ù† Ø¨Ù‡ Ø«Ø¨Øªâ€ŒÙ‡Ø§ÛŒ Ù…Ù†ØªØ³Ø¨ Ù†ÛŒØ§Ø² Ø¯Ø§Ø±Ø¯.',
  ],
  approvalPolicy: ['Approval policy', 'Ø¯ ØªØ§ÛŒÛŒØ¯ ØªÚ«Ù„Ø§Ø±Ù‡', 'Ø³ÛŒØ§Ø³Øª ØªØ£ÛŒÛŒØ¯'],
  approvalPolicyType: ['Policy type', 'Ø¯ ØªÚ«Ù„Ø§Ø±Û Ú‰ÙˆÙ„', 'Ù†ÙˆØ¹ Ø³ÛŒØ§Ø³Øª'],
  reversalPolicyNotice: [
    'Every reversal requires approval. Disabling this policy blocks new reversal requests.',
    'Ù‡Ø± Ù…Ø§Ù„ÙŠ Ù…Ø¹Ú©ÙˆØ³ Ø«Ø¨Øª ØªØ§ÛŒÛŒØ¯ ØªÙ‡ Ø§Ú“ØªÛŒØ§ Ù„Ø±ÙŠ. Ø¯ Ø¯Û ØªÚ«Ù„Ø§Ø±Û Ø¨Ù†Ø¯ÙˆÙ„ Ø¯ Ù†ÙˆÙˆ ØºÙˆÚšØªÙ†Ùˆ Ù…Ø®Ù‡ Ù†ÛŒØ³ÙŠ.',
    'Ù‡Ø± Ø¨Ø±Ú¯Ø´Øª Ù…Ø§Ù„ÛŒ Ù†ÛŒØ§Ø²Ù…Ù†Ø¯ ØªØ£ÛŒÛŒØ¯ Ø§Ø³Øª. ØºÛŒØ±ÙØ¹Ø§Ù„â€ŒÚ©Ø±Ø¯Ù† Ø§ÛŒÙ† Ø³ÛŒØ§Ø³ØªØŒ Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÙ‡Ø§ÛŒ Ø¬Ø¯ÛŒØ¯ Ø±Ø§ Ù…Ø³Ø¯ÙˆØ¯ Ù…ÛŒâ€ŒÚ©Ù†Ø¯.',
  ],
  withdrawApproval: [
    'Withdraw request',
    'ØºÙˆÚšØªÙ†Ù‡ Ø¨ÛØ±ØªÙ‡ ÙˆØ§Ø®Ù„Ø¦',
    'Ù¾Ø³â€ŒÚ¯Ø±ÙØªÙ† Ø¯Ø±Ø®ÙˆØ§Ø³Øª',
  ],
  approvalEnabled: ['Require approval', 'ØªØ§ÛŒÛŒØ¯ Ø§Ú“ÛŒÙ† Ø¯ÛŒ', 'Ù†ÛŒØ§Ø²Ù…Ù†Ø¯ ØªØ£ÛŒÛŒØ¯'],
  approvalThreshold: [
    'Minimum amount (blank means every amount)',
    'Ù„Ú– ØªØ± Ù„Ú–Ù‡ Ø§Ù†Ø¯Ø§Ø²Ù‡ (ØªØ´ = Ù‡Ø±Ù‡ Ø§Ù†Ø¯Ø§Ø²Ù‡)',
    'Ø­Ø¯Ø§Ù‚Ù„ Ù…Ø¨Ù„Øº (Ø®Ø§Ù„ÛŒ ÛŒØ¹Ù†ÛŒ Ù‡Ø± Ù…Ø¨Ù„Øº)',
  ],
  approve: ['Approve', 'ØªØ§ÛŒÛŒØ¯', 'ØªØ£ÛŒÛŒØ¯'],
  reject: ['Reject', 'Ø±Ø¯', 'Ø±Ø¯'],
  pendingApproval: [
    'Submitted for approval; no money moved yet',
    'Ø¯ ØªØ§ÛŒÛŒØ¯ Ù„Ù¾Ø§Ø±Ù‡ ÙˆØ§Ø³ØªÙˆÙ„ Ø´ÙˆØ› Ù¾ÛŒØ³Û Ù„Ø§ Ù†Ù‡ Ø¯ÙŠ Ø®ÙˆÚÛØ¯Ù„ÙŠ',
    'Ø¨Ø±Ø§ÛŒ ØªØ£ÛŒÛŒØ¯ Ø§Ø±Ø³Ø§Ù„ Ø´Ø¯Ø› Ù‡Ù†ÙˆØ² Ù¾ÙˆÙ„ÛŒ Ø¬Ø§Ø¨Ù‡â€ŒØ¬Ø§ Ù†Ø´Ø¯Ù‡ Ø§Ø³Øª',
  ],
  separation: [
    'Requester cannot decide their own transaction',
    'ØºÙˆÚšØªÙˆÙ†Ú©ÛŒ Ø®Ù¾Ù„ Ù…Ø¹Ø§Ù…Ù„Ù‡ Ù†Ø´ÙŠ ØªØ§ÛŒÛŒØ¯ÙˆÙ„ÛŒ',
    'Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÚ©Ù†Ù†Ø¯Ù‡ Ù†Ù…ÛŒâ€ŒØªÙˆØ§Ù†Ø¯ Ø¯Ø±Ø¨Ø§Ø±Ù‡Ù” ØªØ±Ø§Ú©Ù†Ø´ Ø®ÙˆØ¯ ØªØµÙ…ÛŒÙ… Ø¨Ú¯ÛŒØ±Ø¯',
  ],
  commissionSettings: [
    'Commission contracts',
    'Ø¯ Ú©Ù…ÛØ´Ù† ØªÚ“ÙˆÙ†ÙˆÙ†Ù‡',
    'Ù‚Ø±Ø§Ø±Ø¯Ø§Ø¯Ù‡Ø§ÛŒ Ú©Ù…ÛŒØ³ÛŒÙˆÙ†',
  ],
  automaticCommission: [
    'Automatic accrual (requires approved policy)',
    'Ø§ØªÙˆÙ…Ø§Øª Ú©Ù…ÛØ´Ù† (ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÛ ØªÚ«Ù„Ø§Ø±Ù‡ ØºÙˆØ§Ú“ÙŠ)',
    'Ø«Ø¨Øª Ø®ÙˆØ¯Ú©Ø§Ø± (Ù†ÛŒØ§Ø²Ù…Ù†Ø¯ Ø³ÛŒØ§Ø³Øª ØªØ£ÛŒÛŒØ¯Ø´Ø¯Ù‡)',
  ],
  rateBps: [
    'Rate in basis points (100 = 1%)',
    'Ù†Ø±Ø® Ù¾Ù‡ Ø¨Ù†Ø³Ù¼ÙŠØ²Ùˆ ÙˆØ§Ø­Ø¯ÙˆÙ†Ùˆ (Û±Û°Û° = Û±Ùª)',
    'Ù†Ø±Ø® Ø¨Ø± Ø­Ø³Ø¨ ÙˆØ§Ø­Ø¯ Ù¾Ø§ÛŒÙ‡ (Û±Û°Û° = Û±Ùª)',
  ],
  targetType: ['Recipient type', 'Ø¯ Ø§Ø®ÛŒØ³ØªÙˆÙ†Ú©ÙŠ Ú‰ÙˆÙ„', 'Ù†ÙˆØ¹ Ø¯Ø±ÛŒØ§ÙØªâ€ŒÚ©Ù†Ù†Ø¯Ù‡'],
  targetId: ['Recipient', 'Ø§Ø®ÛŒØ³ØªÙˆÙ†Ú©ÛŒ', 'Ø¯Ø±ÛŒØ§ÙØªâ€ŒÚ©Ù†Ù†Ø¯Ù‡'],
  basis: ['Calculation basis', 'Ø¯ Ù…Ø­Ø§Ø³Ø¨Û Ø¨Ù†Ø³Ù¼', 'Ù…Ø¨Ù†Ø§ÛŒ Ù…Ø­Ø§Ø³Ø¨Ù‡'],
  rounding: ['Rounding', 'Ú«Ø±Ø¯ÙˆÙ„', 'Ú¯Ø±Ø¯ Ú©Ø±Ø¯Ù†'],
  SALE_PRICE: ['Sale price', 'Ø¯ Ù¾Ù„ÙˆØ± Ø¨ÛŒÙ‡', 'Ù‚ÛŒÙ…Øª ÙØ±ÙˆØ´'],
  GROSS_MARGIN: ['Gross margin', 'Ù†Ø§Ø®Ø§Ù„ØµÙ‡ Ú«Ù¼Ù‡', 'Ø­Ø§Ø´ÛŒÙ‡ Ø³ÙˆØ¯ Ù†Ø§Ø®Ø§Ù„Øµ'],
  FLOOR: ['Round down', 'ÚšÚ©ØªÙ‡ Ú«Ø±Ø¯ÙˆÙ„', 'Ú¯Ø±Ø¯ Ø¨Ù‡ Ù¾Ø§ÛŒÛŒÙ†'],
  HALF_UP: ['Round half up', 'Ù†ÛŒÙ… Ù¾ÙˆØ±ØªÙ‡ Ú«Ø±Ø¯ÙˆÙ„', 'Ú¯Ø±Ø¯ Ù†ÛŒÙ… Ø¨Ù‡ Ø¨Ø§Ù„Ø§'],
  NETWORK: ['Network', 'Ø´Ø¨Ú©Ù‡', 'Ø´Ø¨Ú©Ù‡'],
  EMPLOYEE: ['Employee', 'Ú©Ø§Ø±Ú©ÙˆÙˆÙ†Ú©ÛŒ', 'Ú©Ø§Ø±Ù…Ù†Ø¯'],
  APPROVED: ['Approved', 'ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÛŒ', 'ØªØ£ÛŒÛŒØ¯ Ø´Ø¯Ù‡'],
  INACTIVE: ['Inactive', 'ØºÛŒØ±ÙØ¹Ø§Ù„', 'ØºÛŒØ±ÙØ¹Ø§Ù„'],
  allocations: ['Allocate payment', 'ØªØ§Ø¯ÛŒÙ‡ ÚØ§Ù†Ú«Ú“Û Ú©Ú“Ø¦', 'ØªØ®ØµÛŒØµ Ù¾Ø±Ø¯Ø§Ø®Øª'],
  invoice: ['Invoice', 'Ø¨Ù„', 'ÙØ§Ú©ØªÙˆØ±'],
  advanceSource: ['Advance source', 'Ø¯ Ù¾ÛŒØ´Ú©ÙŠ Ø³Ø±Ú†ÛŒÙ†Ù‡', 'Ù…Ù†Ø¨Ø¹ Ù¾ÛŒØ´â€ŒÙ¾Ø±Ø¯Ø§Ø®Øª'],
  CASH: ['Cash', 'Ù†ØºØ¯Û', 'Ù†Ù‚Ø¯'],
  ADVANCE: ['Recorded advance', 'Ø«Ø¨Øª Ø´ÙˆÛ Ù¾ÛŒØ´Ú©ÙŠ', 'Ù¾ÛŒØ´â€ŒÙ¾Ø±Ø¯Ø§Ø®Øª Ø«Ø¨Øªâ€ŒØ´Ø¯Ù‡'],
  foreignExchange: ['Currency exchange', 'Ø¯ Ø§Ø³Ø¹Ø§Ø±Ùˆ ØªØ¨Ø§Ø¯Ù„Ù‡', 'ØªØ¨Ø¯ÛŒÙ„ Ø§Ø±Ø²'],
  fromCurrency: ['Pay currency', 'Ø¯ ÙˆØ±Ú©Ú“Û Ø§Ø³Ø¹Ø§Ø±', 'Ø§Ø±Ø² Ù¾Ø±Ø¯Ø§Ø®ØªÛŒ'],
  toCurrency: ['Receive currency', 'Ø¯ ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÙˆÙ„Ùˆ Ø§Ø³Ø¹Ø§Ø±', 'Ø§Ø±Ø² Ø¯Ø±ÛŒØ§ÙØªÛŒ'],
  fromAmount: ['Amount paid', 'ÙˆØ±Ú©Ú“Ù„ Ø´ÙˆÛ Ø§Ù†Ø¯Ø§Ø²Ù‡', 'Ù…Ø¨Ù„Øº Ù¾Ø±Ø¯Ø§Ø®ØªÛŒ'],
  toAmount: ['Amount received', 'ØªØ±Ù„Ø§Ø³Ù‡ Ø´ÙˆÛ Ø§Ù†Ø¯Ø§Ø²Ù‡', 'Ù…Ø¨Ù„Øº Ø¯Ø±ÛŒØ§ÙØªÛŒ'],
  effectiveRate: [
    'Recorded effective rate (received / paid)',
    'Ø«Ø¨Øª Ø´ÙˆÛŒ Ø§ØºÛØ²Ù…Ù† Ù†Ø±Ø®',
    'Ù†Ø±Ø® Ù…Ø¤Ø«Ø± Ø«Ø¨Øªâ€ŒØ´Ø¯Ù‡ (Ø¯Ø±ÛŒØ§ÙØªÛŒ / Ù¾Ø±Ø¯Ø§Ø®ØªÛŒ)',
  ],
  accountingPeriods: ['Accounting periods', 'Ø­Ø³Ø§Ø¨ÙŠ Ø¯ÙˆØ±Û', 'Ø¯ÙˆØ±Ù‡â€ŒÙ‡Ø§ÛŒ Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±ÛŒ'],
  closePeriod: ['Close period', 'Ø¯ÙˆØ±Ù‡ ÙˆØªÚ“Ø¦', 'Ø¨Ø³ØªÙ† Ø¯ÙˆØ±Ù‡'],
  'approval-settings': ['Approval Settings', 'Ø¯ ØªØ§ÛŒÛŒØ¯ ØªÙ†Ø¸ÛŒÙ…Ø§Øª', 'ØªÙ†Ø¸ÛŒÙ…Ø§Øª ØªØ£ÛŒÛŒØ¯'],
  'legacy-ledger-reconciliation': ['Legacy ledger reconciliation', 'Ø¯ Ù¾Ø®ÙˆØ§Ù†ÙŠ Ø¯ÙØªØ± Ø³Ù…ÙˆÙ†', 'ØªØ·Ø¨ÛŒÙ‚ Ø¯ÙØªØ± Ù‚Ø¯ÛŒÙ…ÛŒ'],
  LEDGER_ATTRIBUTION: ['Journal attribution', 'Ø¯ Ú˜ÙˆØ±Ù†Ø§Ù„ Ø§Ù†ØªØ³Ø§Ø¨', 'Ø§Ù†ØªØ³Ø§Ø¨ Ø³Ù†Ø¯'],
  CASH_OWNERSHIP: ['Cash ownership review', 'Ø¯ Ù†ØºØ¯Ùˆ Ù…Ø§Ù„Ú©ÛŒØª Ø§Ø±Ø²ÙˆÙ†Ù‡', 'Ø¨Ø±Ø±Ø³ÛŒ Ù…Ø§Ù„Ú©ÛŒØª ØµÙ†Ø¯ÙˆÙ‚'],
  TRANSFER_CLEARING: ['Transfer clearing', 'Ø¯ Ù„ÛÚ–Ø¯ ØªØµÙÛŒÙ‡', 'ØªØµÙÛŒÙ‡ Ø§Ù†ØªÙ‚Ø§Ù„'],
  attributionEvidence: ['Evidence reference', 'Ø¯ Ø«Ø¨ÙˆØª Ø­ÙˆØ§Ù„Ù‡', 'Ù…Ø±Ø¬Ø¹ Ù…Ø¯Ø±Ú©'],
  attributionClassification: ['Classification', 'Ø·Ø¨Ù‚Ù‡ Ø¨Ù†Ø¯ÙŠ', 'Ù†ÙˆØ¹ Ø§Ù†ØªØ³Ø§Ø¨'],
  agencyFinancialStatement: ['Agency balances and history', 'Ø¯ Ø§Ø³ØªØ§Ø²ÙˆÙ„Û Ø¨ÛŒÙ„Ø§Ù†Ø³ Ø§Ùˆ ØªØ§Ø±ÛŒØ®Ú†Ù‡', 'Ù…Ø§Ù†Ø¯Ù‡ Ùˆ ØªØ§Ø±ÛŒØ®Ú†Ù‡ Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒ'],
  agencyStatementLimit: ['Balances use attributed agency accounts. History shows customer and exchange activity only, excludes confidential costs and supplier transactions, and may not reconstruct cash balances. The most recent 100 entries are shown.', 'Ø¨ÛŒÙ„Ø§Ù†Ø³ Ø¯ Ø§Ø³ØªØ§Ø²ÙˆÙ„Û Ø§Ú“ÙˆÙ†Ø¯ Ø­Ø³Ø§Ø¨ÙˆÙ†Ùˆ Ù¾Ø± Ø¨Ù†Ø³Ù¼ Ø¯ÛŒ. ØªØ§Ø±ÛŒØ®Ú†Ù‡ ÛŒÙˆØ§Ø²Û Ø¯ Ù¾ÛØ±ÙˆØ¯ÙˆÙ†Ú©Ùˆ Ø§Ùˆ Ø§Ø³Ø¹Ø§Ø±Ùˆ ÙØ¹Ø§Ù„ÛŒØª ÚšÙŠÙŠØ› Ù…Ø­Ø±Ù… Ù„Ú«ÚšØªÙˆÙ†Ù‡ Ø§Ùˆ Ø¯ Ø¹Ø±Ø¶Ù‡ Ú©ÙˆÙˆÙ†Ú©Ùˆ Ù…Ø¹Ø§Ù…Ù„Û Ù¾Ú©Û Ù†Ø´ØªÙ‡ Ø§Ùˆ Ø¯ Ù†ØºØ¯Ùˆ Ø¨Ø´Ù¾Ú“ Ù…Ø­Ø§Ø³Ø¨Ù‡ Ù†Ù‡ ÚšÙŠÙŠ. ÙˆØ±ÙˆØ³ØªÙŠ Û±Û°Û° Ø«Ø¨ØªÙˆÙ†Ù‡ ÚšÙˆØ¯Ù„ Ú©ÛÚ–ÙŠ.', 'Ù…Ø§Ù†Ø¯Ù‡ Ø¨Ø± Ø§Ø³Ø§Ø³ Ø­Ø³Ø§Ø¨â€ŒÙ‡Ø§ÛŒ Ù…Ù†ØªØ³Ø¨ Ø¨Ù‡ Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒ Ø§Ø³Øª. ØªØ§Ø±ÛŒØ®Ú†Ù‡ ÙÙ‚Ø· ÙØ¹Ø§Ù„ÛŒØª Ù…Ø´ØªØ±ÛŒ Ùˆ Ø§Ø±Ø² Ø±Ø§ Ù†Ø´Ø§Ù† Ù…ÛŒâ€ŒØ¯Ù‡Ø¯Ø› Ù‡Ø²ÛŒÙ†Ù‡â€ŒÙ‡Ø§ÛŒ Ù…Ø­Ø±Ù…Ø§Ù†Ù‡ Ùˆ Ù…Ø¹Ø§Ù…Ù„Ø§Øª ØªØ£Ù…ÛŒÙ†â€ŒÚ©Ù†Ù†Ø¯Ù‡ Ø­Ø°Ù Ø´Ø¯Ù‡â€ŒØ§Ù†Ø¯ Ùˆ Ù…Ù…Ú©Ù† Ø§Ø³Øª Ú©Ù„ Ù…Ø§Ù†Ø¯Ù‡ ØµÙ†Ø¯ÙˆÙ‚ Ø±Ø§ ØªÙˆØ¶ÛŒØ­ Ù†Ø¯Ù‡Ø¯. Û±Û°Û° Ø³Ù†Ø¯ Ø§Ø®ÛŒØ± Ù†Ù…Ø§ÛŒØ´ Ø¯Ø§Ø¯Ù‡ Ù…ÛŒâ€ŒØ´ÙˆØ¯.'],
  AR: ['Receivables', 'Ø¯ ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÙˆÙ„Ùˆ Ù¾ÙˆØ±ÙˆÙ†Ù‡', 'Ø­Ø³Ø§Ø¨â€ŒÙ‡Ø§ÛŒ Ø¯Ø±ÛŒØ§ÙØªÙ†ÛŒ'],
  mandatoryApproval: ['Independent approval is required for every request. Pending requests keep their original approval requirements.', 'Ù‡Ø±Ù‡ ØºÙˆÚšØªÙ†Ù‡ Ø®Ù¾Ù„ÙˆØ§Ú© ØªØ§ÛŒÛŒØ¯ ØºÙˆØ§Ú“ÙŠ. Ù¾Ù‡ ØªÙ…Ù‡ ØºÙˆÚšØªÙ†Û Ø®Ù¾Ù„ Ù¾Ø®ÙˆØ§Ù†ÙŠ Ø´Ø±Ø§ÛŒØ· Ø³Ø§ØªÙŠ.', 'Ù‡Ø± Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø¨Ù‡ ØªØ£ÛŒÛŒØ¯ Ù…Ø³ØªÙ‚Ù„ Ù†ÛŒØ§Ø² Ø¯Ø§Ø±Ø¯. Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÙ‡Ø§ÛŒ Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø± Ø´Ø±Ø§ÛŒØ· Ø§ÙˆÙ„ÛŒÙ‡ ØªØ£ÛŒÛŒØ¯ Ø®ÙˆØ¯ Ø±Ø§ Ø­ÙØ¸ Ù…ÛŒâ€ŒÚ©Ù†Ù†Ø¯.'],
  pendingPolicyNotice: ['Policy changes apply to new requests. Existing pending requests retain their approval roles and must be decided independently.', 'Ø¯ Ù¾Ø§Ù„ÛŒØ³Û Ø¨Ø¯Ù„ÙˆÙ† Ù¾Ù‡ Ù†ÙˆÛŒÙˆ ØºÙˆÚšØªÙ†Ùˆ Ù¾Ù„ÙŠ Ú©ÛÚ–ÙŠ. Ù¾Ù‡ ØªÙ…Ù‡ ØºÙˆÚšØªÙ†Û Ø®Ù¾Ù„ ØªØ§ÛŒÛŒØ¯ÙˆÙˆÙ†Ú©ÙŠ Ø³Ø§ØªÙŠ.', 'ØªØºÛŒÛŒØ± Ø³ÛŒØ§Ø³Øª Ø¨Ø±Ø§ÛŒ Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÙ‡Ø§ÛŒ Ø¬Ø¯ÛŒØ¯ Ø§Ø³Øª. Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÙ‡Ø§ÛŒ Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø± Ù†Ù‚Ø´â€ŒÙ‡Ø§ÛŒ ØªØ£ÛŒÛŒØ¯ Ø§ÙˆÙ„ÛŒÙ‡ Ø±Ø§ Ø­ÙØ¸ Ù…ÛŒâ€ŒÚ©Ù†Ù†Ø¯.'],
  incompleteBranchLedger: ['This branch journal excludes entries without verified organizational attribution and is incomplete.', 'Ø¯ Ú…Ø§Ù†Ú«Û Ø¯Ø§ Ú˜ÙˆØ±Ù†Ø§Ù„ Ø¨Û Ù„Ù‡ ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÙŠ Ø³Ø§Ø²Ù…Ø§Ù†ÙŠ ØªÚ“Ø§Ùˆ Ø«Ø¨ØªÙˆÙ†Ù‡ Ù†Ù‡ Ù„Ø±ÙŠ Ø§Ùˆ Ø¨Ø´Ù¾Ú“ Ù†Ù‡ Ø¯ÛŒ.', 'Ø§ÛŒÙ† Ø¯ÙØªØ± Ø´Ø¹Ø¨Ù‡ Ø§Ø³Ù†Ø§Ø¯ Ø¨Ø¯ÙˆÙ† Ø§Ù†ØªØ³Ø§Ø¨ Ø³Ø§Ø²Ù…Ø§Ù†ÛŒ ØªØ£ÛŒÛŒØ¯Ø´Ø¯Ù‡ Ø±Ø§ Ø´Ø§Ù…Ù„ Ù†Ù…ÛŒâ€ŒØ´ÙˆØ¯ Ùˆ Ù†Ø§Ù‚Øµ Ø§Ø³Øª.'],
  defaultFinancePolicy: ['Default finance policy', 'Ø¯ Ù…Ø§Ù„ÙŠ Ú†Ø§Ø±Ùˆ Ø§ØµÙ„ÙŠ ØªÚ«Ù„Ø§Ø±Ù‡', 'Ø³ÛŒØ§Ø³Øª Ù¾ÛŒØ´â€ŒÙØ±Ø¶ Ù…Ø§Ù„ÛŒ'],
  inheritedApprovalPolicy: ['The existing fallback policy is shown. Saving creates an operation-specific policy.', 'Ø§ÙˆØ³Ù†Û Ø§ØµÙ„ÙŠ ØªÚ«Ù„Ø§Ø±Ù‡ ÚšÙˆØ¯Ù„ Ø´ÙˆÛ. Ø®ÙˆÙ†Ø¯ÙŠ Ú©ÙˆÙ„ Ø¯ Ø¯Û Ø¹Ù…Ù„ÛŒØ§ØªÙˆ ÚØ§Ù†Ú«Ú“Û ØªÚ«Ù„Ø§Ø±Ù‡ Ø¬ÙˆÚ“ÙˆÙŠ.', 'Ø³ÛŒØ§Ø³Øª Ù¾ÛŒØ´â€ŒÙØ±Ø¶ ÙØ¹Ù„ÛŒ Ù†Ù…Ø§ÛŒØ´ Ø¯Ø§Ø¯Ù‡ Ø´Ø¯Ù‡ Ø§Ø³Øª. Ø°Ø®ÛŒØ±Ù‡ØŒ Ø³ÛŒØ§Ø³Øª ÙˆÛŒÚ˜Ù‡ Ø§ÛŒÙ† Ø¹Ù…Ù„ÛŒØ§Øª Ø±Ø§ Ø§ÛŒØ¬Ø§Ø¯ Ù…ÛŒâ€ŒÚ©Ù†Ø¯.'],
  STOCK_ADJUSTMENT: ['Stock adjustment', 'Ø¯ Ø²ÛØ±Ù…Û Ø³Ù…ÙˆÙ†', 'ØªØ¹Ø¯ÛŒÙ„ Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  SALE: ['Sales', 'Ù¾Ù„ÙˆØ±Ù†Û', 'ÙØ±ÙˆØ´â€ŒÙ‡Ø§'],
  TRANSFER: ['Inventory transfers', 'Ø¯ Ø²ÛØ±Ù…Û Ù„ÛÚ–Ø¯ÙˆÙ†Ù‡', 'Ø§Ù†ØªÙ‚Ø§Ù„Ø§Øª Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  ALLOCATION: ['Payment allocation', 'Ø¯ Ù¾ÛŒØ³Ùˆ ØªØ®ØµÛŒØµ', 'ØªØ®ØµÛŒØµ Ù¾Ø±Ø¯Ø§Ø®Øª'],
  FX_AFN: ['Currency exchange from AFN', 'Ù„Ù‡ Ø§ÙØºØ§Ù†ÛŒÙˆ Ø¯ Ø§Ø³Ø¹Ø§Ø±Ùˆ ØªØ¨Ø§Ø¯Ù„Ù‡', 'ØªØ¨Ø¯ÛŒÙ„ Ø§Ø±Ø² Ø§Ø² Ø§ÙØºØ§Ù†ÛŒ'],
  FX_USD: ['Currency exchange from USD', 'Ù„Ù‡ Ú‰Ø§Ù„Ø±Ùˆ Ø¯ Ø§Ø³Ø¹Ø§Ø±Ùˆ ØªØ¨Ø§Ø¯Ù„Ù‡', 'ØªØ¨Ø¯ÛŒÙ„ Ø§Ø±Ø² Ø§Ø² Ø¯Ø§Ù„Ø±'],
  createPeriod: ['Create period', 'Ø¯ÙˆØ±Ù‡ Ø¬ÙˆÚ“Ù‡ Ú©Ú“Ø¦', 'Ø§ÛŒØ¬Ø§Ø¯ Ø¯ÙˆØ±Ù‡'],
  requestPeriodClose: ['Request closing', 'Ø¯ ØªÚ“Ù„Ùˆ ØºÙˆÚšØªÙ†Ù‡', 'Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø¨Ø³ØªÙ†'],
  periodClosePending: ['Closing authorization pending', 'Ø¯ ØªÚ“Ù„Ùˆ ØªØ§ÛŒÛŒØ¯ Ù¾Ù‡ ØªÙ…Ù‡', 'Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø± ØªØ£ÛŒÛŒØ¯ Ø¨Ø³ØªÙ†'],
  periodCorrectionPolicy: ['Closed periods are immutable. Corrections require an approved compensating entry in an open period. Reopening and fiscal year carry-forward are blocked until configured.', 'ØªÚ“Ù„Û Ø¯ÙˆØ±Û Ù†Ù‡ Ø¨Ø¯Ù„ÛÚ–ÙŠ. Ø§ØµÙ„Ø§Ø­Ø§Øª Ù¾Ù‡ Ù¾Ø±Ø§Ù†ÛŒØ³ØªÛ Ø¯ÙˆØ±Ù‡ Ú©Û ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÛ Ø¬Ø¨Ø±Ø§Ù†ÙŠ Ø«Ø¨Øª ØªÙ‡ Ø§Ú“ØªÛŒØ§ Ù„Ø±ÙŠ.', 'Ø¯ÙˆØ±Ù‡ Ø¨Ø³ØªÙ‡ Ù‚Ø§Ø¨Ù„ ØªØºÛŒÛŒØ± Ù†ÛŒØ³Øª. Ø§ØµÙ„Ø§Ø­Ø§Øª Ø¨Ù‡ Ø³Ù†Ø¯ Ø¬Ø¨Ø±Ø§Ù†ÛŒ ØªØ£ÛŒÛŒØ¯Ø´Ø¯Ù‡ Ø¯Ø± Ø¯ÙˆØ±Ù‡ Ø¨Ø§Ø² Ù†ÛŒØ§Ø² Ø¯Ø§Ø±Ø¯. Ø¨Ø§Ø²Ú¯Ø´Ø§ÛŒÛŒ Ùˆ Ø§Ù†ØªÙ‚Ø§Ù„ Ø³Ø§Ù„ Ù…Ø§Ù„ÛŒ ØªØ§ ØªÙ†Ø¸ÛŒÙ… Ø³ÛŒØ§Ø³Øª Ù…Ø³Ø¯ÙˆØ¯ Ø§Ø³Øª.'],
  periodStart: ['Start date', 'Ø¯ Ù¾ÛŒÙ„ Ù†ÛÙ¼Ù‡', 'ØªØ§Ø±ÛŒØ® Ø´Ø±ÙˆØ¹'],
  periodEnd: ['End date (exclusive)', 'Ø¯ Ù¾Ø§ÛŒ Ù†ÛÙ¼Ù‡', 'ØªØ§Ø±ÛŒØ® Ù¾Ø§ÛŒØ§Ù† (ØºÛŒØ±Ø´Ø§Ù…Ù„)'],
  BRANCH_MANAGER: [
    'Branch Manager',
    '\u062f \u0685\u0627\u0646\u06ab\u06d2 \u0645\u062f\u06cc\u0631',
    '\u0645\u062f\u06cc\u0631 \u0634\u0639\u0628\u0647',
  ],
  AGENCY: [
    'Agency',
    '\u0627\u0633\u062a\u0627\u0632\u0648\u0644\u06cc',
    '\u0646\u0645\u0627\u06cc\u0646\u062f\u06af\u06cc',
  ],
  edit: ['Edit', 'Ø³Ù…ÙˆÙ†', 'ÙˆÛŒØ±Ø§ÛŒØ´'],
  delete: ['Delete', 'Ú“Ù†Ú«ÙˆÙ„', 'Ø­Ø°Ù'],
  actions: ['Actions', 'Ú©Ú“Ù†Û', 'Ø¹Ù…Ù„ÛŒØ§Øª'],
  deleteConfirm: [
    'Delete this record?',
    'Ø¯Ø§ Ø«Ø¨Øª Ú“Ù†Ú« Ú©Ú“Ø¦ØŸ',
    'Ø§ÛŒÙ† Ù…ÙˆØ±Ø¯ Ø­Ø°Ù Ø´ÙˆØ¯ØŸ',
  ],
  archivedNotice: [
    'Record archived because it has history.',
    'Ø«Ø¨Øª Ø¯ Ù…Ø®ÛŒÙ†Û Ù„Ù‡ Ø§Ù…Ù„Ù‡ Ø¢Ø±Ø´ÛŒÙ Ø´Ùˆ.',
    'Ø¨Ù‡ Ø¯Ù„ÛŒÙ„ Ø¯Ø§Ø´ØªÙ† Ø³Ø§Ø¨Ù‚Ù‡ØŒ Ù…ÙˆØ±Ø¯ Ø¨Ø§ÛŒÚ¯Ø§Ù†ÛŒ Ø´Ø¯.',
  ],
});
Object.assign(translations, {
  openSidebar: ['Open sidebar', 'Ø§Ú“Ø®ÛŒØ²Ù‡ Ù…ÛÙ†Ùˆ Ù¾Ø±Ø§Ù†ÛŒØ³ØªÙ„', 'Ø¨Ø§Ø² Ú©Ø±Ø¯Ù† Ù†ÙˆØ§Ø± Ú©Ù†Ø§Ø±ÛŒ'],
  closeSidebar: ['Close sidebar', 'Ø§Ú“Ø®ÛŒØ²Ù‡ Ù…ÛÙ†Ùˆ ØªÚ“Ù„', 'Ø¨Ø³ØªÙ† Ù†ÙˆØ§Ø± Ú©Ù†Ø§Ø±ÛŒ'],
});
Object.assign(translations, {
  operationsGroup: ['OPERATIONS', 'Ø¹Ù…Ù„ÛŒØ§Øª', 'Ø¹Ù…Ù„ÛŒØ§Øª'],
  inventoryGroup: ['INVENTORY', 'Ø²ÛØ±Ù…Ù‡', 'Ù…ÙˆØ¬ÙˆØ¯ÛŒ'],
  networkProductsGroup: [
    'NETWORKS & PRODUCTS',
    'Ø´Ø¨Ú©Û Ø§Ùˆ Ù…Ø­ØµÙˆÙ„Ø§Øª',
    'Ø´Ø¨Ú©Ù‡â€ŒÙ‡Ø§ Ùˆ Ù…Ø­ØµÙˆÙ„Ø§Øª',
  ],
  contactsGroup: ['CONTACTS', 'Ø§Ú“ÛŒÚ©Û', 'Ù…Ø®Ø§Ø·Ø¨Ø§Ù†'],
  branchesAgenciesGroup: [
    'BRANCHES & AGENCIES',
    'Ú…Ø§Ù†Ú«Û Ø§Ùˆ Ø§Ø³ØªØ§Ø²ÙˆÙ„Û',
    'Ø´Ø¹Ø¨Ø§Øª Ùˆ Ù†Ù…Ø§ÛŒÙ†Ø¯Ú¯ÛŒâ€ŒÙ‡Ø§',
  ],
  accountingFinanceGroup: [
    'ACCOUNTING & FINANCE',
    'Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±ÙŠ Ø§Ùˆ Ù…Ø§Ù„ÙŠ Ú†Ø§Ø±Û',
    'Ø­Ø³Ø§Ø¨Ø¯Ø§Ø±ÛŒ Ùˆ Ø§Ù…ÙˆØ± Ù…Ø§Ù„ÛŒ',
  ],
  humanResourcesGroup: ['HUMAN RESOURCES', 'Ø¨Ø´Ø±ÙŠ Ø³Ø±Ú†ÛŒÙ†Û', 'Ù…Ù†Ø§Ø¨Ø¹ Ø§Ù†Ø³Ø§Ù†ÛŒ'],
  reportsGroup: ['REPORTS', 'Ø±Ø§Ù¾ÙˆØ±ÙˆÙ†Ù‡', 'Ú¯Ø²Ø§Ø±Ø´â€ŒÙ‡Ø§'],
  administrationGroup: ['ADMINISTRATION', 'Ø§Ø¯Ø§Ø±Ù‡', 'Ù…Ø¯ÛŒØ±ÛŒØª'],
  cashBalances: ['Cash & Balances', 'Ù†ØºØ¯Û Ø§Ùˆ Ø¨ÛŒÙ„Ø§Ù†Ø³ÙˆÙ†Ù‡', 'Ù†Ù‚Ø¯ Ùˆ Ù…ÙˆØ¬ÙˆØ¯ÛŒâ€ŒÙ‡Ø§'],
  approvals: ['Approvals', 'ØªØ§ÛŒÛŒØ¯ÙˆÙ†Ù‡', 'ØªØ£ÛŒÛŒØ¯Ù‡Ø§'],
  pendingAccountRegistrations: ['Pending account registrations', 'د حسابونو د ثبت غوښتنې', 'درخواست‌های ثبت حساب'],
  systemSettings: ['System Settings', 'د سیسټم امستنې', 'تنظیمات سیستم'],
  settingsCategories: ['Settings categories', 'د امستنو برخې', 'دسته‌بندی تنظیمات'],
  generalSettings: ['General Settings', 'عمومي امستنې', 'تنظیمات عمومی'],
  localization: ['Localization', 'ځایي‌کول', 'بومی‌سازی'], currencySettings: ['Currency Settings', 'د پیسو امستنې', 'تنظیمات ارز'],
  securitySettings: ['Security Settings', 'امنیتي امستنې', 'تنظیمات امنیتی'], registrationSettings: ['Registration Settings', 'د ثبت امستنې', 'تنظیمات ثبت‌نام'],
  approvalSettings: ['Approval Settings', 'د تایید امستنې', 'تنظیمات تأیید'], notificationSettings: ['Notification Settings', 'د خبرتیا امستنې', 'تنظیمات اعلان‌ها'],
  notifications: ['Notifications', 'خبرتیاوې', 'اعلان‌ها'], notificationPreferences: ['In-app notification preferences', 'د اپ خبرتیاوو غوره‌توبونه', 'ترجیحات اعلان‌های درون‌برنامه‌ای'], notificationInApp: ['In-app notifications', 'د اپ دننه خبرتیاوې', 'اعلان‌های درون‌برنامه‌ای'],
  notificationLowStockLabel: ['Low stock alerts', 'د کم سټاک خبرتیاوې', 'اعلان‌های کمبود موجودی'], notificationPendingApprovalLabel: ['Pending approval alerts', 'د پاتې تایید خبرتیاوې', 'اعلان‌های تأیید در انتظار'], notificationFailedTransactionLabel: ['Failed transaction alerts', 'د ناکامو معاملو خبرتیاوې', 'اعلان‌های تراکنش ناموفق'], notificationReceivableLabel: ['Receivable reminders', 'د ترلاسه کېدونکو پیسو یادونې', 'یادآوری مطالبات'], notificationPayableLabel: ['Payable reminders', 'د ورکړې وړ پیسو یادونې', 'یادآوری بدهی‌ها'], notificationPaymentLabel: ['Payment reminders', 'د تادیې یادونې', 'یادآوری پرداخت'], notificationPaymentUnsupported: ['Unavailable until invoices support due dates.', 'تر هغو نشته چې انوایسونه د ورکړې نېټه ولري.', 'تا زمان پشتیبانی فاکتورها از سررسید در دسترس نیست.'],
  notificationEmpty: ['No matching system events.', 'د اړوند سیسټم پېښې نشته.', 'رویداد سیستمی مرتبطی نیست.'], notificationLoadError: ['Could not load notifications.', 'خبرتیاوې پورته نه شوې.', 'بارگیری اعلان‌ها ممکن نشد.'], notificationSaveError: ['Could not save notification preferences.', 'د خبرتیاوو غوره‌توبونه خوندي نه شول.', 'ذخیره ترجیحات اعلان ممکن نشد.'], notificationLowStock: ['Low stock', 'سټاک کم دی', 'موجودی کم است'], notificationPendingApproval: ['Approval needs review', 'تایید کتنې ته اړتیا لري', 'درخواست نیاز به بررسی دارد'], notificationFailedTransaction: ['Failed transaction', 'معامله ناکامه شوه', 'تراکنش ناموفق'], notificationReceivable: ['Customer payment reminder', 'د پېرودونکي د تادیې یادونه', 'یادآوری پرداخت مشتری'], notificationPayable: ['Supplier payment reminder', 'د عرضه کوونکي د تادیې یادونه', 'یادآوری پرداخت تأمین‌کننده'],
  backupSettings: ['Backup Settings', 'د شاتړ امستنې', 'تنظیمات پشتیبان‌گیری'], appearance: ['Appearance', 'بڼه', 'ظاهر'], systemInformation: ['System Information', 'د سیسټم معلومات', 'اطلاعات سیستم'],
  unavailable: ['Unavailable', 'شتون نه لري', 'در دسترس نیست'], settingsUnavailableNote: ['This section is not implemented yet.', 'دا برخه لا نه ده جوړه شوې.', 'این بخش هنوز پیاده‌سازی نشده است.'],
  companyName: ['Company name', 'د شرکت نوم', 'نام شرکت'], companyEmail: ['Company email', 'د شرکت برېښنالیک', 'ایمیل شرکت'], companyPhone: ['Company phone', 'د شرکت ټیلیفون', 'تلفن شرکت'],
  companyAddress: ['Address', 'پته', 'نشانی'], website: ['Website', 'وېب‌پاڼه', 'وب‌سایت'], companyLogo: ['Company logo', 'د شرکت لوګو', 'لوگوی شرکت'],
  systemName: ['System name', 'د سیسټم نوم', 'نام سیستم'],
  saveSettings: ['Save Changes', 'بدلونونه خوندي کړئ', 'ذخیره تغییرات'],
  resetSettings: ['Reset', 'بېرته راګرځول', 'بازنشانی'],
  unsavedSettingsWarning: ['You have unsaved changes. Leave this settings section?', 'تاسو نه خوندي شوي بدلونونه لرئ. له دې برخې ووځئ؟', 'تغییرات ذخیره‌نشده دارید. از این بخش خارج می‌شوید؟'],
  removeLogo: ['Remove logo', 'لوګو لرې کړئ', 'حذف لوگو'],
  logoHelp: ['PNG, JPEG or WebP, up to 2 MB.', 'PNG، JPEG یا WebP، تر ۲ مېګابایټو پورې.', 'PNG، JPEG یا WebP، تا ۲ مگابایت.'],
  invalidSettingValue: ['Check this setting and try again.', 'دا امستنه وګورئ او بیا هڅه وکړئ.', 'این تنظیم را بررسی کنید و دوباره تلاش کنید.'],
  settingsLoadError: ['Could not load settings.', 'امستنې پورته نه شوې.', 'بارگیری تنظیمات ممکن نشد.'],
  settingsSaveError: ['Could not save changes. Please try again.', 'بدلونونه خوندي نه شول. بیا هڅه وکړئ.', 'ذخیره تغییرات ممکن نشد. دوباره تلاش کنید.'],
  demoSettingsReadOnly: ['Company settings are read-only in demo mode.', 'د شرکت امستنې په ازمایښتي حالت کې یوازې لوستل کېږي.', 'تنظیمات شرکت در حالت نمایشی فقط خواندنی است.'],
  defaultLanguageSetting: ['Default language', 'تلواله ژبه', 'زبان پیش‌فرض'],
  timeZoneSetting: ['Time zone', 'وخت‌سیمه', 'منطقه زمانی'],
  dateFormatSetting: ['Date format', 'د نېټې بڼه', 'قالب تاریخ'],
  timeFormatSetting: ['Time format', 'د وخت بڼه', 'قالب ساعت'],
  numberFormatSetting: ['Number format', 'د شمېرو بڼه', 'قالب اعداد'],
  displayCurrencySetting: ['Preferred display currency', 'د ښودلو غوره اسعار', 'ارز ترجیحی نمایش'],
  currencyDisplaySetting: ['Currency label', 'د اسعارو نښه', 'برچسب ارز'],
  decimalFormatSetting: ['Decimal format', 'اعشاري بڼه', 'قالب اعشار'],
  thousandsSeparatorSetting: ['Thousands separator', 'د زرګونو بېلوونکی', 'جداکننده هزارگان'],
  formatLanguageDefault: ['Follow display language', 'د ښودلو ژبه تعقیب کړئ', 'مطابق زبان نمایش'],
  formatLatin: ['Latin digits (1,234.50)', 'لاتیني شمېرې (1,234.50)', 'ارقام لاتین (1,234.50)'],
  format12Hours: ['12-hour', '۱۲ ساعته', '۱۲ ساعته'],
  format24Hours: ['24-hour', '۲۴ ساعته', '۲۴ ساعته'],
  formatCurrencyCode: ['Currency code', 'د اسعارو کوډ', 'کد ارز'],
  formatCurrencySymbol: ['Currency symbol', 'د اسعارو سمبول', 'نماد ارز'],
  formatFixedDecimals: ['Always show two decimal places', 'تل دوه اعشاري ځایونه وښایئ', 'همیشه دو رقم اعشار نمایش داده شود'],
  formatTrimDecimals: ['Hide trailing zeros', 'وروستي صفرونه پټ کړئ', 'صفرهای پایانی پنهان شود'],
  formatShow: ['Show', 'وښایئ', 'نمایش'],
  formatHide: ['Hide', 'پټ کړئ', 'پنهان'],
  defaultLanguageHelp: ['Applies when no personal language has been selected.', 'کله چې شخصي ژبه نه وي غوره شوې، پلي کېږي.', 'وقتی زبان شخصی انتخاب نشده باشد، اعمال می‌شود.'],
  displayCurrencyHelp: ['The preferred currency appears first in balances that show both currencies. Amounts keep their original currency.', 'په دوه‌اسعاره بیلانسونو کې غوره اسعار لومړی ښودل کېږي. مبلغونه خپل اصلي اسعار ساتي.', 'در موجودی‌های دو ارزی، ارز ترجیحی اول نمایش داده می‌شود. مبالغ با ارز اصلی‌شان باقی می‌مانند.'],
  passwordMinimumSetting: ['Minimum password length', 'د پاسورډ لږ تر لږه اوږدوالی', 'حداقل طول رمز عبور'],
  passwordPolicyRange: ['Use a password between {min} and 256 characters.', 'پاسورډ باید له {min} څخه تر ۲۵۶ تورو پورې وي.', 'رمز عبور باید بین {min} تا ۲۵۶ نویسه باشد.'],
  sessionTimeoutSetting: ['Maximum session age (minutes)', 'د ناستې اعظمي موده (دقیقې)', 'حداکثر مدت نشست (دقیقه)'],
  loginLimitSetting: ['Sign-in attempts per account and IP per minute', 'په دقیقه کې د حساب او IP د ننوتلو هڅې', 'تلاش ورود در دقیقه برای هر حساب و IP'],
  securitySettingsHelp: ['Administrators always verify with Email OTP. You can require Email OTP for all other users here. Sensitive settings changes also require your current password.', 'مدیران تل د برېښنالیک کوډ تاییدوي. دلته کولای شئ د ټولو نورو کاروونکو لپاره هم دا کوډ اړین کړئ. د حساسو امستنو بدلون اوسنی پاسورډ هم غواړي.', 'مدیران همیشه با کد ایمیل تأیید می‌شوند. در این بخش می‌توانید کد ایمیل را برای همه کاربران دیگر نیز الزامی کنید. تغییر تنظیمات حساس به رمز فعلی هم نیاز دارد.'],
  settingsReauthTitle: ['Confirm your identity', 'خپل هویت تایید کړئ', 'هویت خود را تأیید کنید'],
  settingsReauthFailed: ['Check your password and verification code, then try again.', 'خپل پاسورډ او تایید کوډ وګورئ او بیا هڅه وکړئ.', 'رمز عبور و کد تأیید را بررسی کنید و دوباره تلاش کنید.'],
  accountSecurityLink: ['Open account security', 'د حساب امنیت پرانیزئ', 'باز کردن امنیت حساب'],
  publicRegistrationSetting: ['Public registration', 'عامه نوم‌لیکنه', 'ثبت‌نام عمومی'],
  registrationApprovalSetting: ['Require administrator approval', 'د مدیر تایید اړین کړئ', 'تأیید مدیر الزامی باشد'],
  registrationOpen: ['Public registration is open.', 'عامه نوم‌لیکنه خلاصه ده.', 'ثبت‌نام عمومی باز است.'],
  registrationClosed: ['Public registration is closed.', 'عامه نوم‌لیکنه تړلې ده.', 'ثبت‌نام عمومی بسته است.'],
  registrationApprovalOn: ['New registrations require administrator approval.', 'نوې نوم‌لیکنې د مدیر تایید غواړي.', 'ثبت‌نام‌های جدید به تأیید مدیر نیاز دارند.'],
  registrationApprovalOff: ['New registrations are activated automatically.', 'نوې نوم‌لیکنې په اتومات ډول فعالېږي.', 'ثبت‌نام‌های جدید خودکار فعال می‌شوند.'],
  registrationEnvironmentOverride: ['Server settings enforce one or more registration restrictions.', 'د سرور امستنې د نوم‌لیکنې محدودیتونه پلي کوي.', 'تنظیمات سرور محدودیت‌های ثبت‌نام را اعمال می‌کند.'],
  commissions: ['Commissions', 'Ú©Ù…ÛØ³ÛŒÙˆÙ†ÙˆÙ†Ù‡', 'Ú©Ù…ÛŒØ³ÛŒÙˆÙ†â€ŒÙ‡Ø§'],
  receivablesNav: ['Receivables', 'ØªØ±Ù„Ø§Ø³Ù‡ Ú©ÛØ¯ÙˆÙ†Ú©ÙŠ', 'Ø­Ø³Ø§Ø¨â€ŒÙ‡Ø§ÛŒ Ø¯Ø±ÛŒØ§ÙØªÙ†ÛŒ'],
  reportsNav: ['Reports', 'Ø±Ø§Ù¾ÙˆØ±ÙˆÙ†Ù‡', 'Ú¯Ø²Ø§Ø±Ø´â€ŒÙ‡Ø§'],
  databaseBackups: ['Database backups', 'د ډیټابېس بیک‌اپونه', 'نسخه‌های پشتیبان پایگاه داده'],
  backups: ['Database backups', 'د ډیټابېس بیک‌اپونه', 'نسخه‌های پشتیبان پایگاه داده'],
  size: ['Size', 'اندازه', 'اندازه'],
  createBackup: ['Create backup', 'بیک‌اپ جوړول', 'ساخت نسخه پشتیبان'],
  creatingBackup: ['Creating backup…', 'بیک‌اپ جوړېږي…', 'در حال ساخت نسخه پشتیبان…'],
  downloadBackup: ['Download', 'ډاونلوډ', 'دانلود'],
  backupCreated: ['Database backup created.', 'د ډیټابېس بیک‌اپ جوړ شو.', 'نسخه پشتیبان پایگاه داده ساخته شد.'],
  noBackups: ['No database backups yet.', 'تر اوسه د ډیټابېس بیک‌اپ نشته.', 'هنوز نسخه پشتیبانی ساخته نشده است.'],
  backupContents: ['Each file contains the complete database schema and records.', 'هر فایل د ډیټابېس بشپړ جوړښت او ریکارډونه لري.', 'هر فایل شامل ساختار و رکوردهای کامل پایگاه داده است.'],
  themeSetting: ['Theme', 'رنګیزه بڼه', 'پوسته'], lightTheme: ['Light', 'روښانه', 'روشن'], darkTheme: ['Dark', 'تیاره', 'تیره'], systemTheme: ['System', 'سیسټم', 'سیستم'],
  sidebarSetting: ['Default sidebar', 'د غاړې پټه', 'نوار کناری پیش‌فرض'], sidebarExpanded: ['Expanded', 'پراخه', 'باز'], sidebarCollapsed: ['Collapsed', 'راټوله', 'بسته'], personalAppearanceHelp: ['These preferences are saved on this device for your account.', 'دا غوره‌توبونه په همدې وسیله کې ستاسو د حساب لپاره خوندي کېږي.', 'این ترجیحات روی همین دستگاه برای حساب شما ذخیره می‌شوند.'], brandingPreferencesHelp: ['Company name and logo are managed in General Settings.', 'د شرکت نوم او لوګو په عمومي امستنو کې اداره کېږي.', 'نام و نشان شرکت در تنظیمات عمومی مدیریت می‌شود.'],
  applicationVersion: ['Application version', 'د اپلېکېشن نسخه', 'نسخه برنامه'], environmentType: ['Environment', 'چاپېریال', 'محیط'], backendHealth: ['Backend health', 'د شاتني سیستم روغتیا', 'سلامت بخش پشتی'], databaseConnectivity: ['Database connectivity', 'ډیټابېس نښلون', 'اتصال پایگاه داده'], lastSettingsUpdate: ['Last settings update', 'د امستنو وروستی بدلون', 'آخرین تغییر تنظیمات'], automaticScheduling: ['Automatic backups', 'اتومات بیک‌اپونه', 'پشتیبان‌گیری خودکار'], backupCapability: ['Backup capability', 'د بیک‌اپ وړتیا', 'قابلیت پشتیبان‌گیری'], isolatedRestoreCapability: ['Isolated restore', 'جلا بیا رغونه', 'بازیابی جداگانه'], rtlCapability: ['Pashto and Dari RTL', 'پښتو او دري RTL', 'راست‌چین پشتو و دری'], supported: ['Supported', 'ملاتړ کېږي', 'پشتیبانی می‌شود'], notSupported: ['Not supported', 'ملاتړ نه کېږي', 'پشتیبانی نمی‌شود'], disabledInDemo: ['Disabled in hosted demo', 'په کوربه ډیمو کې بند دی', 'در نسخه نمایشی میزبانی‌شده غیرفعال است'], 'hosted-demo': ['Hosted demo', 'کوربه ډیمو', 'نسخه نمایشی میزبانی‌شده'], production: ['Production', 'تولیدي', 'عملیاتی'], development: ['Development', 'پراختیا', 'توسعه'], test: ['Test', 'ازموینه', 'آزمایش'], healthy: ['Healthy', 'روغ', 'سالم'], connected: ['Connected', 'نښتی', 'متصل'], notAvailable: ['Not available', 'شتون نه لري', 'موجود نیست'], systemInfoUnavailable: ['System information is unavailable.', 'د سیسټم معلومات نشته.', 'اطلاعات سیستم در دسترس نیست.'],
  lastSuccessfulBackup: ['Last successful backup', 'وروستی بریالی بیک‌اپ', 'آخرین پشتیبان موفق'], restoreBackup: ['Restore to a new database', 'نوې ډیټابېس ته بیا رغول', 'بازیابی در پایگاه داده جدید'], restoreWarning: ['This creates a separate database and does not replace the active database.', 'دا جلا ډیټابېس جوړوي او فعلي ډیټابېس نه بدلوي.', 'این کار پایگاه داده جداگانه می‌سازد و پایگاه فعال را جایگزین نمی‌کند.'], restoreConfirmation: ['Type RESTORE TO NEW DATABASE', 'RESTORE TO NEW DATABASE ولیکئ', 'عبارت RESTORE TO NEW DATABASE را وارد کنید'], restoreComplete: ['Backup restored to a new database:', 'بیک‌اپ نوې ډیټابېس ته بیا ورغول شو:', 'نسخه پشتیبان در پایگاه داده جدید بازیابی شد:'],
  automaticSchedulingUnavailable: ['Automatic backups are not configured because this deployment has no supported scheduler.', 'اتومات بیک‌اپونه نه دي تنظیم شوي، ځکه دا چاپېریال ملاتړ شوی مهالوېش‌کوونکی نه لري.', 'پشتیبان‌گیری خودکار تنظیم نشده چون زمان‌بند پشتیبانی‌شده‌ای در این محیط وجود ندارد.'],
  salariesNav: ['Salaries', 'Ù…Ø¹Ø§Ø´ÙˆÙ†Ù‡', 'Ù…Ø¹Ø§Ø´â€ŒÙ‡Ø§'],
  reconciliationNav: ['Reconciliation', 'Ù¾Ø®Ù„Ø§ÙŠÙ†Ù‡', 'ØªØ·Ø¨ÛŒÙ‚'],
  finance: ['Cash & Balances', 'Ù†ØºØ¯Û Ø§Ùˆ Ø¨ÛŒÙ„Ø§Ù†Ø³ÙˆÙ†Ù‡', 'Ù†Ù‚Ø¯ Ùˆ Ù…ÙˆØ¬ÙˆØ¯ÛŒâ€ŒÙ‡Ø§'],
  journals: ['Journal Entries', 'Ø¯ Ø¯ÙØªØ± Ø«Ø¨ØªÙˆÙ†Ù‡', 'Ø§Ø³Ù†Ø§Ø¯ Ø±ÙˆØ²Ù†Ø§Ù…Ù‡'],
  audit: ['Audit Logs', 'Ø¯ Ù¾Ù„Ù¼Ù†Û Ø«Ø¨ØªÙˆÙ†Ù‡', 'Ú¯Ø²Ø§Ø±Ø´â€ŒÙ‡Ø§ÛŒ Ø­Ø³Ø§Ø¨Ø±Ø³ÛŒ'],
});
Object.assign(translations, {
  approvalHistory: ['Approval requests', 'Ø¯ ØªØ§ÛŒÛŒØ¯ ØºÙˆÚšØªÙ†Û', 'Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÙ‡Ø§ÛŒ ØªØ£ÛŒÛŒØ¯'],
  approvalStatus: ['Status filter', 'Ø¯ Ø­Ø§Ù„Øª Ú†Ø§Ú¼', 'ÙÛŒÙ„ØªØ± ÙˆØ¶Ø¹ÛŒØª'],
  ALL: ['All statuses', 'Ù¼ÙˆÙ„ Ø­Ø§Ù„ØªÙˆÙ†Ù‡', 'Ù‡Ù…Ù‡ ÙˆØ¶Ø¹ÛŒØªâ€ŒÙ‡Ø§'],
  requester: ['Requester', 'ØºÙˆÚšØªÙˆÙ†Ú©ÛŒ', 'Ø¯Ø±Ø®ÙˆØ§Ø³Øªâ€ŒÚ©Ù†Ù†Ø¯Ù‡'],
  approver: ['Approver', 'ØªØ§ÛŒÛŒØ¯ÙˆÙˆÙ†Ú©ÛŒ', 'ØªØ£ÛŒÛŒØ¯Ú©Ù†Ù†Ø¯Ù‡'],
  originalTransaction: ['Original transaction', 'Ø§ØµÙ„ÙŠ Ù…Ø¹Ø§Ù…Ù„Ù‡', 'Ù…Ø¹Ø§Ù…Ù„Ù‡ Ø§ØµÙ„ÛŒ'],
  reversalTransaction: [
    'Reversal transaction',
    'Ø¯ Ù…Ø¹Ú©ÙˆØ³Û Ù…Ø¹Ø§Ù…Ù„Û',
    'Ù…Ø¹Ø§Ù…Ù„Ù‡ Ø¨Ø±Ú¯Ø´ØªÛŒ',
  ],
  PENDING: ['Pending', 'Ù¾Ù‡ ØªÙ…Ù‡', 'Ø¯Ø± Ø§Ù†ØªØ¸Ø§Ø±'],
  APPROVED: ['Approved', 'ØªØ§ÛŒÛŒØ¯ Ø´ÙˆÛŒ', 'ØªØ£ÛŒÛŒØ¯ Ø´Ø¯Ù‡'],
  REJECTED: ['Rejected', 'Ø±Ø¯ Ø´ÙˆÛŒ', 'Ø±Ø¯ Ø´Ø¯Ù‡'],
  transactions: ['Transactions', 'معاملې', 'تراکنش‌ها'],
  commissionContracts: ['Contracts', 'تړونونه', 'قراردادها'],
  CANCELLED: ['Cancelled', 'Ù„ØºÙˆÙ‡ Ø´ÙˆÛŒ', 'Ù„ØºÙˆØ´Ø¯Ù‡'],
  reversed: ['Reversed', 'Ù…Ø¹Ú©ÙˆØ³ Ø´ÙˆÛŒ', 'Ø¨Ø±Ú¯Ø´Øªâ€ŒØ®ÙˆØ±Ø¯Ù‡'],
});
const mobileSidebarQuery = '(max-width: 720px)';
const groups = [
  [
    'operationsGroup',
    [
      { id: 'sales', page: 'sales', icon: 'sales' },
      { id: 'purchases', page: 'purchases', icon: 'purchases' },
      {
        id: 'approvals',
        page: 'finance',
        action: 'approvals',
        icon: 'approvals',
      },
    ],
  ],
  [
    'inventoryGroup',
    [
      { id: 'stocks', page: 'stocks', icon: 'stocks' },
      { id: 'transfers', page: 'transfers', icon: 'transfers' },
      { id: 'stock-adjustments', page: 'stock-adjustments', icon: 'stocks' },
      { id: 'movements', page: 'movements', icon: 'movements' },
      {
        id: 'reconciliation',
        page: 'reconciliation',
        label: 'reconciliationNav',
        icon: 'reconciliation',
      },
    ],
  ],
  [
    'networkProductsGroup',
    [
      { id: 'networks', page: 'networks', icon: 'networks' },
      { id: 'sims', page: 'sims', icon: 'sims' },
      { id: 'packages', page: 'packages', icon: 'packages' },
    ],
  ],
  [
    'contactsGroup',
    [
      { id: 'customers', page: 'customers', icon: 'customers' },
      { id: 'suppliers', page: 'suppliers', icon: 'suppliers' },
    ],
  ],
  [
    'branchesAgenciesGroup',
    [
      { id: 'branches', page: 'branches', icon: 'branches' },
      { id: 'agencies', page: 'agencies', icon: 'agencies' },
    ],
  ],
  [
    'accountingFinanceGroup',
    [
      {
        id: 'finance',
        page: 'finance',
        label: 'cashBalances',
        icon: 'finance',
      },
      {
        id: 'receivables',
        label: 'receivablesNav',
        page: 'statements',
        icon: 'balances',
      },
      { id: 'expenses', page: 'finance', filter: 'EXPENSE', icon: 'expense' },
      {
        id: 'commissions',
        page: 'finance',
        action: 'commissions',
        icon: 'commissions',
      },
      {
        id: 'foreignExchange',
        page: 'finance',
        action: 'foreignExchange',
        icon: 'exchange',
      },
      { id: 'journals', page: 'journals', icon: 'journals' },
      { id: 'balances', page: 'balances', icon: 'balances' },
      {
        id: 'accountingPeriods',
        page: 'finance',
        action: 'periods',
        icon: 'periods',
      },
    ],
  ],
  [
    'humanResourcesGroup',
    [
      { id: 'employees', page: 'employees', icon: 'employees' },
      {
        id: 'salary',
        label: 'salariesNav',
        page: 'finance',
        filter: 'SALARY_PAYMENT',
        icon: 'salary',
      },
    ],
  ],
  ['reportsGroup', [{ id: 'reportsNav', page: 'reports', icon: 'reports' }]],
  [
    'administrationGroup',
    [
      { id: 'systemSettings', page: 'system-settings', icon: 'settings' },
      { id: 'users', page: 'users', icon: 'users' },
      { id: 'audit', page: 'audit', icon: 'audit' },
      ...(!demoMode ? [{ id: 'backups', page: 'backups', label: 'databaseBackups', icon: 'download' }] : []),
      { id: 'approval-settings', page: 'approval-settings', icon: 'approvals' },
      { id: 'legacy-ledger-reconciliation', page: 'legacy-ledger-reconciliation', icon: 'reconciliation' },
    ],
  ],
];
const financeKinds = [
  'CAPITAL',
  'DRAW',
  'EXPENSE',
  'COMMISSION',
  'COMMISSION_PAYOUT',
  'CUSTOMER_PAYMENT',
  'SUPPLIER_PAYMENT',
  'CUSTOMER_ADVANCE',
  'SUPPLIER_ADVANCE',
  'SALARY_ACCRUAL',
  'SALARY_PAYMENT',
  'EMPLOYEE_ADVANCE',
];
const roles = [
  'ADMIN',
  'MANAGER',
  'ACCOUNTANT',
  'SALES',
  'PURCHASE',
  'AUDITOR',
  'BRANCH_MANAGER',
  'AGENCY',
];
const allowed = (role, p, user) => {
  if (role === 'ADMIN') return true;
  if (user?.permissionsConfigured)
    return p === 'dashboard' || p === 'profile' || user.permissions?.includes(p) || false;
  return p === 'dashboard' ||
  p === 'profile' ||
  (role === 'BRANCH_MANAGER' &&
    [
      'branches',
      'agencies',
      'networks',
      'sims',
      'packages',
      'stocks',
      'stock-adjustments',
      'sales',
      'purchases',
      'transfers',
      'movements',
      'customers',
      'suppliers',
      'statements',
      'journals',
      'balances',
      'reports',
    ].includes(p)) ||
  (role === 'AGENCY' &&
    [
      'agencies',
      'networks',
      'sims',
      'packages',
      'stocks',
      'stock-adjustments',
      'sales',
      'movements',
      'customers',
      'statements',
    ].includes(p)) ||
  (role === 'MANAGER' && p !== 'users') ||
  (role === 'AUDITOR' && p !== 'users') ||
  (role === 'ACCOUNTANT' &&
    [
      'finance',
      'employees',
      'journals',
      'balances',
      'reports',
      'reconciliation',
      'customers',
      'suppliers',
      'statements',
    ].includes(p)) ||
  (role === 'SALES' &&
    ['customers', 'sales', 'stocks', 'networks', 'sims', 'packages'].includes(
      p,
    )) ||
  (role === 'PURCHASE' &&
    ['suppliers', 'purchases', 'stocks', 'networks', 'sims'].includes(p));
};
const approvalRoles = ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'];
const permissionKeyForItem = (item) =>
  item.action === 'approvals'
    ? 'approvals'
    : item.action === 'commissions'
      ? 'commissions'
      : item.action === 'foreignExchange'
        ? 'foreignExchange'
        : item.action === 'periods'
          ? 'accountingPeriods'
          : item.page === 'finance'
            ? 'finance'
            : item.page;
const canNavigate = (role, item, user) => {
  if (role === 'ADMIN') return true;
  if (item.page === 'system-settings') return false;
  if (item.page === 'backups') return false;
  if (user?.permissionsConfigured)
    return user.permissions?.includes(permissionKeyForItem(item)) ?? false;
  if (item.page === 'legacy-ledger-reconciliation') return ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(role);
  if (item.page === 'approval-settings') return role === 'ADMIN';
  if (item.action === 'approvals') return approvalRoles.includes(role);
  if (['commissions', 'foreignExchange', 'periods'].includes(item.action))
    return (
      approvalRoles.includes(role) &&
      (item.action !== 'periods' || role !== 'AUDITOR')
    );
  if (item.page) return allowed(role, item.page);
  return false;
};
const defaultPermissionsForRole = (role) => [
  ...new Set(groups.flatMap(([, items]) =>
    items.filter((item) => canNavigate(role, item)).map(permissionKeyForItem),
  )),
].filter((permission) => permission !== 'backups');
const readSidebarGroups = () => {
  try {
    const value = JSON.parse(
      localStorage.getItem('m2u.sidebar.groups') || '{}',
    );
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};
  } catch {
    return {};
  }
};
const writable = (role, p) =>
  role === 'ADMIN' ||
  (role === 'BRANCH_MANAGER' &&
    ['sales', 'purchases', 'customers'].includes(p)) ||
  (role === 'AGENCY' && ['sales', 'customers'].includes(p)) ||
  (role === 'MANAGER' && !['users', 'reconciliation'].includes(p)) ||
  (role === 'ACCOUNTANT' && ['finance', 'employees'].includes(p)) ||
  (role === 'SALES' && ['sales', 'customers'].includes(p)) ||
  (role === 'PURCHASE' && ['purchases', 'suppliers'].includes(p));
const relation = {
  networkId: 'networks',
  branchId: 'branches',
  parentId: 'agencies',
  agencyId: 'agencies',
  employeeId: 'employees',
  simId: 'sims',
  supplierId: 'suppliers',
  stockId: 'stocks',
  customerId: 'customers',
  sourceId: 'stocks',
  destinationId: 'stocks',
};
const amounts = new Set([
  'amount',
  'price',
  'cost',
  'paid',
  'available',
  'reserved',
  'expectedAvailable',
  'expectedReserved',
  'value',
  'creditLimit',
  'lowStock',
  'salary',
  'debit',
  'credit',
  'balance',
  'revenue',
  'expenses',
  'commission',
  'profit',
]);
const isValidPhone = (value, required = false) => {
  const phone = String(value ?? '').trim();
  if (!phone) return !required;
  const digits = phone.replace(/\D/g, '');
  return /^\+?[0-9](?:[0-9\s().-]*[0-9])?$/.test(phone) && digits.length >= 7 && digits.length <= 15;
};
const formatFileSize = (bytes) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = Number(bytes ?? 0), unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return `${size.toFixed(unit ? 1 : 0)} ${units[unit]}`;
};
const columns = {
  branches: ['name', 'code', 'province', 'district', 'active'],
  networks: ['name', 'code', 'available', 'lowStock', 'active'],
  sims: ['number', 'networkId', 'active'],
  packages: ['name', 'networkId', 'price', 'validity', 'dataAllowance'],
  suppliers: ['name', 'phone', 'active'],
  customers: ['name', 'phone', 'creditLimit', 'branchId', 'agencyId', 'active'],
  agencies: ['name', 'code', 'phone', 'branchId', 'parentId', 'active'],
  stocks: [
    'code',
    'simId',
    'branchId',
    'agencyId',
    'available',
    'reserved',
    'value',
    'active',
  ],
  purchases: [
    'reference',
    'supplierId',
    'stockId',
    'amount',
    'cost',
    'paid',
    'createdAt',
  ],
  sales: [
    'reference',
    'customerId',
    'destination',
    'kind',
    'amount',
    'price',
    'paid',
    'status',
    'createdAt',
  ],
  transfers: [
    'reference',
    'sourceId',
    'destinationId',
    'amount',
    'cost',
    'createdAt',
  ],
  movements: ['reference', 'stockId', 'kind', 'amount', 'createdAt'],
  finance: [
    'reference',
    'kind',
    'currency',
    'amount',
    'partyId',
    'note',
    'createdAt',
  ],
  employees: ['name', 'phone', 'salary', 'active'],
  journals: ['reference', 'kind', 'currency', 'entries', 'createdAt'],
  balances: ['currency', 'account', 'debit', 'credit', 'balance'],
  reconciliation: [
    'code',
    'available',
    'expectedAvailable',
    'reserved',
    'expectedReserved',
  ],
  reports: [
    'currency',
    'revenue',
    'cost',
    'expenses',
    'commission',
    'salary',
    'profit',
  ],
  users: [
    'name',
    'email',
    'role',
    'branchId',
    'agencyId',
    'employeeId',
    'active',
    'createdAt',
  ],
  audit: ['actorId', 'action', 'reference', 'createdAt'],
};
export default function App() {
  const { language, format, applyDisplayPreferences } = useLanguage();
  const { amount: formatMoney, date: formatDate, dateTime: formatDateTime, currency: formatCurrency, currencyLabel } = format;
  const t = (k) =>
    repairMojibake(Object.hasOwn(translations, k)
      ? translations[k][language === 'ps-AF' ? 1 : language === 'fa-AF' ? 2 : 0]
      : String(k).startsWith('error') ? errorText({ key: k }, language) : k);
  useEffect(() => {
    let nextValidationId = 0;
    const clearValidation = (event) => {
      const field = event.target;
      if (!(field instanceof HTMLElement) || !field.matches('input, select, textarea')) return;
      if (!field.validity?.valid) return;
      field.removeAttribute('data-validation-error');
      field.removeAttribute('aria-invalid');
      const id = field.getAttribute('aria-describedby');
      const error = id ? document.getElementById(id) : null;
      if (error?.dataset.validationMessage === 'true') {
        error.remove();
        field.removeAttribute('aria-describedby');
      }
    };
    const showValidation = (event) => {
      const field = event.target;
      if (!(field instanceof HTMLElement) || !field.matches('input, select, textarea') || !field.form) return;
      event.preventDefault();
      const validity = field.validity;
      const message = validity.valueMissing ? t('requiredField')
        : validity.typeMismatch && field.type === 'email' ? t('invalidEmailField')
          : validity.patternMismatch && ['phone', 'destination'].includes(field.name) ? t('invalidPhoneField')
            : field.type === 'number' || field.inputMode === 'decimal' ? t('invalidAmountField')
              : errorText({ key: 'errorInvalid' }, language);
      let id = field.getAttribute('aria-describedby');
      let error = id ? document.getElementById(id) : null;
      if (!error?.dataset.validationMessage) {
        id = `native-validation-${++nextValidationId}`;
        error = document.createElement('small');
        error.id = id;
        error.dataset.validationMessage = 'true';
        error.className = 'field-error';
        error.setAttribute('role', 'alert');
        field.closest('label')?.appendChild(error);
        field.setAttribute('aria-describedby', id);
      }
      error.textContent = message;
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('data-validation-error', 'true');
    };
    document.addEventListener('invalid', showValidation, true);
    document.addEventListener('input', clearValidation, true);
    document.addEventListener('change', clearValidation, true);
    return () => {
      document.removeEventListener('invalid', showValidation, true);
      document.removeEventListener('input', clearValidation, true);
      document.removeEventListener('change', clearValidation, true);
    };
  }, [language]);
  const [health, setHealth] = useState(null),
    [detail, setDetail] = useState(null),
    [navQuery, setNavQuery] = useState(''),
    [navOpen, setNavOpen] = useState(false),
    [closed, setClosed] = useState(readSidebarGroups);
  const requestId = useRef(0);
  const loadTimer = useRef(null);
  const formRequestId = useRef(0);
  const quickRef = useRef(null);
  const navSearchRef = useRef(null);
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [filter, setFilter] = useState(''),
    [agencySelected, setAgencySelected] = useState(''),
    [networkFilter, setNetworkFilter] = useState('');
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState({ field: '', order: 'asc' });
  const [appliedDates, setAppliedDates] = useState({ from: '', to: '' });
  const [dashboardPeriod, setDashboardPeriod] = useState('all');
  const [dashboardBranch, setDashboardBranch] = useState('');
  const [dashboardBranches, setDashboardBranches] = useState([]);
  const [notice, setNotice] = useState('');
  const [security, setSecurity] = useState(null);
  const [emailOtpMeta, setEmailOtpMeta] = useState(null);
  const [emailOtpCountdown, setEmailOtpCountdown] = useState({ expires: 0, resend: 0 });
  const [profileDraft, setProfileDraft] = useState({ name: '', email: '' });
  const [legacy, setLegacy] = useState(null);
  const [approvalPanel, setApprovalPanel] = useState(null);
  const [settingsSection, setSettingsSection] = useState('general');
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [branding, setBranding] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${base}/branding`, { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (result && !controller.signal.aborted) setBranding((current) => current ?? result); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!emailOtpMeta) { setEmailOtpCountdown({ expires: 0, resend: 0 }); return undefined; }
    const tick = () => setEmailOtpCountdown({
      expires: Math.max(0, Math.ceil((Date.parse(emailOtpMeta.expiresAt) - Date.now()) / 1000)),
      resend: Math.max(0, Math.ceil((Date.parse(emailOtpMeta.resendAt) - Date.now()) / 1000)),
    });
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [emailOtpMeta]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(null);
  const [approvalStatusFilter, setApprovalStatusFilter] = useState('PENDING');
  const [approvalSearch, setApprovalSearch] = useState('');
  const [approvalPage, setApprovalPage] = useState(1);
  const [approvalPolicyKind, setApprovalPolicyKind] = useState('FINANCE');
  const [approvalPolicyCurrency, setApprovalPolicyCurrency] = useState('AFN');
  const [commissionPanel, setCommissionPanel] = useState(null);
  const [commissionTab, setCommissionTab] = useState('transactions');
  const [commissionSearch, setCommissionSearch] = useState('');
  const [commissionPage, setCommissionPage] = useState(1);
  const [allocationPanel, setAllocationPanel] = useState(null);
  const [fxPanel, setFxPanel] = useState(null);
  const [fxBranch, setFxBranch] = useState('');
  const [periodPanel, setPeriodPanel] = useState(null);
  const [allocationInvoiceId, setAllocationInvoiceId] = useState('');
  const [allocationMethod, setAllocationMethod] = useState('CASH');
  const [commissionTargetType, setCommissionTargetType] = useState('NETWORK');
  const [statementDetail, setStatementDetail] = useState(null);
  const [agencyStatementChoices, setAgencyStatementChoices] = useState(null);
  const [agencyStatement, setAgencyStatement] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const saving = useRef(false);
  const confirmationDialog = useRef(null);
  const transactionModal = useRef(null);
  const transactionOpener = useRef(null);
  const transactionInitial = useRef('');
  const transactionWasOpen = useRef(false);
  const closeTransactionModalRef = useRef(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [dark, setDark] = useState(
    () => localStorage.getItem('m2u.theme') === 'dark',
  );
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('m2u.theme.mode') || (localStorage.getItem('m2u.theme') === 'dark' ? 'dark' : 'light'));
  const [token, setToken] = useState(''),
    [user, setUser] = useState(null),
    [emailOtpChallenge, setEmailOtpChallenge] = useState(''),
    [page, setPage] = useState('dashboard'),
    [data, setData] = useState(null),
    [backupRows, setBackupRows] = useState([]),
    [selectedRestore, setSelectedRestore] = useState(''),
    [restorePhrase, setRestorePhrase] = useState(''),
    [restorePassword, setRestorePassword] = useState(''),
    [restoreResult, setRestoreResult] = useState(''),
    [number, setNumber] = useState(1),
    [error, setError] = useState(''),
    [fieldErrors, setFieldErrors] = useState({}),
    [busy, setBusy] = useState(false),
    [confirming, setConfirming] = useState(false),
    [form, setForm] = useState(null),
    [lookups, setLookups] = useState({}),
    [query, setQuery] = useState(''),
    [collapsed, setCollapsed] = useState(
      () => localStorage.getItem('m2u.sidebar.compact') === 'true',
    );
  const [registering, setRegistering] = useState(false);
  const [registrationMessage, setRegistrationMessage] = useState('');
  const [registrationError, setRegistrationError] = useState('');
  const [registrationPassword, setRegistrationPassword] = useState('');
  const [registrationAvailability, setRegistrationAvailability] = useState(null);
  const registrationSubmitting = useRef(false);
  const registrationMinLength = registrationAvailability?.passwordMinLength ?? 12;
  useEffect(() => {
    if (token || !registrationAllowedByBuild) return;
    const controller = new AbortController();
    fetch(`${base}/registration-status`, { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((status) => { if (!controller.signal.aborted) setRegistrationAvailability(status); })
      .catch(() => { if (!controller.signal.aborted) setRegistrationAvailability(null); });
    return () => controller.abort();
  }, [token]);
  async function submitRegistration(e) {
    e.preventDefault();
    if (registrationSubmitting.current) return;
    const registrationForm = e.currentTarget;
    setRegistrationError('');
    setRegistrationMessage('');
    const values = new FormData(e.currentTarget);
    const password = String(values.get('password') || '');
    if (password.length < registrationMinLength || password.length > 256) {
      setRegistrationError('passwordPolicy');
      return;
    }
    if (password !== values.get('confirmPassword')) {
      setRegistrationError('passwordsMismatch');
      return;
    }
    registrationSubmitting.current = true;
    setBusy(true);
    try {
      const result = await call('register', { name: values.get('name'), email: values.get('email'), phone: values.get('phone'), password, confirmPassword: values.get('confirmPassword') });
      setRegistrationMessage(result.code === 'REGISTRATION_PENDING' ? 'registrationPending' : 'registrationApproved');
      registrationForm.reset();
      setRegistrationPassword('');
    } catch (error) {
      setRegistrationError(errorKey(error));
    } finally {
      registrationSubmitting.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const onInstall = (e) => setInstallPrompt(e.detail);
    window.addEventListener('afghan-power-install-prompt', onInstall);
    return () =>
      window.removeEventListener('afghan-power-install-prompt', onInstall);
  }, []);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark = themeMode === 'system' ? media.matches : themeMode === 'dark';
      setDark(isDark);
      document.documentElement.classList.toggle('dark', isDark);
      localStorage.setItem('m2u.theme', isDark ? 'dark' : 'light');
    };
    apply();
    if (themeMode !== 'system') return undefined;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themeMode]);
  useEffect(() => { localStorage.setItem('m2u.theme.mode', themeMode); }, [themeMode]);
  useEffect(() => {
    localStorage.setItem('m2u.sidebar.groups', JSON.stringify(closed));
  }, [closed]);
  useEffect(() => {
    if (page === 'profile' && user)
      setProfileDraft({ name: user.name, email: user.email });
  }, [page, user]);
  useEffect(() => {
    localStorage.setItem('m2u.sidebar.compact', String(collapsed));
  }, [collapsed]);
  useEffect(() => {
    const activeGroup = groups.find(([, items]) =>
      items.some((item) => {
        if (item.action === 'approvals') return page === 'approvals';
        if (item.action === 'commissions') return page === 'commissions';
        if (item.action === 'foreignExchange') return Boolean(fxPanel);
        if (item.action === 'periods') return Boolean(periodPanel);
        return (
          item.page === page && (item.filter ? item.filter === filter : !filter)
        );
      }),
    );
    if (!activeGroup || !closed[activeGroup[0]]) return;
    setClosed((current) => ({ ...current, [activeGroup[0]]: false }));
  }, [page, filter, approvalPanel, commissionPanel, fxPanel, periodPanel]);
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia(mobileSidebarQuery).matches,
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const sidebarToggle = useRef(null);
  const sidebarClose = useRef(null);
  const sidebarExpanded = isMobile ? mobileSidebarOpen : !collapsed;
  useEffect(() => {
    const media = window.matchMedia(mobileSidebarQuery);
    function onViewportChange(event) {
      setIsMobile(event.matches);
      setMobileSidebarOpen(false);
    }
    media.addEventListener('change', onViewportChange);
    return () => media.removeEventListener('change', onViewportChange);
  }, []);
  useEffect(() => {
    if (!isMobile || !mobileSidebarOpen) return;
    sidebarClose.current?.focus();
    function onKeyDown(event) {
      if (event.key === 'Escape') closeMobileSidebar();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isMobile, mobileSidebarOpen]);
  useEffect(() => {
    if (!navOpen) return;
    function closeSearchOnOutsidePointer(event) {
      if (!navSearchRef.current?.contains(event.target)) setNavOpen(false);
    }
    document.addEventListener('pointerdown', closeSearchOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeSearchOnOutsidePointer);
  }, [navOpen]);
  function closeMobileSidebar() {
    setMobileSidebarOpen(false);
    requestAnimationFrame(() => sidebarToggle.current?.focus());
  }
  function toggleSidebar() {
    if (isMobile) setMobileSidebarOpen((open) => !open);
    else setCollapsed((value) => !value);
  }
  async function call(path, body, auth = token, method) {
    const requestMethod = method ?? (body ? 'POST' : 'GET');
    if (requestMethod !== 'GET' && !navigator.onLine)
      throw Object.assign(new Error('Offline'), { key: 'errorNetwork' });
    let r;
    try { r = await fetch(`${base}/${path}`, {
      method: requestMethod,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }); } catch (cause) { if (cause?.key) throw cause; throw Object.assign(new Error('Network unavailable'), { key: 'errorNetwork' }); }
    const responseText = await r.text();
    let out;
    try {
      out = JSON.parse(responseText);
    } catch {
      if (!r.ok) throw Object.assign(new Error('Unexpected response'), { status: r.status, key: r.status >= 500 ? 'errorServer' : 'errorUnexpected' });
      throw Object.assign(new Error('Unexpected response'), { status: r.status, key: 'errorUnexpected' });
    }
    if (!r.ok) {
      if (r.status === 401 && auth && path !== 'me/password' && !/reauthentication failed/i.test(out.error ?? '')) {
        setToken('');
        setUser(null);
        setPage('dashboard');
        setData(null);
      }
      const reauthenticationFailure = r.status === 401 && auth && /reauthentication failed/i.test(out.error ?? '');
      const otpFailure = r.status === 401 && /(?:verify|verification)-email-otp/.test(path);
      throw Object.assign(Error(reauthenticationFailure ? 'Reauthentication failed' : otpFailure ? 'OTP verification failed' : out.error ?? 'Request failed'), { status: r.status, code: out.code, key: reauthenticationFailure ? 'errorReauthentication' : otpFailure ? 'errorOtp' : undefined,
        fieldErrors: out.fieldErrors && typeof out.fieldErrors === 'object'
          ? Object.fromEntries(Object.entries(out.fieldErrors).map(([field, message]) => [field, Object.hasOwn(translations, message) ? message : errorKey({ message, status: r.status })]))
          : undefined,
      });
    }
    return out;
  }
  function recordPath(index = number, limit = pageSize) {
    const params = new URLSearchParams();
    if (page === 'dashboard') {
      if (dashboardPeriod === 'last-month') {
        params.set('period', 'last-month');
      } else if (dashboardPeriod === 'custom') {
        if (appliedDates.from && appliedDates.to) {
          params.set('period', 'custom');
          params.set('from', appliedDates.from);
          params.set('to', appliedDates.to);
        } else {
          params.set('period', 'all');
        }
      } else if (dashboardPeriod === 'all') {
        params.set('period', 'all');
      }
      if (dashboardBranch) params.set('branchId', dashboardBranch);
    } else if (page !== 'reconciliation') {
      params.set('page', index);
      params.set('pageSize', limit);
      if (query.trim()) params.set('q', query.trim());
      if (filter) params.set('filter', filter);
      if (sort.field) {
        params.set('sort', sort.field);
        params.set('order', sort.order);
      }
      if (appliedDates.from) params.set('from', appliedDates.from);
      if (appliedDates.to) params.set('to', appliedDates.to);
    }
    return params.size ? `${page}?${params}` : page;
  }
  async function load() {
    if (!token) return;
    const id = ++requestId.current;
    setBusy(true);
    setError('');
    try {
      if (page === 'approvals') { const status = approvalStatusFilter === 'ALL' ? '' : `&status=${encodeURIComponent(approvalStatusFilter)}`; const search = approvalSearch.trim() ? `&q=${encodeURIComponent(approvalSearch.trim())}` : ''; const [policy, requests, ...counts] = await Promise.all([call(approvalPolicyPath(approvalPolicyKind, approvalPolicyCurrency)), call(`approvals?page=${approvalPage}&pageSize=25${status}${search}`), ...['PENDING','APPROVED','REJECTED','CANCELLED'].map((state) => call(`approvals?status=${state}&pageSize=1`))]); const registrations = user?.role === 'ADMIN' ? await call('registration-requests') : { rows: [], total: 0 }; if (id === requestId.current) setApprovalPanel({ policy, requests: requests.rows, total: requests.total, registrations: registrations.rows, registrationTotal: registrations.total, registrationReadOnly: registrations.readOnly, totals: Object.fromEntries(['PENDING','APPROVED','REJECTED','CANCELLED'].map((state, i) => [state, counts[i].total])) }); return; }
      if (page === 'commissions') { const [policy, contracts] = await Promise.all([call('commission-policy'), call('commission-contracts')]); if (id === requestId.current) setCommissionPanel((current) => current ? { ...current, policy, contracts: contracts.rows, accruals: current.accruals ?? [] } : { policy, contracts: contracts.rows, accruals: [], targets: {} }); return; }
      if (page === 'backups') { const result = await call('backups'); if (id === requestId.current) { setBackupRows(result.backups ?? []); setData(null); } return; }
      if (page === 'profile' || page === 'legacy-ledger-reconciliation' || page === 'system-settings') { setData(null); return; }
      if (page === 'approval-settings') {
        const policy = await call(approvalPolicyPath(approvalPolicyKind, approvalPolicyCurrency));
        if (id === requestId.current) { setData(null); setApprovalPanel({ policy, requests: [] }); }
        return;
      }
      const result = await call(recordPath());
      if (
        id === requestId.current &&
        result.total !== undefined &&
        number > Math.max(1, Math.ceil(result.total / pageSize))
      ) {
        setNumber(Math.max(1, Math.ceil(result.total / pageSize)));
        return;
      }
      if (id === requestId.current) setData(result);
      if (approvalRoles.includes(user?.role))
        refreshPendingApprovalCount(id).catch(() => {
          if (id === requestId.current) setPendingApprovalCount(null);
        });
      if (
        page === 'dashboard' &&
        ['ADMIN', 'MANAGER', 'AUDITOR'].includes(user?.role)
      ) {
        try {
          const h = await call('services');
          if (id === requestId.current) setHealth(h);
        } catch (e) {
          if (id === requestId.current) {
            setHealth(null);
            setError(e.message);
          }
        }
      }
    } catch (e) {
      if (id === requestId.current) setError(e.message);
    } finally {
      if (id === requestId.current && !saving.current) setBusy(false);
    }
  }
  async function createBackup() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const backup = await call('backups', {});
      setBackupRows((rows) => [backup, ...rows]);
      setNotice(t('backupCreated'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function downloadBackup(backup) {
    if (busy) return;
    const filename = `m2u-topup-backup-${new Date(backup.createdAt).toISOString().replace(/[:.]/g, '-')}.dump`;
    let fileHandle = null;
    if (window.showSaveFilePicker) {
      try {
        fileHandle = await window.showSaveFilePicker({ suggestedName: filename });
      } catch (e) {
        if (e.name === 'AbortError') return;
        setError(e.message);
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${base}/backups/${backup.id}/download`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw Error(result.error ?? `HTTP ${response.status}`);
      }
      if (fileHandle) {
        const writable = await fileHandle.createWritable();
        await response.body.pipeTo(writable);
      } else {
        const url = URL.createObjectURL(await response.blob());
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function restoreBackup(event) {
    event.preventDefault();
    if (!selectedRestore || busy) return;
    setBusy(true);
    setError('');
    setRestoreResult('');
    try {
      const result = await call(`backups/${selectedRestore}/restore`, {
        confirmation: restorePhrase,
        password: restorePassword,
      });
      setRestoreResult(result.database);
      setSelectedRestore('');
      setRestorePhrase('');
      setRestorePassword('');
      setNotice(t('restoreComplete'));
    } catch (failure) {
      setError(failure.message === 'Reauthentication failed' ? t('settingsReauthFailed') : failure.message);
    } finally { setBusy(false); }
  }
  useEffect(() => {
    loadTimer.current = setTimeout(load, query ? 180 : 0);
    return () => {
      clearTimeout(loadTimer.current);
      requestId.current++;
    };
  }, [
    token,
    page,
    number,
    pageSize,
    query,
    filter,
    sort,
    appliedDates,
    dashboardPeriod,
    dashboardBranch,
  ]);
  useEffect(() => {
    if (!token || !['ADMIN', 'MANAGER', 'AUDITOR'].includes(user?.role)) return;
    let current = true;
    relationRows('branches')
      .then((rows) => {
        if (current) setDashboardBranches(rows);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [token]);
  useEffect(() => {
    if (confirmation && !confirmationDialog.current?.open)
      confirmationDialog.current?.showModal();
  }, [confirmation]);
  useEffect(() => {
    const modalOpen = !!form && ['sales', 'purchases'].includes(page) && !form._id;
    if (!modalOpen) {
      if (transactionWasOpen.current) {
        transactionWasOpen.current = false;
        requestAnimationFrame(() => transactionOpener.current?.focus?.());
      }
      return;
    }
    transactionWasOpen.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = () => [...(transactionModal.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])].filter((element) => element.getClientRects().length);
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); closeTransactionModalRef.current?.(); }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && (document.activeElement === first || !transactionModal.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !transactionModal.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => focusable()[0]?.focus());
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); };
  }, [!!form && ['sales', 'purchases'].includes(page) && !form._id]);
  useEffect(() => {
    setForm(null);
    if (token && quickRef.current === page) {
      quickRef.current = null;
      openForm();
    }
    return () => {
      formRequestId.current++;
    };
  }, [token, page]);
  function go(p) {
    if (page === 'system-settings' && settingsDirty && !window.confirm(t('unsavedSettingsWarning'))) return;
    setNotice('');
    if (isMobile && mobileSidebarOpen) closeMobileSidebar();
    setNavOpen(false);
    setNavQuery('');
    if (p === page) return;
    setApprovalPanel(null);
    setCommissionPanel(null);
    setPage(p);
    setNumber(1);
    setData(null);
    setDetail(null);
    setStatementDetail(null);
    setAgencyStatement(null);
    setAgencyStatementChoices(null);
    setQuery('');
    setFilter('');
    setFrom('');
    setTo('');
    setAppliedDates({ from: '', to: '' });
    setSort({ field: '', order: 'asc' });
    setNotice('');
    setAgencySelected('');
  }
  function activateNavigationItem(item) {
    if (item.action === 'approvals') { go('approvals'); openApprovalPanel(); setNavOpen(false); return; }
    if (item.action === 'commissions') { go('commissions'); openCommissionPanel(); setNavOpen(false); return; }
    if (item.page) {
      go(item.page);
      setFilter(item.filter ?? '');
      setNumber(1);
    } else if (isMobile && mobileSidebarOpen) {
      closeMobileSidebar();
    }
    setNavOpen(false);
    setNavQuery('');
    if (item.action === 'foreignExchange') openFxPanel();
    if (item.action === 'periods') openPeriodPanel();
  }
  function quick(p) {
    if (p === page) {
      openForm();
      return;
    }
    quickRef.current = p;
    go(p);
  }
  async function relationRows(resource) {
    const rows = [];
    for (let index = 1; index <= 100; index++) {
      const response = await call(`${resource}?page=${index}&pageSize=100`);
      rows.push(...response.rows);
      if (rows.length >= response.total) break;
    }
    return rows;
  }
  function editableFields(resource) {
    if (resource === 'customers' && user?.role === 'AGENCY')
      return pages[resource].filter(
        (field) => !['branchId', 'agencyId', 'creditLimit'].includes(field),
      );
    if (resource === 'customers' && user?.role === 'BRANCH_MANAGER')
      return pages[resource].filter((field) => field !== 'branchId');
    return pages[resource];
  }
  async function options(fields, current = {}) {
    const all = {};
    const names = new Set(fields.map((k) => relation[k]).filter(Boolean));
    if (['sales', 'purchases', 'transfers'].includes(page)) {
      names.add('networks');
      names.add('sims');
    }
    await Promise.all(
      [...names].map(async (name) => {
        const keep = fields
          .filter((key) => relation[key] === name)
          .map((key) => current[key]);
        all[name] = (await relationRows(name)).filter(
          (row) => row.active !== false || keep.includes(row.id),
        );
      }),
    );
    return all;
  }
  async function openForm(event) {
    if (['sales', 'purchases'].includes(page)) transactionOpener.current = event?.currentTarget ?? document.activeElement;
    const id = ++formRequestId.current;
    setError('');
    setFieldErrors({});
    setNetworkFilter('');
    try {
      const fields = editableFields(page);
      const all = await options(fields);
      if (page === 'finance') {
        for (const p of ['customers', 'suppliers', 'employees']) {
          let i = 1,
            rows = [],
            result;
          do {
            result = await call(`${p}?page=${i++}`);
            rows.push(...result.rows);
          } while (rows.length < result.total && i <= 100);
          all[p] = rows;
        }
        const contracts = await call('commission-contracts');
        all.commissionTargets = [
          ...new Map(
            contracts.rows
              .filter((row) => ['APPROVED', 'INACTIVE'].includes(row.status))
              .map((row) => [
                row.targetId,
                { id: row.targetId, name: row.targetName },
              ]),
          ).values(),
        ];
      }
      if (id !== formRequestId.current) return;
      setLookups(all);
      const values = {};
      for (const k of fields)
        values[k] =
          k === 'permissions'
            ? []
            : k === 'active'
            ? 'true'
            : ['paid', 'creditLimit', 'lowStock'].includes(k)
              ? '0'
              : k === 'currency'
                ? 'AFN'
                : k === 'kind'
                  ? page === 'finance'
                    ? 'CAPITAL'
                    : 'TOPUP'
                  : k === 'reference'
                    ? crypto.randomUUID()
                    : '';
      setForm(values);
      if (['sales', 'purchases'].includes(page)) transactionInitial.current = JSON.stringify(values);
    } catch (e) {
      if (id === formRequestId.current) setError(e.message);
    }
  }
  function transactionFieldErrors(failure) {
    if (failure.fieldErrors) return failure.fieldErrors;
    const fields = page === 'sales'
      ? ['reference', 'customerId', 'stockId', 'destination', 'kind', 'amount', 'price', 'paid']
      : ['reference', 'supplierId', 'stockId', 'amount', 'cost', 'paid'];
    const messages = {};
    const raw = failure.message ?? '';
    if (raw === 'Invalid amount' || raw === 'Amount must be positive') {
      const amountsToCheck = fields.filter((key) => ['amount', 'price', 'cost', 'paid'].includes(key));
      for (const key of amountsToCheck) {
        const value = form?.[key];
        if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value ?? '')) || (key !== 'paid' && Number(value) <= 0)) {
          messages[key] = raw === 'Invalid amount' ? 'invalidAmountField' : 'positiveAmountField';
        }
      }
    } else if (raw === 'Invalid required text') {
      for (const key of fields.filter((name) => ['reference', 'customerId', 'supplierId', 'stockId'].includes(name))) {
        if (!String(form?.[key] ?? '').trim()) messages[key] = 'requiredField';
      }
    } else if (raw === 'Paid exceeds price' && page === 'sales') messages.paid = 'paidExceedsPrice';
    else if (raw === 'Paid exceeds cost' && page === 'purchases') messages.paid = 'paidExceedsCost';
    else if (raw === 'Invalid phone' && page === 'sales') messages.destination = 'invalidPhoneField';
    else if (raw === 'Invalid sale type' && page === 'sales') messages.kind = 'invalidSaleType';
    else if (/^Customer outside assigned scope$/.test(raw) && page === 'sales') messages.customerId = 'outOfScopeCustomer';
    else if (/^Supplier outside assigned scope$/.test(raw) && page === 'purchases') messages.supplierId = 'outOfScopeSupplier';
    else if (raw === 'This record is inactive') {
      const party = page === 'sales' ? 'customerId' : 'supplierId';
      if (form?.[party]) messages[party] = 'inactiveParty';
    }
    return messages;
  }
  function closeTransactionModal() {
    if (busy) return;
    if (form && JSON.stringify(form) !== transactionInitial.current && !window.confirm(t('unsavedSettingsWarning'))) return;
    setForm(null);
    setError('');
    setFieldErrors({});
    setNetworkFilter('');
  }
  closeTransactionModalRef.current = closeTransactionModal;
  async function submit(e) {
    e.preventDefault();
    const draft = e.nativeEvent.submitter?.value === 'draft';
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      let result;
      if (form._password) {
        await call('me/password', {
          currentPassword: form.currentPassword,
          password: form.password,
        });
        setForm(null);
        setToken('');
        setUser(null);
        setNotice(t('saved'));
        return;
      } else if (form._resolve)
        result = await call(`sales/${form._id}/resolve`, {
          status: form.status,
          providerReference: form.providerReference,
        });
      else
        result = await call(
          form._id ? `${page}/${form._id}` : page,
          draft ? { ...form, draft: true } : form,
          token,
          form._id ? 'PUT' : 'POST',
        );
      saving.current = false;
      setForm(null);
      setNotice(
        t(
          result?.status === 'PENDING' ||
            result?.status === 'AWAITING_APPROVAL'
            ? 'pendingApproval'
            : 'saved',
        ),
      );
      setNetworkFilter('');
      await load();
    } catch (e) {
      if (['sales', 'purchases'].includes(page) && !form._id) {
        const mapped = transactionFieldErrors(e);
        setFieldErrors(mapped);
        if (Object.keys(mapped).length) {
          setError('');
          return;
        }
      }
      setError(e.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const editablePages = new Set([
    'users',
    'branches',
    'networks',
    'sims',
    'packages',
    'suppliers',
    'customers',
    'agencies',
    'stocks',
    'employees',
  ]);
  async function restoreRecord(row) {
    if (saving.current) return;
    clearTimeout(loadTimer.current);
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await call(`${page}/${row.id}`, { active: true }, token, 'PUT');
      saving.current = false;
      setNotice(t('saved'));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function editRecord(row) {
    const request = ++formRequestId.current;
    setBusy(true);
    setError('');
    try {
      const full = await call(`${page}/${row.id}`);
      const values = {};
      const fields = editableFields(page);
      for (const key of fields)
        values[key] = key === 'password' ? '' : (full[key] ?? '');
      if (page === 'users' && !full.permissionsConfigured)
        values.permissions = defaultPermissionsForRole(full.role);
      for (const key of Object.keys(values))
        if (amounts.has(key)) {
          const minor = BigInt(full[key] ?? 0);
          values[key] =
            `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
        }
      if (fields.includes('active')) values.active = String(full.active);
      const all = await options(fields, full);
      if (request !== formRequestId.current) return;
      setLookups(all);
      setForm({ ...values, _id: row.id });
    } catch (e) {
      if (request === formRequestId.current) setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function confirmAction(event) {
    event.preventDefault();
    if (saving.current || !confirmation) return;
    saving.current = true;
    const { row, action } = confirmation;
    const form = event.currentTarget instanceof HTMLFormElement
      ? event.currentTarget
      : event.currentTarget.form;
    setBusy(true);
    setConfirming(true);
    setError('');
    try {
      const formData = form ? new FormData(form) : new FormData();
      const reason = formData.get('reason');
      const result = action === 'sale-reverse'
        ? await call(`sales/${row.id}/reverse`, Object.fromEntries(formData))
        :
        action === 'delete'
          ? await call(`${page}/${row.id}`, undefined, token, 'DELETE')
          : await call(`${page}/${row.id}/${action}`, { reason });
      saving.current = false;
      confirmationDialog.current?.close();
      setConfirmation(null);
      setNotice(
        action === 'delete'
          ? t(result.archived ? 'archivedNotice' : 'removed')
          : action === 'reverse' &&
              result?.kind === 'REVERSAL' &&
              result?.status === 'PENDING'
            ? t('pendingApproval')
            : t('saved'),
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      saving.current = false;
      setConfirming(false);
      setBusy(false);
    }
  }
  async function login(e) {
    e.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const f = new FormData(e.currentTarget);
      const result = emailOtpChallenge
        ? await call(
            'login/verify-email-otp',
            { challenge: emailOtpChallenge, code: f.get('code') },
            '',
          )
        : await call(
            'login',
            { email: f.get('email'), password: f.get('password') },
            '',
          );
      if (result.emailOtpRequired) {
        setEmailOtpChallenge(result.challenge);
        setEmailOtpMeta(result);
        return;
      }
      if (result.emailChanged) {
        setToken('');
        setUser(null);
        setEmailOtpChallenge('');
        setEmailOtpMeta(null);
        setSecurity(null);
        setError(t('emailChangedSignIn'));
        return;
      }
      setToken(result.token);
      setUser(result.user);
      setEmailOtpChallenge('');
      setEmailOtpMeta(null);
    } catch (e) {
      setError(e.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function cancelLoginChallenge() {
    if (!emailOtpChallenge || busy) return;
    setBusy(true);
    setError('');
    try {
      await call('login/cancel-email-otp', { challenge: emailOtpChallenge }, '');
      setEmailOtpChallenge('');
      setEmailOtpMeta(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function resendLoginOtp() {
    if (!emailOtpChallenge || emailOtpCountdown.resend > 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await call('login/resend-email-otp', { challenge: emailOtpChallenge }, '');
      setEmailOtpChallenge(result.challenge);
      setEmailOtpMeta(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  async function resendSecurityOtp() {
    if (!security?.challenge || emailOtpCountdown.resend > 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await call('login/resend-email-otp', { challenge: security.challenge });
      setSecurity({ mode: 'email-change-otp', ...result });
      setEmailOtpMeta(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  async function securityAction(e) {
    e.preventDefault();
    if (saving.current || !security) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      if (security.mode === 'email-change') {
        const result = await call('me/email/change', { email: fields.email, password: fields.password });
        setSecurity({ mode: 'email-change-otp', ...result });
        setEmailOtpMeta(result);
      } else if (security.mode === 'email-change-otp') {
        const result = await call('login/verify-email-otp', { challenge: security.challenge, code: fields.code });
        if (result.emailOtpRequired) {
          setSecurity({ mode: 'email-change-otp', ...result });
          setEmailOtpMeta(result);
          return;
        }
        if (!result.emailChanged) throw Error('Unable to verify the new email address.');
        setToken('');
        setUser(null);
        setSecurity(null);
        setEmailOtpMeta(null);
        setNotice(t('emailChangedSignIn'));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function openLegacy() {
    setError('');
    setBusy(true);
    try {
      const [records, branches, agencies] = await Promise.all([
        call('admin/legacy-assignments'),
        relationRows('branches'),
        relationRows('agencies'),
      ]);
      setLegacy({ ...records, branches, agencies });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function assignLegacy(e, type, id) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await call(
        `admin/legacy-assignments/${type}/${id}`,
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      setLegacy({ ...legacy, ...(await call('admin/legacy-assignments')) });
      setNotice(t('saved'));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function refreshPendingApprovalCount(
    expectedRequestId = requestId.current,
  ) {
    if (!approvalRoles.includes(user?.role)) {
      setPendingApprovalCount(null);
      return 0;
    }
    let count = 0;
    let total = 0;
    let pageNumber = 1;
    do {
      const result = await call(
        `approvals?status=PENDING&page=${pageNumber}&pageSize=100`,
      );
      if (pageNumber === 1) total = result.total;
      count += result.rows.filter(
        (request) =>
          request.requesterId !== user.id &&
          request.approverRoles.includes(user.role),
      ).length;
      pageNumber++;
    } while ((pageNumber - 1) * 100 < total);
    if (user?.role === 'ADMIN') {
      const registrations = await call('registration-requests');
      count += registrations.total;
    }
    if (expectedRequestId === requestId.current) setPendingApprovalCount(count);
    return count;
  }
  async function openApprovalPanel() {
    setBusy(true);
    setError('');
    try {
      const statusQuery = approvalStatusFilter === 'ALL' ? '' : `&status=${encodeURIComponent(approvalStatusFilter)}`;
      const searchQuery = approvalSearch.trim() ? `&q=${encodeURIComponent(approvalSearch.trim())}` : '';
      const [policy, requests, ...counts] = await Promise.all([
        call(approvalPolicyPath(approvalPolicyKind, approvalPolicyCurrency)),
        call(`approvals?page=${approvalPage}&pageSize=25${statusQuery}${searchQuery}`),
        ...['PENDING','APPROVED','REJECTED','CANCELLED'].map((status) => call(`approvals?status=${status}&pageSize=1`)),
      ]);
      const registrations = user.role === 'ADMIN'
        ? await call('registration-requests')
        : { rows: [], total: 0 };
      await refreshPendingApprovalCount();
      setApprovalPanel({ policy, requests: requests.rows, total: requests.total, registrations: registrations.rows, registrationTotal: registrations.total, registrationReadOnly: registrations.readOnly, totals: Object.fromEntries(['PENDING','APPROVED','REJECTED','CANCELLED'].map((status, index) => [status, counts[index].total])) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function approvalPolicyPath(kind, currency) {
    return kind === 'FINANCE'
      ? 'approval-policy'
      : `approval-policy?kind=${encodeURIComponent(kind)}&currency=${encodeURIComponent(currency)}`;
  }
  function supportedApprovalCurrencies(kind) {
    if (kind === 'FX_USD') return ['USD'];
    if (!['FINANCE', 'CAPITAL', 'DRAW', 'EXPENSE', 'REVERSAL_CAPITAL', 'REVERSAL_DRAW', 'REVERSAL_EXPENSE'].includes(kind)) return ['AFN'];
    return kind.startsWith('REVERSAL_') &&
      !['REVERSAL_CAPITAL', 'REVERSAL_DRAW', 'REVERSAL_EXPENSE'].includes(kind)
      ? ['AFN']
      : ['AFN', 'USD'];
  }
  async function changeApprovalStatusFilter(status) {
    const currentRequest = ++requestId.current;
    setApprovalStatusFilter(status);
    setApprovalPage(1);
    setBusy(true);
    setError('');
    try {
      const query = status === 'ALL' ? '' : `&status=${encodeURIComponent(status)}`;
      const searchQuery = approvalSearch.trim() ? `&q=${encodeURIComponent(approvalSearch.trim())}` : '';
      const requests = await call(`approvals?page=1&pageSize=25${query}${searchQuery}`);
      if (currentRequest === requestId.current) {
        setApprovalPanel((current) =>
          current ? { ...current, requests: requests.rows, total: requests.total } : current,
        );
      }
    } catch (e) {
      if (currentRequest === requestId.current) setError(e.message);
    } finally {
      if (currentRequest === requestId.current) setBusy(false);
    }
  }
  async function searchApprovals(event) {
    event.preventDefault();
    setApprovalPage(1);
    setBusy(true);
    setError('');
    try {
      const status = approvalStatusFilter === 'ALL' ? '' : `&status=${encodeURIComponent(approvalStatusFilter)}`;
      const result = await call(`approvals?page=1&pageSize=25${status}${approvalSearch.trim() ? `&q=${encodeURIComponent(approvalSearch.trim())}` : ''}`);
      setApprovalPanel((current) => current ? { ...current, requests: result.rows, total: result.total } : current);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function changeApprovalPage(nextPage) {
    const last = Math.max(1, Math.ceil((approvalPanel?.total ?? 0) / 25));
    const target = Math.max(1, Math.min(last, nextPage));
    if (target === approvalPage) return;
    setBusy(true);
    setError('');
    try {
      const status = approvalStatusFilter === 'ALL' ? '' : `&status=${encodeURIComponent(approvalStatusFilter)}`;
      const result = await call(`approvals?page=${target}&pageSize=25${status}${approvalSearch.trim() ? `&q=${encodeURIComponent(approvalSearch.trim())}` : ''}`);
      setApprovalPage(target);
      setApprovalPanel((current) => current ? { ...current, requests: result.rows, total: result.total } : current);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function changeApprovalPolicy(kind, currency) {
    const selectedCurrency = supportedApprovalCurrencies(kind).includes(
      currency,
    )
      ? currency
      : supportedApprovalCurrencies(kind)[0];
    setBusy(true);
    setError('');
    try {
      const policy = await call(approvalPolicyPath(kind, selectedCurrency));
      setApprovalPolicyKind(kind);
      setApprovalPolicyCurrency(selectedCurrency);
      setApprovalPanel((current) =>
        current ? { ...current, policy } : current,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openCommissionPanel() {
    setBusy(true);
    setError('');
    try {
      const [policy, contracts] = await Promise.all([
        call('commission-policy'),
        call('commission-contracts'),
      ]);
      const accruals = await call('commission-accruals');
      const targets =
        user.role === 'ADMIN'
          ? {
              NETWORK: await relationRows('networks'),
              AGENCY: await relationRows('agencies'),
              EMPLOYEE: await relationRows('employees'),
            }
          : {};
      setCommissionTargetType('NETWORK');
      setCommissionPanel({ policy, contracts: contracts.rows, accruals: accruals.rows, targets });
      setCommissionTab('transactions');
      setCommissionSearch('');
      setCommissionPage(1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function saveCommissionPolicy(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fields = new FormData(e.currentTarget);
      const policy = await call(
        'commission-policy',
        {
          enabled: fields.has('enabled'),
          basis: fields.get('basis'),
          rounding: fields.get('rounding'),
          reason: fields.get('reason'),
          password: fields.get('password'),
        },
        token,
        'PUT',
      );
      setCommissionPanel({ ...commissionPanel, policy });
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function createCommissionContract(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      await call('commission-contracts', fields);
      const contracts = await call('commission-contracts');
      setCommissionPanel({ ...commissionPanel, contracts: contracts.rows });
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function decideCommissionContract(e, id) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const decision = e.nativeEvent.submitter?.value;
      const reason = new FormData(e.currentTarget).get('reason');
      await call(`commission-contracts/${id}/${decision}`, { reason });
      const contracts = await call('commission-contracts');
      setCommissionPanel({ ...commissionPanel, contracts: contracts.rows });
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openAllocationPanel() {
    setError('');
    setBusy(true);
    try {
      setAllocationPanel(await call('allocations/options'));
      setAllocationInvoiceId('');
      setAllocationMethod('CASH');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function createAllocation(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await call(
        'allocations',
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      setAllocationPanel(await call('allocations/options'));
      setAllocationInvoiceId('');
      setNotice(t('saved'));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openFxPanel() {
    setError('');
    setBusy(true);
    try {
      setFxPanel(await call('fx'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function createFx(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await call('fx', Object.fromEntries(new FormData(e.currentTarget)));
      setFxPanel(await call('fx'));
      setNotice(t('saved'));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openPeriodPanel() {
    setError('');
    setBusy(true);
    try {
      setPeriodPanel(await call('periods'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function closePeriod(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await call(
        e.nativeEvent.submitter?.value === 'create' ? 'periods' : 'periods/close',
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      setPeriodPanel(await call('periods'));
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function requestPeriodClose(e, id) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await call(`periods/${id}/request-close`, Object.fromEntries(new FormData(e.currentTarget)));
      setPeriodPanel(await call('periods'));
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function authorizePeriodClose(e, plan) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const reason = new FormData(e.currentTarget).get('reason');
      await call('periods/close', { startsAt: plan.startsAt.slice(0, 10), endsAt: plan.endsAt.slice(0, 10), reason });
      setPeriodPanel(await call('periods'));
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function saveApprovalPolicy(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fields = new FormData(e.currentTarget);
      const policy = await call(
        approvalPolicyPath(approvalPolicyKind, approvalPolicyCurrency),
        {
          ...(approvalPolicyKind === 'FINANCE'
            ? {}
            : {
                kind: approvalPolicyKind,
                currency: approvalPolicyCurrency,
              }),
          enabled: approvalPolicyKind === 'STOCK_ADJUSTMENT' || approvalPolicyKind.startsWith('REVERSAL_') || fields.has('enabled'),
          threshold: fields.get('threshold') || null,
          approverRoles: fields.getAll('approverRoles'),
          reason: fields.get('reason'),
          password: fields.get('password'),
        },
        token,
        'PUT',
      );
      setApprovalPanel((current) => current ? { ...current, policy } : current);
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function decideApproval(e, id) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const decision = e.nativeEvent.submitter?.value;
      const reason = new FormData(e.currentTarget).get('reason');
      await call(`approvals/${id}/${decision}`, { reason });
      const query =
        approvalStatusFilter === 'ALL'
          ? ''
          : `?status=${encodeURIComponent(approvalStatusFilter)}`;
      const requests = await call(`approvals${query}`);
      await refreshPendingApprovalCount();
      setApprovalPanel({ ...approvalPanel, requests: requests.rows });
      setNotice(t('saved'));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function decideRegistration(event, id) {
    event.preventDefault();
    const form = event.currentTarget;
    const decision = event.nativeEvent.submitter?.value;
    if (!['approve', 'reject'].includes(decision)) return;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await call(`registration-requests/${id}/${decision}`, {
        password: fields.get('reauthPassword'),
      });
      const registrations = await call('registration-requests');
      setApprovalPanel((current) => current ? { ...current, registrations: registrations.rows, registrationTotal: registrations.total, registrationReadOnly: registrations.readOnly } : current);
      await refreshPendingApprovalCount();
      setNotice(t('saved'));
    } catch (e) {
      setError(e.message === 'Reauthentication failed' ? t('settingsReauthFailed') : e.message);
    } finally {
      form.reset();
      setBusy(false);
    }
  }
  async function openStatement(id) {
    setError('');
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (appliedDates.from) params.set('from', appliedDates.from);
      if (appliedDates.to) params.set('to', appliedDates.to);
      setStatementDetail(
        await call(
          `statements/customers/${id}${params.size ? `?${params}` : ''}`,
        ),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function openAgencyStatement(id) {
    setBusy(true); setError('');
    try {
      const params = new URLSearchParams();
      if (appliedDates.from) params.set('from', appliedDates.from);
      if (appliedDates.to) params.set('to', appliedDates.to);
      const result = await call(`statements/agencies/${encodeURIComponent(id)}${params.size ? `?${params}` : ''}`);
      setAgencyStatementChoices(null);
      setAgencyStatement(result);
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function chooseAgencyStatement() {
    if (user.role === 'AGENCY') return openAgencyStatement(user.agencyId);
    setBusy(true); setError('');
    try {
      const rows = user.role === 'ACCOUNTANT'
        ? (await call('legacy-ledger-reconciliation/options')).agencies
        : await relationRows('agencies');
      setAgencyStatementChoices(rows.filter((row) => row.active !== false));
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  const approvalPolicyControls = approvalPanel?.policy && page === 'approval-settings' && user?.role === 'ADMIN' && (

                  <form
                    key={`${approvalPolicyKind}:${approvalPolicyCurrency}:${approvalPanel.policy.updatedAt ?? 'default'}`}
                    onSubmit={saveApprovalPolicy}
                    className="form-grid"
                  >
                    <h3 className="wide">{t('approvalPolicy')}</h3>
                    {approvalPanel.policy.inheritedFrom && <p className="context-note wide">{t('inheritedApprovalPolicy')}</p>}
                    <label className="wide">
                      {t('approvalPolicyType')}
                      <select
                        value={approvalPolicyKind}
                        aria-label={t('approvalPolicyType')}
                        disabled={busy}
                        onChange={(event) =>
                          changeApprovalPolicy(
                            event.target.value,
                            approvalPolicyCurrency,
                          )
                        }
                      >
                        <option value="FINANCE">{t('defaultFinancePolicy')}</option>
                        {['PURCHASE', 'SALE', 'TRANSFER', 'STOCK_ADJUSTMENT', 'ALLOCATION', 'FX_AFN', 'FX_USD', ...financeKinds].map((operationType) => <option key={operationType} value={operationType}>{t(operationType === 'PURCHASE' ? 'purchases' : operationType)}</option>)}
                        {[
                          'PURCHASE',
                          'TRANSFER',
                          'STOCK_ADJUSTMENT',
                          'CAPITAL',
                          'DRAW',
                          'EXPENSE',
                          'COMMISSION',
                          'COMMISSION_PAYOUT',
                          'CUSTOMER_PAYMENT',
                          'SUPPLIER_PAYMENT',
                          'CUSTOMER_ADVANCE',
                          'SUPPLIER_ADVANCE',
                          'SALARY_ACCRUAL',
                          'SALARY_PAYMENT',
                          'EMPLOYEE_ADVANCE',
                        ].map((operationType) => (
                          <option
                            key={operationType}
                            value={`REVERSAL_${operationType}`}
                          >
                            {`${t('reverseFinance')} · ${t(operationType === 'PURCHASE' ? 'purchases' : operationType)}`}
                          </option>
                        ))}
                      </select>
                    </label>
                    {approvalPolicyKind !== 'FINANCE' && (
                      <label className="wide">
                        {t('currency')}
                        <select
                          value={approvalPolicyCurrency}
                          aria-label={t('currency')}
                          disabled={busy}
                          onChange={(event) =>
                            changeApprovalPolicy(
                              approvalPolicyKind,
                              event.target.value,
                            )
                          }
                        >
                          {supportedApprovalCurrencies(approvalPolicyKind).map(
                            (currency) => (
                              <option key={currency} value={currency}>
                                {currency}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                    )}
                    <label className="wide">
                      <input
                        type="checkbox"
                        name="enabled"
                        disabled={busy || approvalPolicyKind === 'STOCK_ADJUSTMENT' || approvalPolicyKind.startsWith('REVERSAL_')}
                        defaultChecked={approvalPolicyKind === 'STOCK_ADJUSTMENT' || approvalPolicyKind.startsWith('REVERSAL_') || approvalPanel.policy.enabled}
                      />{' '}
                      {t('approvalEnabled')}
                    </label>
                    {approvalPolicyKind.startsWith('REVERSAL_') || approvalPolicyKind === 'STOCK_ADJUSTMENT' ? (
                      <p className="wide">{t('mandatoryApproval')}</p>
                    ) : (
                      <label className="wide">
                        {t('approvalThreshold')}
                        <input
                          name="threshold"
                          pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
                          defaultValue={
                            approvalPanel.policy.threshold === null
                              ? ''
                              : decimalFromMinorUnits(approvalPanel.policy.threshold)
                          }
                        />
                      </label>
                    )}
                    {(['STOCK_ADJUSTMENT', 'REVERSAL_STOCK_ADJUSTMENT'].includes(approvalPolicyKind) ? ['MANAGER'] : approvalPolicyKind === 'REVERSAL_PURCHASE' ||
                    approvalPolicyKind === 'REVERSAL_TRANSFER'
                      ? ['ADMIN', 'MANAGER']
                      : ['ADMIN', 'MANAGER', 'ACCOUNTANT']
                    ).map((role) => (
                      <label key={role}>
                        <input
                          type="checkbox"
                          name="approverRoles"
                          value={role}
                          disabled={busy}
                          defaultChecked={approvalPanel.policy.approverRoles.includes(
                            role,
                          )}
                        />{' '}
                        {t(role)}
                      </label>
                    ))}
                    <label className="wide">
                      {t('reason')}
                      <input name="reason" autoComplete="new-password" required maxLength={500} />
                    </label>
                    <label>
                      {t('password')}
                      <PasswordInput t={t} name="password" required autoComplete="current-password" />
                    </label>
                    <button className="primary" disabled={busy}>
                      {t('save')}
                    </button>
                  </form>
                
  );
  const controls = (
    <div className="tools">
      {token && page === 'dashboard' && (
        <button
          className="dashboard-refresh"
          type="button"
          title={t('refresh')}
          aria-label={t('refresh')}
          disabled={busy}
          onClick={load}
        >
          <Icon name="sync" size={18} />
        </button>
      )}
      {installPrompt && (
        <button
          type="button"
          onClick={async () => {
            await installPrompt.prompt();
            setInstallPrompt(null);
          }}
        >
          {t('install')}
        </button>
      )}
      {token && <NotificationCenter t={t} call={call} format={format} />}
      <LanguageMenu />
      <button aria-label="Theme" onClick={() => setThemeMode(dark ? 'light' : 'dark')}>
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
    </div>
  );
  if (!token)
    return (
      <div className="login">
        <div className="login-card">
          {controls}
          <div className="brand-icon">
            {branding?.logo ? <img className="company-brand-logo" src={branding.logo} alt="" /> : <Icon name="bolt" size={30} />}
          </div>
          <h1 dir="auto">{branding?.systemName ?? 'M2U & Top-Up'}</h1>
          <p dir="auto">{branding?.companyName ?? 'Afghan Power'}</p>
          {!registering && emailOtpChallenge && (
            <section className="login-verification" aria-labelledby="login-verification-title">
              <h2 id="login-verification-title">{t('verifyIdentity')}</h2>
              <p>{t(emailOtpMeta?.purpose === 'VERIFY_EMAIL' ? 'emailOwnershipRequired' : 'emailOtpSent').replace('{email}', emailOtpMeta?.maskedEmail ?? '')}</p>
              <p>{t('emailOtpExpires').replace('{time}', `${Math.floor(emailOtpCountdown.expires / 60)}:${String(emailOtpCountdown.expires % 60).padStart(2, '0')}`)}</p>
            </section>
          )}
          {registering ? (
            <form className="registration-form" onSubmit={submitRegistration}>
              <label>{t('fullName')}<input name="name" required maxLength={160} autoComplete="name" /></label>
              <label>{t('email')}<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
              <label>{t('phoneNumber')}<input name="phone" type="tel" inputMode="tel" dir="ltr" required maxLength={32} autoComplete="tel" onChange={(event) => event.currentTarget.setCustomValidity(isValidPhone(event.currentTarget.value, true) ? '' : t('invalidPhoneField'))} /></label>
              <label>{t('password')}<PasswordInput t={t} name="password" required minLength={registrationMinLength} maxLength={256} autoComplete="new-password" value={registrationPassword} onChange={(e) => setRegistrationPassword(e.target.value)} /></label>
              <div className="password-strength" aria-live="polite"><span>{t('passwordStrength')}</span><strong data-strength={registrationPassword.length < 8 ? 'weak' : registrationPassword.length < 12 ? 'fair' : /[A-Z]/.test(registrationPassword) && /[^A-Za-z0-9]/.test(registrationPassword) ? 'strong' : 'fair'}>{t(registrationPassword.length < 8 ? 'weak' : registrationPassword.length < 12 ? 'fair' : /[A-Z]/.test(registrationPassword) && /[^A-Za-z0-9]/.test(registrationPassword) ? 'strong' : 'fair')}</strong></div>
              <label>{t('confirmPassword')}<PasswordInput t={t} name="confirmPassword" required minLength={registrationMinLength} maxLength={256} autoComplete="new-password" /></label>
              {registrationError && <p role="alert" className="error">{registrationError === 'passwordPolicy' ? t('passwordPolicyRange').replace('{min}', registrationMinLength) : registrationError === 'passwordsMismatch' ? t(registrationError) : errorText({ key: registrationError }, language)}</p>}
              {registrationMessage && <p role="status" className="registration-note">{t(registrationMessage)}</p>}
              <button className="primary" type="submit" disabled={busy}>{t('createAccount')}</button>
              <button type="button" className="login-back registration-link" disabled={busy} onClick={() => { setRegistering(false); setRegistrationError(''); setRegistrationMessage(''); setRegistrationPassword(''); }}>{t('alreadyAccount')}</button>
            </form>
          ) : <form onSubmit={login}>
            {!emailOtpChallenge ? (
              <>
                <label>
                  {t('email')}
                  <input
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                  />
                </label>
                <label>
                  {t('password')}
                  <div className="password">
                    <PasswordInput t={t} name="password" required autoComplete="current-password" />
                  </div>
                </label>
                <button className="primary" disabled={busy}>
                  {t('login')}
                </button>
              </>
            ) : (
              <>
                <label>
                  {t('emailOtpCode')}
                  <input
                    key={emailOtpChallenge}
                    name="code"
                    required
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    dir="ltr"
                    autoComplete="one-time-code"
                    autoFocus
                  />
                </label>
                <button className="primary" disabled={busy || emailOtpCountdown.expires === 0}>
                  {t('verifyLogin')}
                </button>
                <button type="button" className="login-back" disabled={busy || emailOtpCountdown.resend > 0} onClick={resendLoginOtp}>
                  {emailOtpCountdown.resend > 0
                    ? t('emailOtpResendIn').replace('{time}', `${Math.floor(emailOtpCountdown.resend / 60)}:${String(emailOtpCountdown.resend % 60).padStart(2, '0')}`)
                    : t('emailOtpResend')}
                </button>
                <button
                  type="button"
                  className="login-back"
                  disabled={busy}
                  onClick={cancelLoginChallenge}
                >
                  {t('backToSignIn')}
                </button>
              </>
            )}
          </form>}
          {registrationAllowedByBuild && registrationAvailability?.enabled && !registering && !emailOtpChallenge && <button type="button" className="login-back registration-link" onClick={() => { setRegistering(true); setError(''); }}>{t('createAccount')}</button>}
          {error && (
            <p role="alert" className="error">
              {errorText({ message: error, status: error?.status }, language)}
            </p>
          )}
        </div>
      </div>
    );
  const inlineForm =
    !!form && !form._password && !form._id && transactionPages.includes(page);
  const display = (k, v, labels = data?.labels) =>
    k === 'active'
      ? t(v ? 'active' : 'inactive')
      : amounts.has(k)
        ? formatMoney(v)
        : ['createdAt', 'updatedAt', 'decidedAt', 'closedAt'].includes(k)
          ? formatDateTime(v)
          : ['currency', 'fromCurrency', 'toCurrency'].includes(k) ? currencyLabel(v ?? '—')
          : relation[k] || k === 'actorId' || k === 'partyId'
            ? (labels?.[v] ??
              lookups[relation[k]]?.find((x) => x.id === v)?.name ??
              lookups[relation[k]]?.find((x) => x.id === v)?.code ??
              lookups[relation[k]]?.find((x) => x.id === v)?.number ??
              v ??
              '—')
            : ['kind', 'status', 'role'].includes(k)
              ? t(v ?? '—')
              : (v ?? '—');
  const dashboardItem = {
    id: 'dashboard',
    page: 'dashboard',
    icon: 'dashboard',
  };
  const visibleGroups = groups
    .map(([id, items]) => [
      id,
      items.filter((item) => canNavigate(user?.role, item, user)),
    ])
    .filter(([, items]) => items.length > 0);
  const navigationItems = [
    dashboardItem,
    ...visibleGroups.flatMap(([, items]) => items),
  ];
  const navigationLabel = (item) => t(item.label ?? item.id);
  const userPermissionItems = [...new Map(
    groups.flatMap(([, items]) => items.map((item) => {
      const key = permissionKeyForItem(item);
      return [key, { key, label: item.label ?? item.id }];
    })),
  ).values()].filter((item) => item.key !== 'backups');
  const dashboardCan = (permission, write = false) => {
    const navItem = groups
      .flatMap(([, items]) => items)
      .find((item) => permissionKeyForItem(item) === permission);
    const hasAccess = user?.role === 'ADMIN'
      ? true
      : user?.permissionsConfigured
        ? user.permissions?.includes(permission)
        : navItem
          ? canNavigate(user?.role, navItem)
          : allowed(user?.role, permission, user);
    return Boolean(hasAccess && (!write || writable(user?.role, permission)));
  };
  const navigationItemActive = (item) => {
    if (item.action === 'approvals') return page === 'approvals';
    if (item.action === 'commissions') return page === 'commissions';
    if (item.action === 'foreignExchange') return Boolean(fxPanel);
    if (item.action === 'periods') return Boolean(periodPanel);
    if (item.filter) return page === item.page && filter === item.filter;
    const financePanelOpen =
      approvalPanel ||
      commissionPanel ||
      allocationPanel ||
      fxPanel ||
      periodPanel;
    return (
      page === item.page &&
      !filter &&
      !(item.page === 'finance' && financePanelOpen)
    );
  };
  const navButton = (item) => {
    const label = navigationLabel(item);
    const hasPendingCount =
      item.action === 'approvals' && pendingApprovalCount !== null;
    return (
      <button
        key={item.id}
        className={navigationItemActive(item) ? 'active' : ''}
        onClick={() => activateNavigationItem(item)}
        title={label}
        aria-label={
          hasPendingCount
            ? `${label}: ${pendingApprovalCount} ${t('pending')}`
            : label
        }
      >
        <Icon name={item.icon} />
        <span>{label}</span>
        {hasPendingCount && (
          <b className="nav-badge" aria-hidden="true">
            {pendingApprovalCount}
          </b>
        )}
      </button>
    );
  };
  const visibleRows = data?.rows ?? [];
  const visibleColumns = columns[page]?.filter(
    (column) =>
      user.role !== 'AGENCY' ||
      !['value', 'cost', 'paid', 'actorId', 'parentId'].includes(column),
  );
  const derivedTable = ['balances', 'reports', 'reconciliation'].includes(page);
  const sortable = (key) =>
    !derivedTable &&
    !relation[key] &&
    !['entries', 'actorId', 'partyId'].includes(key) &&
    !(page === 'networks' && key === 'available');
  async function exportRecords(kind) {
    setError('');
    setBusy(true);
    try {
      const labels = { ...data.labels };
      let records = visibleRows;
      if (kind === 'xlsx' && page !== 'reconciliation') {
        if (data.total > 10000) throw Error(t('narrowExport'));
        records = [];
        for (let index = 1; index <= 100; index++) {
          const batch = await call(recordPath(index, 100));
          records.push(...batch.rows);
          Object.assign(labels, batch.labels);
          if (records.length >= batch.total) break;
        }
      }
      const headers = visibleColumns.map(t);
      const rows = records.map((row) =>
        visibleColumns.map((key) => display(key, row[key], labels)),
      );
      if (kind === 'xlsx') {
        downloadXlsx({
          filename: `${page}.xlsx`,
          sheetName: t(page),
          headers,
          rows,
        });
        return;
      }
      const cell = (value) =>
        '"' +
        String(value ?? '')
          // Spreadsheet software may ignore leading control characters.
          // eslint-disable-next-line no-control-regex
          .replace(/^([\s\u0000-\u001f]*[=+@-])/, "'$1")
          .replaceAll('"', '""') +
        '"';
      const csv = [headers, ...rows]
        .map((row) => row.map(cell).join(','))
        .join('\r\n');
      const url = URL.createObjectURL(
        new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `${page}-page-${number}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const filterOptions =
    page === 'sales'
      ? ['DRAFT', 'PENDING', 'SUCCESS', 'FAILED', 'CANCELLED']
      : [
            'networks',
            'agencies',
            'branches',
            'sims',
            'customers',
            'suppliers',
            'employees',
            'users',
            'stocks',
          ].includes(page)
        ? ['active', 'inactive']
        : page === 'finance'
          ? ['AFN', 'USD', ...financeKinds]
          : ['journals', 'balances', 'reports'].includes(page)
            ? ['AFN', 'USD']
            : [];
  const networkStockOptions = (key) => {
    const rows = lookups[relation[key]] ?? [];
    if (page === 'finance' && key === 'agencyId')
      return rows.filter((row) => row.branchId === form.branchId);
    if (
      !networkFilter ||
      !['stockId', 'sourceId', 'destinationId'].includes(key)
    )
      return rows;
    const sims = new Set(
      (lookups.sims ?? [])
        .filter((s) => s.networkId === networkFilter)
        .map((s) => s.id),
    );
    return rows.filter((r) => sims.has(r.simId));
  };
  const matches = navigationItems.filter((item) =>
    navigationLabel(item).toLowerCase().includes(navQuery.toLowerCase()),
  );
  const formBody = form ? (
    <form onSubmit={submit}>
      <div className="form-grid">
        {inlineForm && ['sales', 'purchases', 'transfers'].includes(page) && (
          <label className="wide">
            {t('catalogSelect')}
            <select
              value={networkFilter}
              onChange={(e) => {
                setNetworkFilter(e.target.value);
                setForm({
                  ...form,
                  ...(page === 'transfers'
                    ? { sourceId: '', destinationId: '' }
                    : { stockId: '' }),
                });
              }}
            >
              <option value="">{t('all')}</option>
              {(lookups.networks ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {Object.keys(form)
          .filter(
            (k) =>
              !k.startsWith('_') &&
              k !== 'permissions' &&
              !(
                page === 'users' &&
                ((k === 'branchId' && form.role !== 'BRANCH_MANAGER') ||
                  (k === 'agencyId' && form.role !== 'AGENCY'))
              ),
          )
          .map((k) => (
            <label
              key={k}
              className={`${k === 'reference' || k === 'note' ? 'wide ' : ''}${fieldErrors[k] ? 'has-field-error' : ''}`}
            >
              {t(k)}
              {relation[k] ||
              [
                'kind',
                'status',
                'currency',
                'role',
                'partyId',
                'active',
              ].includes(k) ? (
                <select
                  required={
                    k === 'partyId'
                      ? /^(CUSTOMER_|SUPPLIER_|SALARY_|EMPLOYEE_|COMMISSION_PAYOUT)/.test(
                          form.kind ?? '',
                        )
                      : k === 'branchId'
                        ? form.role === 'BRANCH_MANAGER' ||
                          ['agencies', 'stocks'].includes(page)
                        : k === 'agencyId'
                          ? form.role === 'AGENCY'
                          : !['parentId', 'employeeId', 'active'].includes(k)
                  }
                  value={form[k]}
                  aria-invalid={Boolean(fieldErrors[k])}
                  aria-describedby={fieldErrors[k] ? `transaction-error-${k}` : undefined}
                  onChange={(e) => {
                    setFieldErrors((current) => { const next = { ...current }; delete next[k]; return next; });
                    setForm({
                      ...form,
                      [k]: e.target.value,
                      ...(page === 'users' && k === 'role' && !form._id
                        ? { permissions: defaultPermissionsForRole(e.target.value) }
                        : {}),
                      ...(page === 'finance' && k === 'branchId' ? { agencyId: '' } : {}),
                      ...(k === 'kind' && page === 'finance'
                        ? { partyId: '', currency: 'AFN' }
                        : {}),
                    });
                  }}
                >
                  <option value="">—</option>
                  {(relation[k]
                    ? networkStockOptions(k)
                    : k === 'partyId'
                      ? ((form.kind === 'COMMISSION_PAYOUT'
                          ? lookups.commissionTargets
                          : lookups[
                              form.kind?.startsWith('CUSTOMER')
                                ? 'customers'
                                : form.kind?.startsWith('SUPPLIER')
                                  ? 'suppliers'
                                  : [
                                        'SALARY_ACCRUAL',
                                        'SALARY_PAYMENT',
                                        'EMPLOYEE_ADVANCE',
                                      ].includes(form.kind)
                                    ? 'employees'
                                    : 'none'
                            ]) ?? [])
                      : k === 'currency'
                        ? ['AFN', 'USD'].map((x) => ({ id: x, name: x }))
                        : k === 'role'
                          ? roles.map((x) => ({ id: x, name: x }))
                          : k === 'active'
                            ? [
                                { id: 'true', name: 'active' },
                                { id: 'false', name: 'inactive' },
                              ]
                            : k === 'kind'
                              ? (page === 'finance'
                                  ? financeKinds
                                  : ['TOPUP', 'M2U', 'INTERNET']
                                ).map((x) => ({ id: x, name: x }))
                              : ['SUCCESS', 'FAILED'].map((x) => ({
                                  id: x,
                                  name: t(x),
                                }))
                  ).map((x) => (
                    <option key={x.id} value={x.id}>
                      {relation[k] || k === 'partyId'
                        ? (x.name ?? x.code ?? x.number ?? x.id)
                        : t(x.name ?? x.code ?? x.number ?? x.id)}
                    </option>
                  ))}
                </select>
              ) : (
                ['password', 'currentPassword'].includes(k) ? <PasswordInput t={t} name={k} required={k === 'password' ? !form._id || form._password : true} minLength={k === 'password' ? 12 : undefined} value={form[k]} aria-invalid={Boolean(fieldErrors[k])} aria-describedby={fieldErrors[k] ? `transaction-error-${k}` : undefined} onChange={(e) => { setFieldErrors((current) => { const next = { ...current }; delete next[k]; return next; }); setForm({ ...form, [k]: e.target.value }); }} autoComplete="new-password" /> : <input
                  type={
                    k === 'email'
                        ? 'email'
                        : k === 'phone' || k === 'destination'
                          ? 'tel'
                          : 'text'
                  }
                  required={
                    k === 'password'
                      ? !form._id || form._password
                      : ![
                          'phone',
                          'province',
                          'district',
                          'agencyId',
                          'parentId',
                        ].includes(k)
                  }
                  pattern={
                    k === 'destination' || k === 'phone'
                      ? undefined
                      : amounts.has(k)
                      ? '[0-9]{1,12}(\\.[0-9]{1,2})?'
                      : undefined
                  }
                  minLength={k === 'password' ? 12 : undefined}
                  readOnly={k === 'reference' || (page === 'users' && Boolean(form._id) && k === 'email')}
                  value={form[k]}
                  aria-invalid={Boolean(fieldErrors[k])}
                  aria-describedby={fieldErrors[k] ? `transaction-error-${k}` : undefined}
                  onChange={(e) => {
                    setFieldErrors((current) => { const next = { ...current }; delete next[k]; return next; });
                    if (k === 'phone' || k === 'destination') e.currentTarget.setCustomValidity(isValidPhone(e.currentTarget.value, k === 'destination') ? '' : t('invalidPhoneField'));
                    setForm({
                      ...form,
                      [k]: e.target.value,
                      ...(k === 'kind' && page === 'finance'
                        ? { partyId: '', currency: 'AFN' }
                        : {}),
                    });
                  }}
                  inputMode={amounts.has(k) ? 'decimal' : (k === 'phone' || k === 'destination') ? 'tel' : 'text'}
                  autoComplete={k === 'phone' || k === 'destination' ? 'tel' : undefined}
                  dir={k === 'phone' || k === 'destination' ? 'ltr' : undefined}
                />
              )}
              {fieldErrors[k] && <small className="field-error" id={`transaction-error-${k}`} role="alert">{t(fieldErrors[k])}</small>}
            </label>
          ))}
      </div>
      {page === 'users' && (
        <fieldset className="user-permissions wide">
          <legend>{t('moduleAccess')}</legend>
          <p>{form.role === 'ADMIN' ? t('adminFullAccess') : t('dashboardAlwaysAvailable')}</p>
          <div className="user-permissions-grid">
            {userPermissionItems.map((item) => (
              <label key={item.key}>
                <input
                  type="checkbox"
                  disabled={form.role === 'ADMIN'}
                  checked={(form.permissions ?? []).includes(item.key)}
                  onChange={(event) => setForm({
                    ...form,
                    permissions: event.target.checked
                      ? [...new Set([...(form.permissions ?? []), item.key])]
                      : (form.permissions ?? []).filter((permission) => permission !== item.key),
                  })}
                />
                {t(item.label)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language)}</p>}
      <div className="form-actions tools">
        <button type="button" onClick={() => ['sales', 'purchases'].includes(page) ? closeTransactionModal() : setForm(null)}>
          {t('cancel')}
        </button>
        {inlineForm && page === 'sales' && (
          <button type="submit" value="draft" disabled={busy}>
            {t('saveDraft')}
          </button>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {inlineForm && page === 'sales' ? t('submitRequest') : t('save')}
        </button>
      </div>
    </form>
  ) : null;
  return (
    <div
      className={`shell ${!isMobile && collapsed ? 'collapsed' : ''} ${isMobile && mobileSidebarOpen ? 'mobile-sidebar-open' : ''}`}
    >
      <aside id="app-sidebar" inert={isMobile && !mobileSidebarOpen}>
        <div className="sidebar-heading">
          <SidebarBrand branding={branding} />
          <button
            ref={sidebarClose}
            type="button"
            className="mobile-sidebar-close"
            aria-label={t('closeSidebar')}
            onClick={closeMobileSidebar}
          >
            <Icon name="close" />
          </button>
        </div>
        <nav>
          {navButton(dashboardItem)}
          {visibleGroups.map(([g, items]) => (
            <div className="nav-group" key={g}>
              <button
                className="nav-group-title"
                onClick={() =>
                  setClosed((current) => ({ ...current, [g]: !current[g] }))
                }
                aria-expanded={!closed[g]}
                aria-label={t(g)}
                title={t(g)}
              >
                <span>{t(g)}</span>
                <Icon name="chevron" size={14} />
              </button>
              <div
                className={'nav-children ' + (closed[g] ? 'group-closed' : '')}
              >
                {items.map(navButton)}
              </div>
            </div>
          ))}
        </nav>
        <div className="sidebar-profile">
          <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <b>{user.name}</b>
            <small>{t(user.role)}</small>
          </div>
        </div>
      </aside>
      {isMobile && mobileSidebarOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMobileSidebar}
        />
      )}
      <main inert={isMobile && mobileSidebarOpen}>
        <header>
          <button
            ref={sidebarToggle}
            type="button"
            aria-controls="app-sidebar"
            aria-expanded={sidebarExpanded}
            aria-label={t(sidebarExpanded ? 'closeSidebar' : 'openSidebar')}
            title={t(sidebarExpanded ? 'closeSidebar' : 'openSidebar')}
            onClick={toggleSidebar}
          >
            <Icon name="menu" />
          </button>
          <strong className="header-title">{t(page)}</strong>
          <div className="nav-search" ref={navSearchRef}>
            <Icon name="search" />
            <input
              aria-label={t('findPage')}
              placeholder={t('findPage')}
              value={navQuery}
              onFocus={() => setNavOpen(true)}
              onChange={(e) => {
                setNavQuery(e.target.value);
                setNavOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNavOpen(false);
                if (e.key === 'Enter' && matches.length)
                  activateNavigationItem(matches[0]);
              }}
            />
            {navOpen && (
              <div className="nav-results">
                {matches.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => activateNavigationItem(item)}
                  >
                    <Icon name={item.icon} />
                    {navigationLabel(item)}
                  </button>
                ))}
                <button onClick={() => setNavOpen(false)}>{t('cancel')}</button>
              </div>
            )}
          </div>
          <div className="header-right">
            {controls}
            <div className="account-menu-wrapper">
              <button
                type="button"
                className="avatar account-menu-toggle"
                title={t('profile')}
                aria-label={t('profile')}
                onClick={() => {
                  // Open the dedicated profile page, not an account popover or a stale overlay.
                  setSecurity(null);
                  setConfirmation(null);
                  setForm(null);
                  setDetail(null);
                  go('profile');
                }}
              >
                {user.name.slice(0, 2).toUpperCase()}
              </button>
            </div>
            <button
              onClick={async () => {
                try {
                  await call('logout', {});
                } finally {
                  setToken('');
                  setUser(null);
                  setData(null);
                  setPage('dashboard');
                  setForm(null);
                  setConfirmation(null);
                  setSecurity(null);
                }
              }}
            >
              <Icon name="logout" />
              <span className="logout-label">{t('logout')}</span>
            </button>
          </div>
        </header>
        <section className="content">
          <div
            className={`page-title ${page === 'dashboard' ? 'dashboard-title' : ''}`}
          >
            <div>
              <small>AFGHAN POWER / M2U</small>
              <h1>{t(page === 'system-settings' ? 'systemSettings' : page)}</h1>
              {page !== 'dashboard' && workspaceCopy[page]?.[
                language === 'ps-AF' ? 1 : language === 'fa-AF' ? 2 : 0
              ] && (
                <p className="page-description">
                  {workspaceCopy[page][
                    language === 'ps-AF' ? 1 : language === 'fa-AF' ? 2 : 0
                  ]}
                </p>
              )}
              {page === 'statements' && ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER', 'AGENCY'].includes(user.role) && <button disabled={busy} onClick={chooseAgencyStatement}>{t('agencyFinancialStatement')}</button>}
            </div>
            <div className="tools">
              {page !== 'dashboard' && page !== 'system-settings' && (
                <button
                  className="dashboard-refresh"
                  type="button"
                  title={t('refresh')}
                  aria-label={t('refresh')}
                  disabled={busy}
                  onClick={load}
                >
                  <Icon name="sync" size={18} />
                </button>
              )}
              {pages[page]?.length > 0 && writable(user?.role, page) && (
                <button className="primary" onClick={openForm}>
                  <Icon name="plus" size={18} />
                  {t(
                    page === 'sales'
                      ? 'newSale'
                      : page === 'purchases'
                        ? 'newPurchase'
                        : page === 'finance'
                          ? 'newPayment'
                          : 'add',
                  )}
                </button>
              )}
              {page === 'users' && user?.role === 'ADMIN' && (
                <button type="button" onClick={openLegacy}>
                  {t('legacyAssignments')}
                </button>
              )}
              {page === 'finance' &&
                ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(
                  user?.role,
                ) && (
                  <button type="button" onClick={openApprovalPanel}>
                    {t('approvals')}
                  </button>
                )}
              {page !== 'dashboard' && page !== 'stock-adjustments' && data?.rows && (
                <button disabled={busy} onClick={() => exportRecords('csv')}>
                  <Icon name="download" size={17} />
                  CSV
                </button>
              )}
              {page === 'finance' &&
                ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(
                  user?.role,
                ) && (
                  <button type="button" onClick={openCommissionPanel}>
                    {t('commissionSettings')}
                  </button>
                )}
              {page === 'finance' &&
                ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user?.role) && (
                  <button type="button" onClick={openAllocationPanel}>
                    {t('allocations')}
                  </button>
                )}
              {page === 'finance' &&
                ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(
                  user?.role,
                ) && (
                  <button type="button" onClick={openFxPanel}>
                    {t('foreignExchange')}
                  </button>
                )}
              {page === 'finance' &&
                ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(
                  user?.role,
                ) && (
                  <button type="button" onClick={openPeriodPanel}>
                    {t('accountingPeriods')}
                  </button>
                )}
              {page !== 'dashboard' && page !== 'profile' && (
                <button onClick={() => window.print()}>
                  <Icon name="print" size={17} />
                  {t('print')}
                </button>
              )}
              {page !== 'dashboard' && page !== 'stock-adjustments' && data?.rows && (
                <>
                  <button disabled={busy} onClick={() => exportRecords('xlsx')}>
                    <Icon name="download" size={17} />
                    Excel
                  </button>
                  <button onClick={() => window.print()}>{t('pdf')}</button>
                </>
              )}
            </div>
          </div>
          {error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language)}</p>}
          {busy && <p>{t('loading')}</p>}
          {notice && (
            <p role="status" className="context-note">
              {notice}
            </p>
          )}
          {page === 'profile' && user && (
            <section className="panel personal-profile" aria-labelledby="profile-personal-information">
              <div className="personal-profile-heading">
                <span className="avatar personal-profile-avatar" aria-hidden="true">
                  {user.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="personal-profile-identity">
                  <h2>{user.name}</h2>
                  <p>{t(user.role)}</p>
                </div>
              </div>

              <div className="profile-section-heading">
                <h3 id="profile-personal-information">{t('profileDetails')}</h3>
              </div>
              <form
                className="profile-edit-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setBusy(true);
                  setError('');
                  setNotice('');
                  try {
                    const saved = await call('me/profile', profileDraft, token, 'PUT');
                    setUser(saved);
                    setProfileDraft({ name: saved.name, email: saved.email });
                    setNotice(t('saved'));
                  } catch (saveError) {
                    setError(saveError.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div className="profile-information-grid">
                  <label className="profile-field">
                    <span>{t('name')}</span>
                    <input
                      required
                      maxLength={160}
                      value={profileDraft.name}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, name: event.target.value }))}
                      autoComplete="name"
                    />
                  </label>
                  <label className="profile-field">
                    <span>{t('email')}</span>
                    <input
                      required
                      type="email"
                      maxLength={254}
                      value={profileDraft.email}
                      readOnly
                      autoComplete="email"
                    />
                  </label>
                  <div className="profile-meta-field">
                    <small>{t('role')}</small>
                    <strong>{t(user.role)}</strong>
                  </div>
                  <div className="profile-meta-field">
                    <small>{t('active')}</small>
                    <strong className={`profile-active-status ${user.active ? 'is-active' : 'is-inactive'}`}>
                      <span aria-hidden="true" />
                      {t(user.active ? 'active' : 'inactive')}
                    </strong>
                  </div>
                  {user.branchId && <div className="profile-meta-field"><small>{t('branchId')}</small><strong>{user.branchId}</strong></div>}
                  {user.agencyId && <div className="profile-meta-field"><small>{t('agencyId')}</small><strong>{user.agencyId}</strong></div>}
                  {user.employeeId && <div className="profile-meta-field"><small>{t('employeeId')}</small><strong>{user.employeeId}</strong></div>}
                </div>
                <div className="profile-edit-actions">
                  <button className="primary" type="submit" disabled={busy}>{t('save')}</button>
                </div>
              </form>

              <div className="profile-security-actions">
                <div className={`profile-verification-note ${user.emailVerified ? 'is-verified' : 'is-unverified'}`} role="status">
                  <Icon name={user.emailVerified ? 'check' : 'approvals'} size={17} />
                  <span>{t(user.emailVerified ? 'emailVerified' : 'emailNotVerified')}</span>
                </div>
                {user.role === 'ADMIN' && (
                  <p className="profile-admin-note">
                    <Icon name="approvals" size={16} />
                    {t('adminEmailOtpRequired')}
                  </p>
                )}
                <button
                  type="button"
                  className="profile-change-email"
                  onClick={() => {
                    setError('');
                    setSecurity({ mode: 'email-change' });
                  }}
                >
                  <Icon name="mail" size={17} />
                  {t('changeEmail')}
                </button>
              </div>
            </section>
          )}
          {page === 'backups' && user?.role === 'ADMIN' && (
            <section className="panel records-panel database-backups-panel">
              <div className="panel-heading">
                <h2>{t('databaseBackups')}</h2>
                <button className="primary" type="button" onClick={createBackup} disabled={busy || demoMode}>
                  <Icon name="download" size={17} />
                  {t(busy ? 'creatingBackup' : 'createBackup')}
                </button>
              </div>
              {demoMode && <p className="context-note" role="status">{t('disabledInDemo')}</p>}
              {backupRows[0] && <p className="context-note">{t('lastSuccessfulBackup')}: {formatDateTime(backupRows[0].createdAt)}</p>}
              <p className="context-note">{t('automaticSchedulingUnavailable')}</p>
              <p className="context-note">{t('backupContents')}</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>{t('createdAt')}</th><th>{t('size')}</th><th>{t('actions')}</th></tr></thead>
                  <tbody>
                    {backupRows.map((backup) => (
                      <tr key={backup.id}>
                        <td>{formatDateTime(backup.createdAt)}</td>
                        <td>{formatFileSize(backup.sizeBytes)}</td>
                        <td className="backup-actions"><button type="button" disabled={busy || demoMode} onClick={() => downloadBackup(backup)}><Icon name="download" size={16} />{t('downloadBackup')}</button><button type="button" disabled={busy || demoMode} onClick={() => { setSelectedRestore(backup.id); setRestoreResult(''); setRestorePhrase(''); }}>{t('restoreBackup')}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!backupRows.length && <p className="empty">{t('noBackups')}</p>}
              </div>
              {selectedRestore && !demoMode && <form className="restore-workflow" onSubmit={restoreBackup}>
                <h3>{t('restoreBackup')}</h3><p className="context-note">{t('restoreWarning')}</p>
                <label>{t('restoreConfirmation')}<input required value={restorePhrase} onChange={(event) => setRestorePhrase(event.target.value)} autoComplete="off" /></label>
        <label>{t('currentPassword')}<PasswordInput t={t} required maxLength={256} value={restorePassword} onChange={(event) => setRestorePassword(event.target.value)} autoComplete="current-password" /></label>
                <div className="tools"><button className="primary" type="submit" disabled={busy || restorePhrase !== 'RESTORE TO NEW DATABASE'}>{t('restoreBackup')}</button><button type="button" disabled={busy} onClick={() => setSelectedRestore('')}>{t('cancel')}</button></div>
              </form>}
              {restoreResult && <p className="context-note" role="status">{t('restoreComplete')} <strong dir="ltr">{restoreResult}</strong></p>}
            </section>
          )}
          {page === 'dashboard' && (
            <form
              className={`dashboard-filter-bar${dashboardPeriod === 'custom' ? ' is-custom' : ''}`}
              onSubmit={(event) => {
                event.preventDefault();
                if (from && to && from > to) {
                  setError(t('dateRangeInvalid'));
                  return;
                }
                setError('');
                setAppliedDates({ from, to });
              }}
            >
              <div className="dashboard-filter-period">
                <span className="dashboard-filter-icon"><Icon name="periods" size={22} /></span>
                <strong className="dashboard-filter-heading">{t('dashboardDate')}</strong>
                <div className="dashboard-filter-presets" role="group" aria-label={t('dashboardDate')}>
                  <button
                    type="button"
                    className={`dashboard-filter-option${dashboardPeriod === 'all' ? ' active' : ''}`}
                    aria-pressed={dashboardPeriod === 'all'}
                    onClick={() => {
                      setDashboardPeriod('all');
                      setFrom('');
                      setTo('');
                      setAppliedDates({ from: '', to: '' });
                    }}
                  >
                    <Icon name="infinity" size={17} />
                    {t('dashboardAllTime')}
                  </button>
                  <button
                    type="button"
                    className={`dashboard-filter-option${dashboardPeriod === 'last-month' ? ' active' : ''}`}
                    aria-pressed={dashboardPeriod === 'last-month'}
                    onClick={() => {
                      setDashboardPeriod('last-month');
                      setFrom('');
                      setTo('');
                      setAppliedDates({ from: '', to: '' });
                    }}
                  >
                    <Icon name="periods" size={17} />
                    {t('dashboardLastMonth')}
                  </button>
                  <button
                    type="button"
                    className={`dashboard-filter-option${dashboardPeriod === 'custom' ? ' active' : ''}`}
                    aria-pressed={dashboardPeriod === 'custom'}
                    onClick={() => setDashboardPeriod('custom')}
                  >
                    <Icon name="periods" size={17} />
                    {t('dashboardCustom')}
                  </button>
                </div>
              </div>
              {!!dashboardBranches.length &&
                ['ADMIN', 'MANAGER', 'AUDITOR'].includes(user.role) && (
                  <div className="dashboard-branch-filter">
                    <span className="dashboard-filter-icon branch-filter-icon"><Icon name="branches" size={22} /></span>
                    <label>
                      <strong>{t('branchId')}</strong>
                      <select
                        value={dashboardBranch}
                        onChange={(e) => setDashboardBranch(e.target.value)}
                        aria-label={t('branchId')}
                      >
                        <option value="">{t('all')}</option>
                        {dashboardBranches.map((branch) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              {dashboardPeriod === 'custom' && (
                <div className="dashboard-filter-custom">
                  <label>
                    {t('from')}
                    <input
                      type="date"
                      value={from}
                      onChange={(event) => setFrom(event.target.value)}
                      max={to || undefined}
                      required
                    />
                  </label>
                  <label>
                    {t('dashboardEndDate')}
                    <input
                      type="date"
                      value={to}
                      onChange={(event) => setTo(event.target.value)}
                      min={from || undefined}
                      required
                    />
                  </label>
                  <button className="primary dashboard-filter-apply" type="submit">
                    {t('apply')}
                  </button>
                </div>
              )}
            </form>
          )}
          {page === 'dashboard' && data?.series && (
            <Dashboard
              data={data}
              t={t}
              format={format}
              language={language}
              go={go}
              quick={quick}
              activate={activateNavigationItem}
              can={dashboardCan}
              health={health}
              user={user}
            />
          )}
          {page !== 'dashboard' && page !== 'profile' && page !== 'backups' &&
            !['balances', 'reconciliation', 'approval-settings', 'legacy-ledger-reconciliation', 'system-settings'].includes(page) && (
              <form
                className="tools date-filters"
                onSubmit={(event) => {
                  event.preventDefault();
                  setNumber(1);
                  setAppliedDates({ from, to });
                }}
              >
                <label>
                  {t('from')}
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label>
                  {t('throughDate')}
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
                <button type="submit">{t('apply')}</button>
              </form>
            )}
          {page === 'reconciliation' && data && (
            <p className="context-note">
              {t('value')} {formatMoney(data.inventoryValue)} ·{' '}
              {t('ledgerValue')} {formatMoney(data.ledgerValue)}
            </p>
          )}
          {page === 'statements' && data?.customers && (
            <section className="panel">
              <div className="panel-heading">
                <h2>{t('statements')}</h2>
              </div>
              <div className="metrics-grid">
                <div>
                  <small>{t('receivable')}</small>
                  <strong>{formatCurrency(data.receivable, 'AFN')}</strong>
                </div>
                <div>
                  <small>{t('customerAdvances')}</small>
                  <strong>{formatCurrency(data.customerAdvances, 'AFN')}</strong>
                </div>
                <div>
                  <small>{t('salesRevenue')}</small>
                  <strong>{formatCurrency(data.salesRevenue, 'AFN')}</strong>
                </div>
              </div>
              <p className="context-note">{t('statementLimit')}</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('name')}</th>
                      <th>{t('receivable')}</th>
                      <th>{t('customerAdvances')}</th>
                      <th>{t('details')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.customers.map((customer) => (
                      <tr key={customer.id}>
                        <td>{customer.name}</td>
                        <td>{formatMoney(customer.receivable)}</td>
                        <td>{formatMoney(customer.advance)}</td>
                        <td>
                          <button onClick={() => openStatement(customer.id)}>
                            {t('details')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {page !== 'dashboard' && page !== 'stock-adjustments' && data?.rows && (
            <PageStats page={page} data={data} t={t} format={formatMoney} />
          )}
          {page === 'journals' && data?.incomplete && <p role="status" className="context-note">{t('incompleteBranchLedger')}</p>}
          {page === 'stock-adjustments' && <StockAdjustments call={call} user={user} language={language} refreshBadge={refreshPendingApprovalCount} />}
          {page === 'system-settings' && user.role === 'ADMIN' && (
            <SystemSettings
              t={t}
              format={format}
              section={settingsSection}
              onSelect={setSettingsSection}
              openPage={go}
              demoMode={demoMode}
              onDirtyChange={setSettingsDirty}
              call={call}
              onSettingsSaved={(settings) => {
                setBranding({ systemName: settings.systemName, companyName: settings.companyName, logo: settings.logo });
                applyDisplayPreferences(settings);
              }}
              theme={themeMode}
              setTheme={setThemeMode}
              collapsed={collapsed}
              setCollapsed={setCollapsed}
              formatDateTime={formatDateTime}
            />
          )}
          {page === 'approval-settings' && <section className="panel"><p className="context-note">{t('pendingPolicyNotice')}</p>{approvalPolicyControls}</section>}
          {page === 'approvals' && approvalPanel && <section className="approval-summary-grid">{['PENDING','APPROVED','REJECTED','CANCELLED'].map((status)=> <article className="panel" key={status}><small>{t(status)}</small><strong>{approvalPanel.totals?.[status] ?? approvalPanel.requests.filter((row)=>row.status===status).length}</strong></article>)}</section>}
          {page === 'commissions' && commissionPanel && <><div className="commission-tabs" role="tablist" aria-label={t('commissions')}>{[['transactions','transactions'],['contracts','commissionContracts'],['settings','commissionPolicySettings']].map(([id,label])=><button type="button" role="tab" key={id} aria-selected={commissionTab===id} className={commissionTab===id?'active':''} onClick={()=>{setCommissionTab(id);setCommissionPage(1)}}>{t(label)}</button>)}</div>{commissionTab==='transactions' && <section className="panel"><div className="panel-heading"><h2>{t('transactions')}</h2><label className="table-search"><Icon name="search"/><input aria-label={t('search')} placeholder={t('search')} value={commissionSearch} onChange={(event)=>{setCommissionSearch(event.target.value);setCommissionPage(1)}}/></label></div><div className="table-wrap"><table><thead><tr><th>{t('reference')}</th><th>{t('targetType')}</th><th>{t('targetId')}</th><th>{t('amount')}</th><th>{t('createdAt')}</th></tr></thead><tbody>{commissionPanel.accruals.filter((row)=>`${row.saleReference} ${row.targetType} ${row.targetId}`.toLowerCase().includes(commissionSearch.trim().toLowerCase())).slice((commissionPage-1)*25,commissionPage*25).map(row=><tr key={row.id}><td>{row.saleReference}</td><td>{t(row.targetType)}</td><td>{row.targetId}</td><td>{formatCurrency(row.amount, 'AFN')}</td><td>{formatDateTime(row.createdAt)}</td></tr>)}</tbody></table>{!commissionPanel.accruals.filter((row)=>`${row.saleReference} ${row.targetType} ${row.targetId}`.toLowerCase().includes(commissionSearch.trim().toLowerCase())).length&&<p className="empty">{t('empty')}</p>}</div><div className="pagination"><button type="button" disabled={commissionPage<=1} onClick={()=>setCommissionPage((current)=>Math.max(1,current-1))}>{t('previous')}</button><span>{commissionPage} / {Math.max(1,Math.ceil(commissionPanel.accruals.filter((row)=>`${row.saleReference} ${row.targetType} ${row.targetId}`.toLowerCase().includes(commissionSearch.trim().toLowerCase())).length/25))}</span><button type="button" disabled={commissionPage>=Math.ceil(commissionPanel.accruals.filter((row)=>`${row.saleReference} ${row.targetType} ${row.targetId}`.toLowerCase().includes(commissionSearch.trim().toLowerCase())).length/25)} onClick={()=>setCommissionPage((current)=>current+1)}>{t('next')}</button></div></section>}</>}
          {page === 'legacy-ledger-reconciliation' && <LegacyLedgerReconciliation call={call} user={user} language={language} />}
          {page === 'networks' && data?.rows && (
            <NetworkWorkspace
              rows={visibleRows}
              t={t}
              format={format.currency}
              onSelect={setDetail}
            />
          )}{' '}
          {inlineForm && ['sales', 'purchases'].includes(page) && (
            <div className="transaction-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeTransactionModal(); }}>
              <section className="transaction-modal" role="dialog" aria-modal="true" aria-labelledby="transaction-modal-title" ref={transactionModal}>
                <header className="transaction-modal-header">
                  <h2 id="transaction-modal-title"><Icon name={page} />{t(page === 'sales' ? 'newSale' : 'newPurchase')}</h2>
                  <button type="button" disabled={busy} onClick={closeTransactionModal} aria-label={t('cancel')}><Icon name="close" /></button>
                </header>
                <div className="transaction-modal-content">
                  <div className="transaction-modal-form">
                    {(lookups.stocks ?? []).length === 0 && <p className="context-note">{t('noStock')}</p>}
                    {formBody}
                  </div>
                  <TransactionSummary page={page} form={form} t={t} lookups={lookups} />
                </div>
              </section>
            </div>
          )}
          {inlineForm && !['sales', 'purchases'].includes(page) && (
            <section className="panel transaction-workspace">
              <div className="panel-heading">
                <h2>
                  <Icon name={page} />
                  {t(
                    {
                      sales: 'saleDetails',
                      purchases: 'purchaseDetails',
                      transfers: 'transferDetails',
                      finance: 'paymentDetails',
                    }[page],
                  )}
                </h2>
                <button onClick={() => setForm(null)} aria-label={t('cancel')}>
                  <Icon name="close" />
                </button>
              </div>
              <div className="transaction-layout">
                <div>
                  {['sales', 'purchases', 'transfers'].includes(page) &&
                    !(lookups.stocks ?? []).length && (
                      <p className="context-note">{t('noStock')}</p>
                    )}
                  {formBody}
                </div>
                <TransactionSummary
                  page={page}
                  form={form}
                  t={t}
                  lookups={lookups}
                />
              </div>
            </section>
          )}
          {page === 'agencies' && data?.rows && (
            <AgencyWorkspace
              rows={visibleRows}
              labels={data.labels}
              selected={agencySelected}
              onSelect={setAgencySelected}
              t={t}
              display={display}
            />
          )}
          {page !== 'dashboard' && page !== 'stock-adjustments' && data?.rows && (
            <div className="panel records-panel">
              <div className="panel-heading">
                <h2>
                  <Icon name={page} />
                  {t(page)} <small className="count">{data.total}</small>
                </h2>
                <div className="table-controls">
                  {filterOptions.length > 0 && (
                    <select
                      aria-label={t('filter')}
                      value={filter}
                      onChange={(e) => {
                        setNumber(1);
                        setFilter(e.target.value);
                      }}
                    >
                      <option value="">{t('all')}</option>
                      {filterOptions.map((v) => (
                        <option key={v} value={v}>
                          {t(v)}
                        </option>
                      ))}
                    </select>
                  )}
                  {page !== 'reconciliation' && (
                    <>
                      <div className="table-search">
                        <Icon name="search" />
                        <input
                          className="search"
                          placeholder={t('tableSearch')}
                          aria-label={t('tableSearch')}
                          value={query}
                          onChange={(e) => {
                            setNumber(1);
                            setQuery(e.target.value);
                          }}
                        />
                      </div>
                      <label>
                        {t('pageSize')}
                        <select
                          value={pageSize}
                          onChange={(e) => {
                            setNumber(1);
                            setPageSize(Number(e.target.value));
                          }}
                        >
                          {[10, 25, 50, 100].map((size) => (
                            <option key={size}>{size}</option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      {visibleColumns.map((k) => (
                        <th
                          key={k}
                          aria-sort={
                            sort.field === k
                              ? sort.order === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                        >
                          {sortable(k) ? (
                            <button
                              className="column-sort"
                              type="button"
                              onClick={() => {
                                setNumber(1);
                                setSort({
                                  field: k,
                                  order:
                                    sort.field === k && sort.order === 'asc'
                                      ? 'desc'
                                      : 'asc',
                                });
                              }}
                            >
                              {t(k)}
                              {sort.field === k
                                ? sort.order === 'asc'
                                  ? ' â†‘'
                                  : ' â†“'
                                : ''}
                            </button>
                          ) : (
                            t(k)
                          )}
                        </th>
                      ))}
                      <th>{t('actions')}</th>
                      {page === 'sales' && <th>{t('resolve')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((r) => (
                      <tr
                        key={r.id}
                        className={
                          page === 'agencies' && agencySelected === r.id
                            ? 'selected-row'
                            : ''
                        }
                      >
                        <td>
                          {(number - 1) * pageSize + data.rows.indexOf(r) + 1}
                        </td>
                        {visibleColumns.map((k) => (
                          <td key={k}>
                            {k === 'status' || k === 'active' ? (
                              <span
                                className={
                                  'status ' +
                                  (k === 'active'
                                    ? r[k]
                                      ? 'success'
                                      : 'failed'
                                    : String(r[k]).toLowerCase())
                                }
                              >
                                {display(k, r[k])}
                              </span>
                            ) : (
                              <>
                                {display(k, r[k])}
                                {k === 'kind' && r.reversed && (
                                  <span className="status">
                                    {t('reversed')}
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                        ))}
                        <td className="row-actions">
                          {r.pendingReversal && (
                            <span className="status">
                              {t('pendingApproval')}
                            </span>
                          )}
                          <button
                            className="icon-button action-view"
                            title={t('details')}
                            aria-label={t('details')}
                            onClick={() =>
                              page === 'agencies'
                                ? setAgencySelected(r.id)
                                : setDetail(r)
                            }
                          >
                            <Icon name="eye" size={17} />
                          </button>
                          {(editablePages.has(page) ||
                            (page === 'sales' && r.canEditDraft)) &&
                            writable(user?.role, page) && (
                              <>
                                {r.active === false && page !== 'sales' ? (
                                  <button
                                    className="action-restore"
                                    onClick={() => restoreRecord(r)}
                                  >
                                    {t('restore')}
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      className="icon-button action-edit"
                                      title={t('edit')}
                                      aria-label={t('edit')}
                                      onClick={() => editRecord(r)}
                                    >
                                      <Icon name="edit" size={17} />
                                    </button>
                                    <button
                                      className="icon-button action-delete"
                                      disabled={busy}
                                      title={t('delete')}
                                      aria-label={t('delete')}
                                      onClick={() => {
                                        setError('');
                                        setConfirmation({
                                          row: r,
                                          action: 'delete',
                                        });
                                      }}
                                    >
                                      <Icon name="trash" size={17} />
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                          {page === 'sales' && r.canEditDraft && (
                            <button
                              onClick={() => {
                                setError('');
                                setConfirmation({ row: r, action: 'submit' });
                              }}
                            >
                              {t('submitDraft')}
                            </button>
                          )}
                          {page === 'sales' &&
                            r.status === 'PENDING' &&
                            ['ADMIN', 'MANAGER'].includes(user.role) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setError('');
                                  setConfirmation({ row: r, action: 'cancel' });
                                }}
                              >
                                {t('cancelSale')}
                              </button>
                            )}
                          {page === 'finance' &&
                            !r.reversed &&
                            !r.pendingReversal &&
                            ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(
                              user.role,
                            ) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setError('');
                                  setConfirmation({
                                    row: r,
                                    action: 'reverse',
                                  });
                                }}
                              >
                                {t('reverseFinance')}
                              </button>
                            )}
                          {['purchases', 'transfers'].includes(page) &&
                            !r.pendingReversal &&
                            ['ADMIN', 'MANAGER'].includes(user.role) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setError('');
                                  setConfirmation({
                                    row: r,
                                    action: 'reverse',
                                  });
                                }}
                              >
                                {t('reverseFinance')}
                              </button>
                            )}
                        </td>
                        {page === 'sales' && (
                          <td>
                            {r.status === 'SUCCESS' && ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user?.role) && <button type="button" onClick={() => setConfirmation({ row: r, action: 'sale-reverse' })}>{t('reverseSuccessfulSale')}</button>}
                            {r.status === 'PENDING' &&
                              ['ADMIN', 'MANAGER'].includes(user?.role) && (
                                <button
                                  onClick={() =>
                                    setForm({
                                      _id: r.id,
                                      _resolve: true,
                                      status: '',
                                      providerReference: '',
                                    })
                                  }
                                >
                                  {t('resolve')}
                                </button>
                              )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!visibleRows.length && <p className="empty">{t('empty')}</p>}
              </div>
              {page !== 'reconciliation' && (
                <footer>
                  <button
                    disabled={number === 1}
                    onClick={() => setNumber(number - 1)}
                  >
                    {t('prev')}
                  </button>
                  <span>
                    {number} / {Math.max(1, Math.ceil(data.total / pageSize))}
                  </span>
                  <button
                    disabled={number * pageSize >= data.total}
                    onClick={() => setNumber(number + 1)}
                  >
                    {t('next')}
                  </button>
                </footer>
              )}
            </div>
          )}
          {detail && (
            <div className="overlay" onClick={() => setDetail(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>
                    {t(page)} · {t('details')}
                  </h2>
                  <button
                    onClick={() => setDetail(null)}
                    aria-label={t('cancel')}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <div className="detail-grid">
                  {visibleColumns.map((k) => (
                    <div key={k}>
                      <small>{t(k)}</small>
                      <b>{display(k, detail[k])}</b>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
          {agencyStatementChoices && <div className="overlay" onClick={() => setAgencyStatementChoices(null)}><section className="dialog" role="dialog" aria-modal="true" aria-label={t('agencyFinancialStatement')} onClick={(event) => event.stopPropagation()}>
            <div className="panel-heading"><h2>{t('agencyFinancialStatement')}</h2><button aria-label={t('cancel')} onClick={() => setAgencyStatementChoices(null)}><Icon name="close" /></button></div>
            {error && <p role="alert" className="error">{errorText({ message: error, status: error?.status }, language)}</p>}
            {agencyStatementChoices.map((agency) => <button key={agency.id} disabled={busy} onClick={() => openAgencyStatement(agency.id)}>{agency.name}</button>)}
          </section></div>}
          {agencyStatement && <div className="overlay" onClick={() => setAgencyStatement(null)}><section className="dialog" role="dialog" aria-modal="true" aria-label={t('agencyFinancialStatement')} onClick={(event) => event.stopPropagation()}>
            <div className="panel-heading"><h2>{agencyStatement.agency.name}</h2><button aria-label={t('cancel')} onClick={() => setAgencyStatement(null)}><Icon name="close" /></button></div>
            <div className="metrics-grid">{format.currencyOrder.map((code) => <div key={code}><small>{t('CASH')} {currencyLabel(code)}</small><strong>{formatMoney(code === 'AFN' ? agencyStatement.cash : agencyStatement.cashUsd)}</strong></div>)}<div><small>{t('receivable')}</small><strong>{formatCurrency(agencyStatement.receivable, 'AFN')}</strong></div><div><small>{t('customerAdvances')}</small><strong>{formatCurrency(agencyStatement.customerAdvances, 'AFN')}</strong></div></div>
            <p className="context-note">{t('agencyStatementLimit')}</p>
            <div className="table-wrap"><table><thead><tr><th>{t('reference')}</th><th>{t('account')}</th><th>{t('currency')}</th><th>{t('debit')}</th><th>{t('credit')}</th></tr></thead><tbody>{agencyStatement.entries.map((entry) => <tr key={entry.id}><td>{entry.journal.reference}</td><td>{t(entry.account)}</td><td>{currencyLabel(entry.journal.currency)}</td><td>{formatMoney(entry.debit)}</td><td>{formatMoney(entry.credit)}</td></tr>)}</tbody></table></div>
          </section></div>}
          {statementDetail && (
            <div className="overlay" onClick={() => setStatementDetail(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('statements')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{statementDetail.customer.name}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setStatementDetail(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <p>
                  {t('receivable')}: {formatMoney(statementDetail.receivable)}{' '}
                  AFN · {t('customerAdvances')}:{' '}
                  {formatCurrency(statementDetail.advance, 'AFN')}
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('reference')}</th>
                        <th>{t('kind')}</th>
                        <th>{t('debit')}</th>
                        <th>{t('credit')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statementDetail.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.journal.reference}</td>
                          <td>{entry.account}</td>
                          <td>{formatMoney(entry.debit)}</td>
                          <td>{formatMoney(entry.credit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
          {form && !inlineForm && (
            <div className="overlay">
              <section className="dialog" role="dialog" aria-modal="true">
                <div className="panel-heading">
                  <h2>
                    {form._password
                      ? t('changePassword')
                      : form._resolve
                        ? t('resolve')
                        : form._id
                          ? t('edit')
                          : t('add')}{' '}
                    · {t(page)}
                  </h2>
                  <button
                    onClick={() => setForm(null)}
                    aria-label={t('cancel')}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {formBody}
              </section>
            </div>
          )}
          {security && (
            <div className="overlay" onClick={() => setSecurity(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('changeEmail')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{t('changeEmail')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setSecurity(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {security.mode === 'email-change' ? (
                  <form onSubmit={securityAction} className="form-grid">
                    <label className="wide">{t('email')}<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                    <label className="wide">{t('currentPassword')}<PasswordInput t={t} name="password" required maxLength={256} autoComplete="current-password" /></label>
                    {error && <p role="alert" className="error wide">{errorText({ message: error, status: error?.status }, language)}</p>}
                    <button className="primary wide" disabled={busy}>{t('changeEmail')}</button>
                  </form>
                ) : (
                  <form onSubmit={securityAction} className="form-grid">
                    <p className="wide">{t(security.purpose === 'EMAIL_CHANGE_OLD' ? 'verifyOldEmail' : 'verifyNewEmail')}</p>
                    <p className="wide">{t('emailOtpSent').replace('{email}', security.maskedEmail)}</p>
                    <p className="wide">{t('emailOtpExpires').replace('{time}', `${Math.floor(emailOtpCountdown.expires / 60)}:${String(emailOtpCountdown.expires % 60).padStart(2, '0')}`)}</p>
                    <label className="wide">{t('emailOtpCode')}<input key={security.challenge} name="code" required type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} dir="ltr" autoComplete="one-time-code" /></label>
                    {error && <p role="alert" className="error wide">{errorText({ message: error, status: error?.status }, language)}</p>}
                    <div className="tools wide">
                      <button className="primary" disabled={busy || emailOtpCountdown.expires === 0}>{t('verifyLogin')}</button>
                      <button type="button" disabled={busy || emailOtpCountdown.resend > 0} onClick={resendSecurityOtp}>{emailOtpCountdown.resend > 0 ? t('emailOtpResendIn').replace('{time}', `${Math.floor(emailOtpCountdown.resend / 60)}:${String(emailOtpCountdown.resend % 60).padStart(2, '0')}`) : t('emailOtpResend')}</button>
                      <button type="button" disabled={busy} onClick={() => setSecurity(null)}>{t('cancel')}</button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          )}
          {legacy && (
            <div className="overlay" onClick={() => setLegacy(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('legacyAssignments')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{t('legacyAssignments')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setLegacy(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <p>{t('legacyWarning')}</p>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                {[
                  ['users', legacy.users],
                  ['customers', legacy.customers],
                ].map(([type, rows]) => (
                  <div key={type}>
                    <h3>{t(type)}</h3>
                    {rows.length === 0 && <p>{t('empty')}</p>}
                    {rows.map((record) => (
                      <form
                        key={record.id}
                        className="form-grid"
                        onSubmit={(e) => assignLegacy(e, type, record.id)}
                      >
                        <strong className="wide">
                          {record.name} {record.email ?? ''}
                        </strong>
                        {(type === 'customers' ||
                          record.role === 'BRANCH_MANAGER') && (
                          <label>
                            {t('branchId')}
                            <select name="branchId" required defaultValue="">
                              <option value="">—</option>
                              {legacy.branches
                                .filter((branch) => branch.active)
                                .map((branch) => (
                                  <option key={branch.id} value={branch.id}>
                                    {branch.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        )}
                        {(type === 'customers' || record.role === 'AGENCY') && (
                          <label>
                            {t('agencyId')}
                            <select
                              name="agencyId"
                              required={record.role === 'AGENCY'}
                              defaultValue=""
                            >
                              <option value="">—</option>
                              {legacy.agencies
                                .filter((agency) => agency.active)
                                .map((agency) => (
                                  <option key={agency.id} value={agency.id}>
                                    {agency.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        )}
                        <label className="wide">
                          {t('reason')}
                          <input name="reason" autoComplete="new-password" required maxLength={500} />
                        </label>
                        <button disabled={busy} className="primary">
                          {t('assign')}
                        </button>
                      </form>
                    ))}
                  </div>
                ))}
              </section>
            </div>
          )}
          {approvalPanel && page === 'approvals' && (
            <div className="approval-page">
              <section
                className="approval-workspace"
              >
                <div className="panel-heading">
                  <h2>{t('approvals')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setApprovalPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <p>{t('separation')}</p>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                <div className="approval-tools">
                  <form className="table-search" onSubmit={searchApprovals}>
                    <Icon name="search" />
                    <input aria-label={t('search')} value={approvalSearch} onChange={(event) => setApprovalSearch(event.target.value)} placeholder={t('search')} />
                    <button type="submit" disabled={busy}>{t('search')}</button>
                  </form>
                  <label>
                  {t('approvalStatus')}
                  <select
                    value={approvalStatusFilter}
                    onChange={(event) =>
                      changeApprovalStatusFilter(event.target.value)
                    }
                  >
                    {[
                      'PENDING',
                      'APPROVED',
                      'REJECTED',
                      'CANCELLED',
                      'ALL',
                    ].map((status) => (
                      <option key={status} value={status}>
                        {t(status)}
                      </option>
                    ))}
                  </select>
                  </label>
                </div>
                {user.role === 'ADMIN' && <section aria-labelledby="registration-approval-heading">
                  <h3 id="registration-approval-heading">{t('pendingAccountRegistrations')} ({approvalPanel.registrationTotal ?? 0})</h3>
                  {(approvalPanel.registrations ?? []).length === 0 && <p>{t('empty')}</p>}
                  {(approvalPanel.registrations ?? []).map((applicant) => <article className="panel" key={applicant.id}>
                    <strong>{applicant.name}</strong>
                    <p>{applicant.email} · {applicant.phone}</p>
                    <small>{formatDateTime(applicant.createdAt)}</small>
                    {!demoMode && !approvalPanel.registrationReadOnly && (
                      <form className="form-grid settings-reauth" onSubmit={(event) => decideRegistration(event, applicant.id)}
                        onKeyDown={(event) => { if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault(); }}>
                        <ReauthenticationFields t={t} />
                        <div className="tools wide">
                          <button type="submit" value="reject" disabled={busy}>{t('reject')}</button>
                          <button type="submit" value="approve" className="primary" disabled={busy}>{t('approve')}</button>
                        </div>
                      </form>
                    )}
                  </article>)}
                </section>}
                <h3>{t('approvalHistory')}</h3>
                {approvalPanel.requests.length === 0 && <p>{t('empty')}</p>}
                {approvalPanel.requests.map((request) => (
                  <div key={request.id} className="panel">
                    <strong>{request.reference}</strong> ·{' '}
                    {request.kind === 'REVERSAL'
                      ? request.payload.operationType
                      : (request.payload.kind ?? request.kind)}{' '}
                    · {formatCurrency(request.amount, request.currency)}{' '}
                    <span className="status">
                      {t(
                        request.kind === 'REVERSAL' && request.reversalCompleted
                          ? 'reversed'
                          : request.status,
                      )}
                    </span>
                    {request.kind === 'REVERSAL' && (
                      <>
                        <p>
                          {t('originalTransaction')}:{' '}
                          {request.originalTransactionReference ||
                            request.payload.targetType}
                        </p>
                        <p>
                          {t('reversalTransaction')}:{' '}
                          {request.reversalTransactionReference}
                        </p>
                      </>
                    )}
                    {request.kind === 'REVERSAL' && request.payload.targetType === 'SALE' && <>
                      <p>{t('reason')}: {request.payload.reason}</p>
                      <p>{t('providerReference')}: {request.payload.providerReference}</p>
                      <p>{t('providerEvidence')}: {request.payload.evidenceReference}</p>
                      <p>{t('providerVerification')}: {request.providerVerificationRecorded ? t('verificationRecordedExecutionBlocked') : t('independentVerificationRequired')}</p>
                    </>}
                    {['LEDGER_ATTRIBUTION', 'CASH_OWNERSHIP'].includes(request.kind) && <>
                      <p>{t('originalTransaction')}: {request.payload.journalReference}</p>
                      <p>{t('attributionClassification')}: {request.payload.classification} · {request.payload.branchId || '—'} · {request.payload.agencyId || '—'}</p>
                      <p>{t('attributionEvidence')}: {request.payload.evidenceReference}</p>
                      <p>{t('reason')}: {request.payload.reason}</p>
                    </>}
                    <p>
                      {t('requester')}: {request.requesterName}
                    </p>
                    {request.approverName && (
                      <p>
                        {t('approver')}: {request.approverName}
                      </p>
                    )}
                    <small>
                      {request.events
                        .map(
                          (event) =>
                            `${event.action}${event.actorName ? ` · ${event.actorName}` : ''} ${formatDateTime(event.createdAt)}`,
                        )
                        .join(' · ')}
                    </small>
                    {request.status === 'PENDING' &&
                      request.requesterId !== user.id &&
                      request.approverRoles.includes(user.role) && (
                        <form
                          className="form-grid"
                          onSubmit={(e) => decideApproval(e, request.id)}
                        >
                          <label className="wide">
                            {t('reason')}
                            <input name="reason" autoComplete="new-password" required maxLength={500} />
                          </label>
                          <div className="tools wide">
                            <button value="reject" disabled={busy}>
                              {t('reject')}
                            </button>
                            <button
                              value="approve"
                              className="primary"
                              disabled={busy}
                            >
                              {t('approve')}
                            </button>
                          </div>
                        </form>
                      )}
                    {request.status === 'PENDING' &&
                      request.requesterId === user.id && (
                        <form
                          className="form-grid"
                          onSubmit={(e) => decideApproval(e, request.id)}
                        >
                          <label className="wide">
                            {t('reason')}
                            <input name="reason" autoComplete="new-password" required maxLength={500} />
                          </label>
                          <button value="cancel" disabled={busy}>
                            {t('withdrawApproval')}
                          </button>
                        </form>
                      )}
                  </div>
                ))}
                <div className="pagination" aria-label={t('pagination')}>
                  <button type="button" disabled={busy || approvalPage <= 1} onClick={() => changeApprovalPage(approvalPage - 1)}>{t('previous')}</button>
                  <span>{approvalPage} / {Math.max(1, Math.ceil((approvalPanel.total ?? approvalPanel.requests.length) / 25))}</span>
                  <button type="button" disabled={busy || approvalPage >= Math.ceil((approvalPanel.total ?? 0) / 25)} onClick={() => changeApprovalPage(approvalPage + 1)}>{t('next')}</button>
                </div>
              </section>
            </div>
          )}
          {commissionPanel && page === 'commissions' && (
            <div className="commission-page">
              <section
                className="commission-workspace"
              >
                <div className="panel-heading">
                  <h2>{t(commissionTab === 'transactions' ? 'transactions' : commissionTab === 'contracts' ? 'commissionContracts' : 'commissionPolicySettings')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setCommissionPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                {user.role === 'ADMIN' && (
                  <>
                    {commissionTab === 'settings' && <form
                      key={commissionPanel.policy.updatedAt ?? 'default'}
                      className="form-grid"
                      onSubmit={saveCommissionPolicy}
                    >
                      <label className="wide">
                        <input
                          type="checkbox"
                          name="enabled"
                          defaultChecked={commissionPanel.policy.enabled}
                        />{' '}
                        {t('automaticCommission')}
                      </label>
                      <label>
                        {t('basis')}
                        <select
                          name="basis"
                          required
                          defaultValue={commissionPanel.policy.basis ?? ''}
                        >
                          <option value="">—</option>
                          {['SALE_PRICE', 'GROSS_MARGIN'].map((basis) => (
                            <option key={basis} value={basis}>
                              {t(basis)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('rounding')}
                        <select
                          name="rounding"
                          required
                          defaultValue={commissionPanel.policy.rounding ?? ''}
                        >
                          <option value="">—</option>
                          {['FLOOR', 'HALF_UP'].map((rounding) => (
                            <option key={rounding} value={rounding}>
                              {t(rounding)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="wide">
                        {t('reason')}
                        <input name="reason" autoComplete="new-password" required maxLength={500} />
                      </label>
                      <label>
                        {t('password')}
                        <PasswordInput t={t} name="password" required autoComplete="current-password" />
                      </label>
                      <button className="primary" disabled={busy}>
                        {t('save')}
                      </button>
                    </form>}
                    {commissionTab === 'contracts' && <form
                      className="form-grid"
                      onSubmit={createCommissionContract}
                    >
                      <label>
                        {t('targetType')}
                        <select
                          name="targetType"
                          value={commissionTargetType}
                          onChange={(e) =>
                            setCommissionTargetType(e.target.value)
                          }
                        >
                          {['NETWORK', 'AGENCY', 'EMPLOYEE'].map((type) => (
                            <option key={type} value={type}>
                              {t(type)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('targetId')}
                        <select
                          name="targetId"
                          required
                          defaultValue=""
                          key={commissionTargetType}
                        >
                          <option value="">—</option>
                          {(commissionPanel.targets[commissionTargetType] ?? [])
                            .filter((target) => target.active)
                            .map((target) => (
                              <option key={target.id} value={target.id}>
                                {target.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        {t('rateBps')}
                        <input
                          name="rateBps"
                          type="number"
                          min="0"
                          max="10000"
                          step="1"
                          required
                        />
                      </label>
                      <label>
                        {t('reason')}
                        <input name="reason" autoComplete="new-password" required maxLength={500} />
                      </label>
                      <button className="primary" disabled={busy}>
                        {t('add')}
                      </button>
                    </form>}
                  </>
                )}
                {commissionTab === 'contracts' && commissionPanel.contracts.map((contract) => (
                  <div className="panel" key={contract.id}>
                    <strong>
                      {t(contract.targetType)} · {contract.targetName}
                    </strong>{' '}
                    · {contract.rateBps / 100}% · {t(contract.status)}
                    {['ADMIN', 'MANAGER'].includes(user.role) &&
                      ((contract.status === 'DRAFT' &&
                        contract.createdById !== user.id) ||
                        contract.status === 'APPROVED') && (
                        <form
                          className="form-grid"
                          onSubmit={(e) =>
                            decideCommissionContract(e, contract.id)
                          }
                        >
                          <label className="wide">
                            {t('reason')}
                            <input name="reason" autoComplete="new-password" required maxLength={500} />
                          </label>
                          <button
                            value={
                              contract.status === 'DRAFT'
                                ? 'approve'
                                : 'deactivate'
                            }
                            disabled={busy}
                          >
                            {t(
                              contract.status === 'DRAFT'
                                ? 'approve'
                                : 'inactive',
                            )}
                          </button>
                        </form>
                      )}
                  </div>
                ))}
              </section>
            </div>
          )}
          {allocationPanel && (
            <div className="overlay" onClick={() => setAllocationPanel(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('allocations')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{t('allocations')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setAllocationPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                <form className="form-grid" onSubmit={createAllocation}>
                  <label className="wide">
                    {t('invoice')}
                    <select
                      name="invoiceId"
                      required
                      value={allocationInvoiceId}
                      onChange={(e) => setAllocationInvoiceId(e.target.value)}
                    >
                      <option value="">—</option>
                      {allocationPanel.invoices.map((invoice) => (
                        <option key={invoice.id} value={invoice.id}>
                          {invoice.invoiceType} · {invoice.reference} ·{' '}
                          {formatCurrency(invoice.remaining, 'AFN')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input
                    type="hidden"
                    name="invoiceType"
                    value={
                      allocationPanel.invoices.find(
                        (invoice) => invoice.id === allocationInvoiceId,
                      )?.invoiceType ?? ''
                    }
                  />
                  <label>
                    {t('kind')}
                    <select
                      name="method"
                      value={allocationMethod}
                      onChange={(e) => setAllocationMethod(e.target.value)}
                    >
                      {['CASH', 'ADVANCE'].map((method) => (
                        <option key={method} value={method}>
                          {t(method)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {allocationMethod === 'ADVANCE' && (
                    <label>
                      {t('advanceSource')}
                      <select
                        name="sourceAdvanceId"
                        required
                        defaultValue=""
                        key={allocationInvoiceId}
                      >
                              <option value="">—</option>
                        {allocationPanel.advances
                          .filter(
                            (advance) =>
                              advance.partyId ===
                                allocationPanel.invoices.find(
                                  (invoice) =>
                                    invoice.id === allocationInvoiceId,
                                )?.partyId &&
                              advance.kind ===
                                (allocationPanel.invoices.find(
                                  (invoice) =>
                                    invoice.id === allocationInvoiceId,
                                )?.invoiceType === 'SALE'
                                  ? 'CUSTOMER_ADVANCE'
                                  : 'SUPPLIER_ADVANCE'),
                          )
                          .map((advance) => (
                            <option key={advance.id} value={advance.id}>
                              {advance.reference} ·{' '}
                              {formatCurrency(advance.remaining, 'AFN')}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <label>
                    {t('amount')}
                    <input
                      name="amount"
                      required
                      pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
                      inputMode="decimal"
                    />
                  </label>
                  <label>
                    {t('reference')}
                    <input
                      name="reference"
                      required
                      defaultValue={crypto.randomUUID()}
                    />
                  </label>
                  <button className="primary" disabled={busy}>
                    {t('save')}
                  </button>
                </form>
              </section>
            </div>
          )}
          {fxPanel && (
            <div className="overlay" onClick={() => setFxPanel(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('foreignExchange')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{t('foreignExchange')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setFxPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                {['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user.role) && (
                  <form className="form-grid" onSubmit={createFx}>
                    <label>
                      {t('branchId')}
                      <select name="branchId" value={fxBranch} onChange={(e) => setFxBranch(e.target.value)}>
                          <option value="">—</option>
                        {(lookups.branches ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                      </select>
                    </label>
                    <label key={fxBranch}>
                      {t('agencyId')}
                      <select name="agencyId" defaultValue="">
                          <option value="">—</option>
                        {(lookups.agencies ?? []).filter((agency) => agency.branchId === fxBranch).map((agency) => <option key={agency.id} value={agency.id}>{agency.name}</option>)}
                      </select>
                    </label>
                    <label>
                      {t('fromCurrency')}
                      <select name="fromCurrency" required defaultValue="USD">
                        <option>USD</option>
                        <option>AFN</option>
                      </select>
                    </label>
                    <label>
                      {t('toCurrency')}
                      <select name="toCurrency" required defaultValue="AFN">
                        <option>AFN</option>
                        <option>USD</option>
                      </select>
                    </label>
                    <label>
                      {t('fromAmount')}
                      <input
                        name="fromAmount"
                        required
                        pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
                        inputMode="decimal"
                      />
                    </label>
                    <label>
                      {t('toAmount')}
                      <input
                        name="toAmount"
                        required
                        pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
                        inputMode="decimal"
                      />
                    </label>
                    <label>
                      {t('reference')}
                      <input
                        name="reference"
                        required
                        defaultValue={crypto.randomUUID()}
                      />
                    </label>
                    <label>
                      {t('note')}
                      <input name="note" required maxLength={500} />
                    </label>
                    <button className="primary" disabled={busy}>
                      {t('save')}
                    </button>
                  </form>
                )}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('reference')}</th>
                        <th>{t('fromAmount')}</th>
                        <th>{t('toAmount')}</th>
                        <th>{t('effectiveRate')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fxPanel.rows.map((row) => (
                        <tr key={row.id}>
                          <td>{row.reference}</td>
                          <td>
                            {formatCurrency(row.fromAmount, row.fromCurrency)}
                          </td>
                          <td>
                            {formatCurrency(row.toAmount, row.toCurrency)}
                          </td>
                          <td>
                            {row.rateNumerator}/{row.rateDenominator}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
          {periodPanel && (
            <div className="overlay" onClick={() => setPeriodPanel(null)}>
              <section
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('accountingPeriods')}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="panel-heading">
                  <h2>{t('accountingPeriods')}</h2>
                  <button
                    type="button"
                    aria-label={t('cancel')}
                    onClick={() => setPeriodPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                {['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user.role) && (
                  <form className="form-grid" onSubmit={closePeriod}>
                    <label>
                      {t('periodStart')}
                      <input type="date" name="startsAt" required />
                    </label>
                    <label>
                      {t('periodEnd')}
                      <input type="date" name="endsAt" required />
                    </label>
                    <label className="wide">
                      {t('reason')}
                      <textarea name="reason" maxLength={500} required />
                    </label>
                    <button value="create" className="primary" disabled={busy}>{t('createPeriod')}</button>
                    {user.role === 'ADMIN' && <button value="close" className="primary" disabled={busy}>
                      {t('closePeriod')}
                    </button>}
                  </form>
                )}
                <p className="context-note">{t('periodCorrectionPolicy')}</p>
                {(periodPanel.plans ?? []).map((plan) => <section className="panel" key={plan.id}>
                  <strong>{formatDate(plan.startsAt.slice(0, 10))} — {formatDate(plan.endsAt.slice(0, 10))}</strong>
                  <p>{plan.reason}</p>
                  <span className="status">{t(plan.closedPeriodId ? 'APPROVED' : plan.closeRequestedById ? 'periodClosePending' : 'DRAFT')}</span>
                  {!plan.closedPeriodId && !plan.closeRequestedById && ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(user.role) && <form onSubmit={(event) => requestPeriodClose(event, plan.id)}>
                    <label>{t('reason')}<input name="reason" autoComplete="new-password" required maxLength={500} /></label>
                    <button disabled={busy}>{t('requestPeriodClose')}</button>
                  </form>}
                  {!plan.closedPeriodId && plan.closeRequestedById && plan.closeRequestedById !== user.id && user.role === 'ADMIN' && <form onSubmit={(event) => authorizePeriodClose(event, plan)}>
                    <p>{plan.closeReason}</p>
                    <label>{t('reason')}<input name="reason" autoComplete="new-password" required maxLength={500} /></label>
                    <button className="primary" disabled={busy}>{t('closePeriod')}</button>
                  </form>}
                </section>)}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('periodStart')}</th>
                        <th>{t('periodEnd')}</th>
                        <th>{t('reference')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodPanel.rows.map((row) => (
                        <tr key={row.id}>
                          <td>{formatDate(row.startsAt.slice(0, 10))}</td>
                          <td>{formatDate(row.endsAt.slice(0, 10))}</td>
                          <td>{row.reason}<details><summary>{t('details')}</summary>
                            <p>{row.id}</p><p>{row.closedById} · {formatDateTime(row.closedAt)}</p>
                            <table><thead><tr><th>{t('currency')}</th><th>{t('account')}</th><th>{t('debit')}</th><th>{t('credit')}</th></tr></thead><tbody>
                              {(row.snapshot?.lines ?? []).map((line) => <tr key={`${line.currency}:${line.account}`}><td>{currencyLabel(line.currency)}</td><td>{t(line.account)}</td><td>{formatMoney(line.debit)}</td><td>{formatMoney(line.credit)}</td></tr>)}
                            </tbody></table>
                          </details></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
          {confirmation && (
            <dialog
              ref={confirmationDialog}
              className="dialog confirmation-dialog"
              aria-labelledby="confirm-action-title"
              onCancel={() => setConfirmation(null)}
            >
              <form onSubmit={confirmAction}>
                <div className="panel-heading">
                  <h2 id="confirm-action-title">
                    {t(
                      {
                        delete: 'deleteConfirm',
                        cancel: 'cancelSale',
                        reverse: 'reverseFinance',
                        'sale-reverse': 'reverseSuccessfulSale',
                        submit: 'submitDraft',
                      }[confirmation.action],
                    )}
                  </h2>
                </div>
                <p>
                  {confirmation.row.name ??
                    confirmation.row.reference ??
                    confirmation.row.code ??
                    confirmation.row.number ??
                    confirmation.row.id}
                </p>
                {!['delete', 'submit'].includes(confirmation.action) && (
                  <label>
                    {t('reason')}
                    <textarea name="reason" required maxLength={500} />
                  </label>
                )}
                {confirmation.action === 'sale-reverse' && <>
                  <label>{t('providerReference')}<input name="providerReference" required maxLength={160} defaultValue={confirmation.row.providerReference ?? ''} /></label>
                  <label>{t('providerEvidence')}<input name="evidenceReference" required maxLength={200} /></label>
                  <label className="wide">{t('evidenceDigest')}<input name="evidenceDigest" required pattern="[a-fA-F0-9]{64}" minLength={64} maxLength={64} /></label>
                  <p className="wide">{t('independentVerificationRequired')}</p>
                </>}
                {error && (
                  <p role="alert" className="error">
                    {errorText({ message: error, status: error?.status }, language)}
                  </p>
                )}
                <div className="tools form-actions">
                  <button
                    type="button"
                    onClick={() => {
                      confirmationDialog.current?.close();
                      setConfirmation(null);
                    }}
                  >
                    {t('cancel')}
                  </button>
                  <button type="button" className="primary" disabled={confirming} onClick={confirmAction}>
                    {t(
                      {
                        delete: 'delete',
                        cancel: 'cancelSale',
                        reverse: 'reverseFinance',
                        'sale-reverse': 'reverseSuccessfulSale',
                        submit: 'submitDraft',
                      }[confirmation.action],
                    )}
                  </button>
                </div>
              </form>
            </dialog>
          )}
        </section>
      </main>
    </div>
  );
}



