// Data model shared by the web app and the Apps Script backend.
// Each table maps 1:1 to a tab in the Google Sheet (see BUILD-PLAN.md §3).
// Terms follow GLOSSARY.md.

export type Id = string;
/** Calendar month, `YYYY-MM`. */
export type Month = string;
/** ISO date `YYYY-MM-DD` or timestamp. */
export type IsoDate = string;

export interface Setting {
  key: string;
  value: string;
}

export interface Unit {
  id: Id;
  name: string;
  sort_order: number;
  notes: string;
  /** Link to a folder of photos and videos to share with new tenants. */
  media_url: string;
}

/** `later` = the Bill waits for a reading, `rent` = Rent-only Bill, `ignored` = Ignored Month. */
export type SkipKind = 'later' | 'rent' | 'ignored';

/** A Unit whose Submeter wasn't read in a month's Walk. One row per Unit and month. */
export interface Skip {
  /** `<unit_id>:<billing_month>` */
  id: Id;
  unit_id: Id;
  /** Empty for a Vacant Unit. */
  tenancy_id: Id;
  billing_month: Month;
  kind: SkipKind;
  /** Rent at the time, charged on the next Bill when the month is ignored. */
  rent: number;
}

export interface Tenant {
  id: Id;
  name: string;
  /** Digits only, with country code, e.g. 919876543210. */
  whatsapp: string;
  documents_folder_id: string;
  created_at: IsoDate;
  archived: boolean;
}

export type TenancyStatus = 'Active' | 'Ended';

export interface Tenancy {
  id: Id;
  tenant_id: Id;
  unit_id: Id;
  move_in_date: IsoDate;
  move_out_date: IsoDate | '';
  rent: number;
  /** Tenant's own Unit Rate; null = use the Default Unit Rate. */
  unit_rate: number | null;
  security_deposit: number;
  opening_balance: number;
  /** First month this system bills (move-in month, or the go-live month for existing tenants). */
  first_billing_month: Month;
  /** The move_in Meter Reading the first Bill starts from. */
  opening_reading_id: Id;
  status: TenancyStatus;
}

export type ReadingKind = 'regular' | 'move_in' | 'move_out' | 'meter_final' | 'meter_start';

export interface Reading {
  id: Id;
  unit_id: Id;
  value: number;
  taken_at: IsoDate;
  kind: ReadingKind;
  photo_file_id: string;
  ai_value: number | null;
  edited_by_landlord: boolean;
  /** Set for `regular` readings taken during a Billing Run. */
  billing_month: Month | '';
}

export type BillKind = 'Regular' | 'Final';
export type BillStatus = 'Draft' | 'Finalised' | 'Sent';

export interface Bill {
  id: Id;
  tenancy_id: Id;
  billing_month: Month;
  kind: BillKind;
  prev_reading_id: Id;
  curr_reading_id: Id;
  units: number;
  unit_rate: number;
  electricity: number;
  rent: number;
  extras_total: number;
  charges_total: number;
  previous_dues: number;
  total_payable: number;
  status: BillStatus;
  revision: number;
  sent_at: IsoDate | '';
}

export interface BillLine {
  id: Id;
  bill_id: Id;
  label: string;
  amount: number;
}

export type PaymentMethod = 'UPI' | 'Cash';

export interface Payment {
  id: Id;
  tenancy_id: Id;
  amount: number;
  date: IsoDate;
  method: PaymentMethod;
  note: string;
}

export interface Settlement {
  id: Id;
  tenancy_id: Id;
  final_bill_id: Id;
  deposit: number;
  balance_at_exit: number;
  deductions_total: number;
  /** Negative = tenant still owes the Landlord. */
  refund: number;
  sent_at: IsoDate | '';
}

export interface Deduction {
  id: Id;
  settlement_id: Id;
  label: string;
  amount: number;
}

export type TemplateType =
  | 'Bill'
  | 'RevisedBill'
  | 'RentOnlyBill'
  | 'Reminder'
  | 'PaymentReceived'
  | 'Welcome'
  | 'Settlement';

export interface Template {
  /** Template type doubles as the row id. */
  id: TemplateType;
  body: string;
}

export interface ChangeLogEntry {
  id: Id;
  at: IsoDate;
  entity: string;
  entity_id: Id;
  field: string;
  old: string;
  new: string;
  reason: string;
}

export interface Db {
  Settings: Setting[];
  Units: Unit[];
  Tenants: Tenant[];
  Tenancies: Tenancy[];
  Readings: Reading[];
  Bills: Bill[];
  Skips: Skip[];
  BillLines: BillLine[];
  Payments: Payment[];
  Settlements: Settlement[];
  Deductions: Deduction[];
  Templates: Template[];
  ChangeLog: ChangeLogEntry[];
}

export type TableName = keyof Db;
export type Row<T extends TableName> = Db[T][number];
