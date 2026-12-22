# Bills are sent through WhatsApp click-to-chat links, not the WhatsApp Business API

Bill Messages go out from the Landlord's personal WhatsApp number through a `wa.me/<number>?text=<message>` link. The link opens the right Tenant's chat with the message already typed, and the Landlord taps Send. That's 9 taps a month, at no cost and with no risk of the number being banned.

## Considered Options

- **WhatsApp Cloud API**: rejected. Messages a business starts cost money in India; they're only free inside a 24-hour window after the tenant messages first. It also needs a separate business number.
- **Unofficial automation (whatsapp-web.js, Baileys)**: rejected. It breaks WhatsApp's rules and can get the personal number banned, and it needs a server that never stops, which can't be kept free.

## Consequences

- Messages are text only. A click-to-chat link can't attach the meter photo, so photos stay with the Landlord as evidence.
- WhatsApp doesn't let people tap `upi://` links. Payment uses an https link to a static pay page that opens the UPI app, with the UPI ID also written as plain text.
- The app can't confirm that a message was delivered. It only knows that the Landlord opened the chat.
