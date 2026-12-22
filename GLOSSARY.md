# House Billing

A small system a landlord uses to bill the tenants of one building each month, covering fixed rent and submetered electricity, and to keep tenant records in one place.

## People

**Landlord**:
The building owner and the only person who uses the system.
_Avoid_: Admin, owner, user

**Tenant**:
A person or household that rents a Unit for a period. They stay a Tenant (archived) after moving out, so their history is kept.
_Avoid_: Renter, occupant, customer

## Property

**Unit**:
One rentable flat or shop in the building, with exactly one Submeter. A Unit is either Occupied or Vacant.
_Avoid_: Room, property, house

**Tenancy**:
One Tenant occupying one Unit from a move-in date to a move-out date, with its own Rent and Security Deposit.
_Avoid_: Lease, agreement, contract

**Security Deposit**:
Money held by the Landlord for a Tenancy and settled at move-out.
_Avoid_: Advance, deposit money

**Tenant Document**:
An optional file kept for a Tenant, such as an ID, the rent agreement or a police verification.

## Electricity

**Submeter**:
The electricity meter that measures one Unit's consumption. It belongs to the Unit, not the Tenant, so its readings carry on across Tenancies.
_Avoid_: Meter (when ambiguous), main meter

**Meter Replacement**:
Swapping a Unit's Submeter, recorded as the old meter's final Meter Reading and the new meter's starting Meter Reading.
_Avoid_: Meter reset

**Meter Reading**:
The cumulative units shown on a Submeter at a point in time, backed by a photo as evidence.
_Avoid_: Units, reading value

**Units Consumed**:
The current Meter Reading minus the previous Meter Reading for the same Submeter. Units used while a Unit is Vacant are the Landlord's own use.
_Avoid_: Usage, units

**Unit Rate**:
The rupee amount charged per unit consumed. It resolves in this order: an override on the Bill, then the Tenant's own rate, then the Default Unit Rate.
_Avoid_: Multiplier, tariff, price

**Default Unit Rate**:
The Unit Rate used for any Tenant without their own rate (currently ₹11/unit).

**Electricity Charge**:
Units Consumed × Unit Rate for one Bill.
_Avoid_: Electricity bill, light bill

## Billing

**Rent**:
The fixed monthly amount a Tenant pays for their unit.

**Billing Month**:
The calendar month a Bill charges for. Rent and electricity are both billed in arrears, so the Billing Month is usually the month just ended, whatever day the Bill is actually made.
_Avoid_: Bill date, cycle

**Bill**:
What one Tenancy is charged for one Billing Month: Rent, Electricity Charge and any Extra Charges, shown along with Previous Dues. Meter Readings are whole numbers and each line is rounded to the nearest rupee.
_Avoid_: Invoice, statement

**Extra Charge**:
A one-off line item the Landlord adds to a single Bill (e.g. a repair or water), with a label and an amount.
_Avoid_: Miscellaneous expense, adjustment

**Billing Run**:
The monthly session in which the Landlord records a Meter Reading for each Tenant in turn, then reviews, finalises and sends each Bill.
_Avoid_: Billing cycle, batch

**Walk**:
The first part of a Billing Run: the Landlord goes from Submeter to Submeter, photographing each one and checking its Meter Reading.
_Avoid_: Round, inspection, scan

**Skipped**:
The state of a Unit in the current Walk whose Submeter couldn't be read. The Landlord either comes back to it or makes a Rent-only Bill.
_Avoid_: Missed, failed

**Rent-only Bill**:
A Bill made without a new Meter Reading, so it has no Electricity Charge. The next Bill with a reading covers the electricity of both months.
_Avoid_: Partial bill, estimated bill

**Ignored Month**:
A Billing Month for which a Tenancy gets no Bill, either by choice or because the next Walk started first. Its Rent is added to the next Bill as an Extra Charge, and the next Meter Reading covers its electricity.
_Avoid_: Skipped month, free month

**Final Bill**:
The last Bill of a Tenancy, made from the move-out Meter Reading.

**Settlement**:
The move-out reckoning of a Tenancy: Security Deposit minus the Final Bill, any Previous Dues and Deductions, giving the refund (or the amount still owed).
_Avoid_: Final settlement, F&F

**Deduction**:
An amount kept from the Security Deposit at Settlement for a stated reason (paint, damage, keys).

**Bill Template**:
The message text with placeholders (greeting, previous and current Meter Reading, Electricity Charge, Rent, payment link) that a Bill is merged into before it is sent.
_Avoid_: Message format

**Revised Bill**:
A Bill edited after it was sent. The change is logged (old → new, when) and the Bill is resent marked as revised.
_Avoid_: Corrected bill, amended invoice

**Bill Message**:
The text produced by merging one Bill into the Bill Template, which the Landlord sends to the Tenant on WhatsApp.

## Payments

**Payment**:
Money the Landlord records as received from a Tenancy, with an amount, date and method (UPI or cash). It reduces the Balance and isn't tied to a specific Bill.
_Avoid_: Transaction, receipt

**Balance**:
The running amount a Tenancy owes: every Bill adds to it, every Payment reduces it. A negative Balance is a Credit.
_Avoid_: Outstanding, ledger total

**Previous Dues**:
The Balance carried into a new Bill when it is made (a Credit is carried in as a reduction).
_Avoid_: Arrears, outstanding

**Opening Balance**:
The Balance a Tenancy starts with when it is added to the system mid-tenancy (dues or credit carried over from before the system).

**Unpaid**:
The status of a Tenancy whose Balance is above zero. There is no due date and no "overdue": payment timing is flexible for each Tenant.
_Avoid_: Overdue, late, pending
