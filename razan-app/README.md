# Razan app

One app for iPhone and Android, in English and Arabic.

- **Customers** browse the live catalogue, choose colour and size, add cut sizes, order for delivery or pickup, and track the order.
- **Staff** sign in with their Odoo account to see deliveries, call or message the customer, open the map, mark a delivery as out, and record the handover with a name and photo. They can also look up sales orders.

| Folder | What it is |
| --- | --- |
| `mobile/` | The app (Expo / React Native) |
| `server/` | A small server between the app and Odoo. It holds the Odoo key, which must never be inside an app. No dependencies, no database. |

## Try it with sample data

Needs Node 22 or newer.

```sh
cd server && npm run demo                 # staff login: driver / demo
cd mobile && npm ci
EXPO_PUBLIC_API_URL=http://<your computer's IP>:8080 npx expo start
```

Press `w` for a browser preview. The demo server never touches the real Odoo.

## Without the server

If `EXPO_PUBLIC_API_URL` is empty, the shop still works from the catalogue inside the app, and checkout opens WhatsApp with the order written out. Tracking and the staff area are off.

## Going live

1. **Odoo key.** Create an Odoo user for the app with Sales and Inventory access (not an administrator) and generate an API key for it. Odoo offers its external API only on some plans, so check yours first.
2. **Test on a copy.** Point the server at a duplicate of the Odoo database, then place, track and deliver an order. So far this code has only been run against a simulated Odoo.
3. **Host the server.** Any host that runs a Dockerfile over HTTPS works. Settings are listed in `server/.env.example`.
4. **Build.** Create a free Expo account, then in `mobile/`:
   ```sh
   npx eas-cli@latest init
   npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://<server> --visibility plaintext
   npx eas-cli@latest build --profile preview --platform android   # installable test app
   npx eas-cli@latest build --profile production --platform all
   npx eas-cli@latest submit --platform all
   ```
   Repeat `env:create` with `--environment production` before the production build.

### Needed for the stores

- Apple Developer Program and Google Play Console accounts, ideally in the company's name.
- A **privacy policy page**. Put its address in `mobile/src/lib/theme.ts` (`contact.privacy`) and in both store listings. The app collects name, phone, address, optional email, and staff delivery photos.
- The app ID is `com.razanuae.app` (`mobile/app.json`). It cannot change after the first release.
- A staff login that reviewers can use, on a test database.

## How it maps to Odoo

| In the app | In Odoo |
| --- | --- |
| Catalogue | Read from the public website every hour, so prices match the site, tax included |
| Place order | New quotation in company 2 (Razan Building Materials Trading), source document `APP/…`, cut sizes as line notes |
| Customer | A contact created by the app. It is never matched to an existing customer by phone, because that could reveal their private prices |
| Review and pay | Odoo's own quotation page, shown once the quotation is sent or confirmed |
| Deliveries | Outgoing transfers in company 2 |
| Out for delivery | A note on the transfer containing `[APP:OUT]` |
| Delivered | Validates the transfer and adds a note with receiver and photo. If items are short, the office finishes it in Odoo |

Staff work under their own Odoo permissions, and Odoo's history shows who did what. Accounts with two-step verification cannot sign in yet.

## Maintenance

- `cd server && npm test` runs the tests.
- `cd server && npm run sync` refreshes the catalogue bundled with the app. Run it before each release.
- The catalogue sync reads the website's pages, so a major redesign of the shop pages can stop it. The server then keeps the last good copy and logs the failure. New top-level shop categories are added in `server/src/storefront.js` and `mobile/src/lib/catalogue.tsx`.
