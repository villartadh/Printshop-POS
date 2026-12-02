import type { ModuleId } from './types.ts';

export interface HelpGuideStep {
  title: string;
  detail: string;
}

export interface HelpFieldTip {
  field: string;
  explanation: string;
}

export interface HelpGuide {
  id: string;
  moduleId: ModuleId;
  category: 'create' | 'operate' | 'manage';
  title: string;
  shortTitle: string;
  summary: string;
  requiresManager?: boolean;
  steps: HelpGuideStep[];
  fieldTips: HelpFieldTip[];
  proTip: string;
  keywords: string[];
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'guide-create-service',
    moduleId: 'services',
    category: 'create',
    title: 'How to Create a Printing Service',
    shortTitle: 'Create Service',
    summary:
      'Set up repeatable print, signage, or merch services with custom options, bulk discounts, and automatic stock deduction.',
    requiresManager: true,
    steps: [
      {
        title: 'Start from a Blueprint or click Add Service',
        detail:
          'Open Services & Pricing and click Blueprints to scaffold a Document, Signage, Merch, Photo, or Formula service in one click—or click Add Service to start fresh.',
      },
      {
        title: 'Fill in Basics & Pricing Rules',
        detail:
          'Enter the Service Name, unique SKU (or click Auto), Category, Pricing Method (per page, per sq ft, bulk tiered, or formula), Base Price, and Estimated Cost.',
      },
      {
        title: 'Add Bulk Tiers or Custom Formulas',
        detail:
          'Open Tiers & Formula to set quantity price breaks (e.g., 50+ pages at a lower rate) or apply a preset. For Formula services, click variable tags like base and areaSqFt.',
      },
      {
        title: 'Add Dynamic Option Groups',
        detail:
          'In Dynamic Options, insert a ready-made preset (Paper Size, Stock Weight, Print Sides) or import groups from another service. Use Price Delta (+/-) or Multiplier (×) for upgrades.',
      },
      {
        title: 'Bind Materials & Test in the Simulator',
        detail:
          'Open Materials & Simulator to link one or more inventory consumables (such as paper + ink) and preview the final POS price before saving.',
      },
    ],
    fieldTips: [
      {
        field: 'Clone / Reuse icon',
        explanation:
          'Copies an existing service—including all bulk tiers, option groups, and materials—with a fresh SKU so you can launch variants fast.',
      },
      {
        field: 'Price Multiplier (×)',
        explanation:
          'Scales the unit price proportionally (for example, 1.8 for back-to-back printing).',
      },
      {
        field: 'Create Production Job',
        explanation:
          'Turn this on for tarpaulins, custom merch, or binding so every sale automatically creates a job ticket in Print Jobs.',
      },
    ],
    proTip:
      'Use "Sync Cost" on the Materials tab to automatically calculate Estimated Cost from your linked inventory items.',
    keywords: [
      'service',
      'create service',
      'pricing',
      'blueprint',
      'clone',
      'bulk',
      'tier',
      'option',
      'attribute',
      'formula',
      'multiplier',
      'sku',
    ],
  },
  {
    id: 'guide-create-inventory',
    moduleId: 'inventory',
    category: 'create',
    title: 'How to Add Inventory & Track Stock',
    shortTitle: 'Add Inventory',
    summary:
      'Register paper, ink, tarpaulin rolls, and retail items with reorder thresholds, supplier links, and barcode labels.',
    requiresManager: true,
    steps: [
      {
        title: 'Click Add Item in Inventory Management',
        detail:
          'Open Inventory and click Add Item. Choose Consumable for materials used by services (ink, bond paper) or Finished Product for standalone retail items.',
      },
      {
        title: 'Set SKU, Barcode, and Starting Stock',
        detail:
          'Let the dialog auto-suggest a SKU from Category and Supplier, or type your own. Enter current Quantity on Hand, Unit (sheet, roll, pc), and Unit Cost.',
      },
      {
        title: 'Configure Alert Thresholds',
        detail:
          'Set Reorder Level (when low-stock warnings appear) and Minimum Threshold (critical alert level) so you never run out mid-job.',
      },
      {
        title: 'Receive Stock or Scan Barcodes',
        detail:
          'Whenever new deliveries arrive, click Restock / Adjust or Scan to log a Purchase movement with updated cost and supplier reference.',
      },
    ],
    fieldTips: [
      {
        field: 'Reorder Level vs Minimum Threshold',
        explanation:
          'Reorder Level flags items to restock soon; Minimum Threshold triggers urgent critical alerts.',
      },
      {
        field: 'Print Labels',
        explanation:
          'Generates scannable barcode stickers for shelves, paper reams, and vinyl rolls.',
      },
      {
        field: 'Predictive Reorder Tab',
        explanation:
          'Uses recent sales consumption and supplier lead times to estimate how many days of stock remain.',
      },
    ],
    proTip:
      'Link inventory consumables inside a printing service so every completed POS checkout deducts materials automatically.',
    keywords: [
      'inventory',
      'stock',
      'add item',
      'consumable',
      'reorder',
      'threshold',
      'barcode',
      'scan',
      'restock',
      'label',
    ],
  },
  {
    id: 'guide-pos-checkout',
    moduleId: 'pos',
    category: 'operate',
    title: 'How to Ring Up an Order at POS',
    shortTitle: 'POS Checkout',
    summary:
      'Add configured print services to the cart, apply customer discounts, hold quotes, and accept single or split payments.',
    steps: [
      {
        title: 'Make sure a Cash Shift is open',
        detail:
          'Before taking cash payments, open a shift in Cashier Shifts so cash sales and drawer balances reconcile accurately.',
      },
      {
        title: 'Tap a Service Card or Use Custom',
        detail:
          'Tap any service tile to pick pages, copies, dimensions (ft/in/cm/m), finishing options, or rush priority. Use + Custom for one-off bespoke jobs.',
      },
      {
        title: 'Attach a Customer (Optional)',
        detail:
          'Select an existing customer or click the + Person icon to add one on the spot. VIP, Corporate, or Student discounts apply automatically.',
      },
      {
        title: 'Take Payment, Hold, or Quote',
        detail:
          'Click Receive payment (F12) for cash, GCash/e-wallet, card, or split payments—or use Hold (F9) / Quote to save unpaid orders for later.',
      },
    ],
    fieldTips: [
      {
        field: 'Hold vs Quote',
        explanation:
          'Hold saves a temporary order you can resume via Recall; Quote creates a formal printable quotation.',
      },
      {
        field: 'Allow Partial Payment',
        explanation:
          'Inside Checkout, enable partial payment to accept a deposit now and track the remaining balance on the customer account.',
      },
    ],
    proTip:
      'Press F4 to jump straight to search, F9 to hold an order, and F12 to open payment checkout.',
    keywords: [
      'pos',
      'checkout',
      'order',
      'cart',
      'payment',
      'discount',
      'quote',
      'hold',
      'recall',
      'receipt',
    ],
  },
  {
    id: 'guide-create-customer',
    moduleId: 'customers',
    category: 'create',
    title: 'How to Add Customers & Collect Balances',
    shortTitle: 'Add Customer',
    summary:
      'Store client contacts, assign automatic group discount rates, and settle unpaid job balances.',
    steps: [
      {
        title: 'Click Add Customer',
        detail:
          'Enter the client name, phone, email, and optional billing notes (e.g., preferred paper finish).',
      },
      {
        title: 'Assign a Customer Group & Discount',
        detail:
          'Pick Regular, Student, Corporate, or VIP and enter a default discount percentage that auto-applies when selected at POS.',
      },
      {
        title: 'Collect Outstanding Balances',
        detail:
          'Click any customer row to view order history, active print jobs, and record payments toward unpaid balances.',
      },
    ],
    fieldTips: [
      {
        field: 'Quick Add at POS',
        explanation:
          'Cashiers can also click the + Person icon right next to the customer dropdown during checkout.',
      },
    ],
    proTip:
      'Add client finishing preferences in Notes so any operator can check how they like recurring orders printed.',
    keywords: ['customer', 'client', 'vip', 'balance', 'receivable', 'loyalty', 'discount'],
  },
  {
    id: 'guide-create-supplier',
    moduleId: 'suppliers',
    category: 'create',
    title: 'How to Manage Suppliers & Purchase Orders',
    shortTitle: 'Suppliers & PO',
    summary:
      'Maintain vendor contacts, lead times, signed rate sheets, and log incoming purchase orders.',
    requiresManager: true,
    steps: [
      {
        title: 'Add a Supplier Profile',
        detail:
          'Click Add Supplier to save vendor contact details, default delivery lead time (in days), and payment terms.',
      },
      {
        title: 'Upload Supplier Documents',
        detail:
          'Attach PDFs or images of invoices, contracts, and pricing agreements so agreed unit costs stay handy.',
      },
      {
        title: 'Record a Purchase Order',
        detail:
          'Use Record Order or the Reorder Request modal to log restock orders with expected delivery dates.',
      },
    ],
    fieldTips: [
      {
        field: 'Lead Time (Days)',
        explanation:
          'Helps the Inventory Forecast tab warn you before stock runs out while waiting for delivery.',
      },
    ],
    proTip:
      'Compare multiple vendors side-by-side on unit cost and lead time before sending a large restock order.',
    keywords: ['supplier', 'vendor', 'purchase order', 'po', 'document', 'lead time', 'restock'],
  },
  {
    id: 'guide-print-jobs',
    moduleId: 'jobs',
    category: 'operate',
    title: 'How to Track Print Jobs & Production',
    shortTitle: 'Print Jobs',
    summary:
      'Monitor large-format, binding, and custom print orders from intake through printing and customer pickup.',
    steps: [
      {
        title: 'Create or Auto-Generate a Job',
        detail:
          'Services marked "Create Production Job" generate tickets automatically at checkout—or click New Print Job for manual job intake.',
      },
      {
        title: 'Assign an Operator & Instructions',
        detail:
          'Open any job card to assign a staff member, check dimensions/specs, and record finishing instructions.',
      },
      {
        title: 'Advance Production Status',
        detail:
          'Move jobs through Pending → Designing → Printing → Finishing → Ready for Pickup → Completed.',
      },
    ],
    fieldTips: [
      {
        field: 'Deadline Highlighting',
        explanation:
          'Rush and due-soon jobs surface first so operators prioritize urgent pickups.',
      },
    ],
    proTip:
      'Record partial deposits at checkout and update remaining payment status right on the job ticket when the client picks up.',
    keywords: ['job', 'print job', 'production', 'operator', 'deadline', 'pickup', 'status'],
  },
  {
    id: 'guide-shifts',
    moduleId: 'shifts',
    category: 'operate',
    title: 'How to Open & Reconcile a Cash Shift',
    shortTitle: 'Cash Shifts',
    summary:
      'Count opening float, log mid-day cash in/out, and balance drawer cash at the end of a shift.',
    steps: [
      {
        title: 'Start Shift with Opening Float',
        detail:
          'Enter the cash drawer starting float (bills + coins) and click Open Cashier Shift.',
      },
      {
        title: 'Record Cash In / Cash Out',
        detail:
          'Log petty cash payouts (like courier fees or change runs) so expected drawer cash stays accurate.',
      },
      {
        title: 'Close & Reconcile Drawer',
        detail:
          'Count physical cash at closing, enter Actual Cash, add a note if there is a variance, and close the shift.',
      },
    ],
    fieldTips: [
      {
        field: 'Expected Drawer Cash',
        explanation:
          'Calculated as Opening Cash + Cash Sales − Cash Refunds + Cash In − Cash Out.',
      },
    ],
    proTip:
      'Electronic sales (GCash, Bank Transfer, Card) are tracked separately so they never distort your physical cash drawer count.',
    keywords: ['shift', 'cash', 'drawer', 'reconciliation', 'float', 'cash in', 'cash out'],
  },
  {
    id: 'guide-settings',
    moduleId: 'settings',
    category: 'manage',
    title: 'Store Setup, Categories, Tax & Staff PINs',
    shortTitle: 'Store Setup',
    summary:
      'Configure business branding, tax & currency, payment methods, receipt layout, and staff accounts.',
    requiresManager: true,
    steps: [
      {
        title: 'Set Store Branding & Currency',
        detail:
          'Update business name, receipt header/footer, tax rate, and currency symbol under Settings.',
      },
      {
        title: 'Add Staff & Cashier PINs',
        detail:
          'Create accounts for cashiers and production operators with 4–6 digit PINs for quick terminal switching.',
      },
      {
        title: 'Manage Service Categories',
        detail:
          'Add or organize print categories inside Services & Pricing → Categories.',
      },
    ],
    fieldTips: [
      {
        field: 'Touch Density Mode',
        explanation:
          'Increases button tap sizes for counter tablets and touchscreen monitors.',
      },
    ],
    proTip:
      'Use Demo Data controls in Settings if you want to test workflows with sample services before clearing for live operations.',
    keywords: ['settings', 'tax', 'currency', 'receipt', 'staff', 'user', 'pin', 'branding', 'theme'],
  },
];

export function findGuideForModule(moduleId: ModuleId): HelpGuide {
  return HELP_GUIDES.find((g) => g.moduleId === moduleId) || HELP_GUIDES[0];
}
