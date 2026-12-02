# MYCAM Repair Tracker · Search only

Approved staff can search and view repair records in Telegram. Add new products and repair rows, and make updates, in Google Sheets.

## Run the demo

Install Node.js 22 or newer. In this folder run:

```bash
npm ci
npm start
```

Open http://localhost:3000. Try searching `DEMO-10000`, `SAMPLE-PLATE`, or `DJI`. The sample includes 10,000 fictional cases and a case with two products.

## Connect your Google Sheet

1. Enable the Google Sheets API in your Google Cloud project. Set up Google Application Default Credentials for the Node.js server and share your test spreadsheet with the server's Google service account as **Viewer**. Keep the sheet private and give staff access through Telegram using the allowlist below.
2. Use row 2 for the headers and row 3 onward for repair rows. Recognized tab names are **General Product**, **BMD**, **DJI**, **Hollyland**, **RODE**, **Lighting**, and **Internal Products**. Include only tabs that should be visible to approved staff. Other tab names are ignored.
3. The app reads columns A–P by header name. Each recognized tab needs at least **Maintenance ID** and **Product** in row 2. It supports **Received Date**, **Purchased Date**, **Serial Number**, **Contact Number**, **Problem**, **Solution**, **Sales Representatives**, **Received Update**, **Resoure** (displayed as Resource), **Price**, **Payment Paid to Vendor**, **Result**, **Customer Picking up date**, and **Check**.
4. Copy `.env.example` to `.env` and fill in `SHEETS_ID`, `TELEGRAM_BOT_TOKEN`, and the allowed numeric user IDs in `TELEGRAM_STAFF_IDS`. Use `GOOGLE_APPLICATION_CREDENTIALS` if your server uses a local credential file. Keep credentials and tokens in private server settings.
5. Deploy this Node app to an HTTPS host. In [BotFather](https://t.me/BotFather), create or choose your bot and use `/setmenubutton` to point it to the deployed URL.
6. Open the app from Telegram with an approved account. Verify a known case, a phone number with leading zeroes and spaces, a case with multiple products, and a Khmer Result. Then test with an unapproved account. Use a test copy without customer data for this check.

## How records are read

- Search by Maintenance ID, product, serial, or contact number. Results are paginated in groups of 20. Contact numbers, vendor payments, and other case details are only sent when an authorized staff member opens a case.
- A Maintenance ID is grouped within its own tab. If cells for an ID or other details are vertically merged, the app uses the spreadsheet's merge ranges to associate those values with the relevant rows. Unmerged blank IDs stay blank and are searchable by their other fields.
- Dates such as `31.10.2026`, serials such as `!000025`, phone formatting, and notes such as `NFU` appear as stored. Sheets should retain identifiers and leading zeroes with text values or an appropriate display format. The app displays Result and Check independently.
- Repair details show the **Price** value from column L for each product. A blank cell appears as **Not recorded**. Enter an explicit zero or a no-charge label when appropriate. Amounts and notes display as entered in Google Sheets.
- The server fetches metadata and tab values in two reads per cache refresh. It indexes the results and reuses them for about a minute. After the cache expires, the first matching request can still return the prior snapshot while the refresh runs. Search again to see the refreshed records.
- The service account only needs Viewer access and the app exposes no write functionality. If your staff should see fewer columns or categories, choose the access rules before using real records.

[Telegram Mini Apps documentation](https://core.telegram.org/bots/webapps) · [Google Sheets batch reads](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet)
