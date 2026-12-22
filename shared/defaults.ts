import type { TemplateType } from './model';

export const DEFAULT_SETTINGS: Record<string, string> = {
  landlord_name: '',
  upi_id: '',
  default_unit_rate: '11',
  /** "off" = photos are kept but readings are typed by hand. */
  ai_reading: 'on',
  /** Full URL of the /pay/ page, e.g. https://house.pages.dev/pay/. Blank = same site as the app. */
  pay_page_url: '',
};

export const DEFAULT_TEMPLATES: Record<TemplateType, string> = {
  Bill: `Hello {name} 🙏

Your bill for *{month}* ({unit}):

⚡ Electricity
Previous reading: {prev_reading}
Current reading: {curr_reading}
Units: {units} × ₹{rate} = *₹{electricity}*

🏠 Rent: *₹{rent}*
{extras}Previous dues: ₹{previous_dues}

*Total payable: ₹{total}*

Pay via UPI: {pay_link}
UPI ID: {upi_id}

Thank you,
{landlord_name}`,

  RevisedBill: `Hello {name},

Your bill for *{month}* ({unit}) has been corrected (revision {revision}). Please ignore the earlier message.

⚡ Electricity
Previous reading: {prev_reading}
Current reading: {curr_reading}
Units: {units} × ₹{rate} = *₹{electricity}*

🏠 Rent: *₹{rent}*
{extras}Previous dues: ₹{previous_dues}

*Total payable: ₹{total}*

Pay via UPI: {pay_link}
UPI ID: {upi_id}

Thank you,
{landlord_name}`,

  RentOnlyBill: `Hello {name} 🙏

Your bill for *{month}* ({unit}):

🏠 Rent: *₹{rent}*
{extras}Previous dues: ₹{previous_dues}

*Total payable: ₹{total}*

⚡ The electricity meter could not be read this month. Those units will be added to your next bill.

Pay via UPI: {pay_link}
UPI ID: {upi_id}

Thank you,
{landlord_name}`,

  Reminder: `Hello {name},

A gentle reminder that ₹{balance} is pending for {unit}.

Pay via UPI: {pay_link}
UPI ID: {upi_id}

Thank you,
{landlord_name}`,

  PaymentReceived: `Hello {name},

Received ₹{payment_amount} on {payment_date}. Thank you! 🙏
Remaining balance: ₹{balance}

{landlord_name}`,

  Welcome: `Hello {name}, welcome to {unit}! 🏠

Monthly rent: ₹{rent}
Electricity: ₹{rate} per unit (submeter)
Opening meter reading: {curr_reading}
Security deposit: ₹{deposit}

Bills will be sent here on WhatsApp every month.

{landlord_name}`,

  Settlement: `Hello {name},

Final settlement for {unit}:

Security deposit: ₹{deposit}
Balance due (incl. final bill): ₹{balance}
{deductions}
*Refund to you: ₹{refund}*

Thank you for staying with us.
{landlord_name}`,
};
