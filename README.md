# ParkBay

ParkBay is a React and Express parking reservation application backed by MongoDB. The API supports verified customer and owner accounts, parking discovery, timed slot holds, Razorpay checkout and server-side signature verification, QR tickets, owner booking operations, admin moderation, notifications, and live availability updates.

## Requirements

- Node.js 20 or newer
- MongoDB (local or Atlas)
- Razorpay test keys to enable checkout

Email delivery and Cloudinary photo storage are optional in development. Without SMTP, verification/reset emails are printed by the API. Without Cloudinary credentials, photos are stored in `server/uploads`.

## Configure

Copy `server/.env.example` to `server/.env` and set at least `MONGO_URI` and a unique `JWT_SECRET`. Set `CLIENT_URL` to the Vite origin. To enable payments, add Razorpay test mode `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. For email, configure the SMTP variables. Set the Cloudinary variables to use hosted photo storage.

Copy `client/.env.example` to `client/.env`. `VITE_API_URL` should point to the API's `/api` URL. Google Maps is optional; without a key the app uses OpenStreetMap tiles through Leaflet.

Create an administrator explicitly with `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_PHONE` (optional `ADMIN_NAME`) in `server/.env`, then run `npm run create-admin` from `server`. There is no default administrator password.

## Run locally

In one terminal:

```powershell
cd server
npm install
npm run dev
```

In a second terminal:

```powershell
cd client
npm install
npm run dev
```

The API runs on `http://127.0.0.1:5001` (health check: `http://127.0.0.1:5001/api/health`, which reports `"service": "parkbay-api"`) and the client on `http://127.0.0.1:5174`. Ports 5000/5173 are avoided because other local projects commonly use them; the client uses `strictPort`, so it stops with an error rather than silently switching ports. Parking availability comes from MongoDB records; the application does not seed invented parking inventory.

### Troubleshooting

- **"Cannot reach the ParkBay server"**: check that the API is running and that `VITE_API_URL` in `client/.env` matches its port. Restart `npm run dev` in `client` after changing `.env`.
- **Login says "Please verify your email"**: new accounts must enter the 6-digit code. Without SMTP settings the code is **not emailed**. It is printed in the API terminal inside a `[email:console]` block. Logging in again (after 60 s) prints a fresh code.
- **CORS errors in production**: list every frontend origin in `CLIENT_URL`. Development accepts any `localhost`/`127.0.0.1` port.

## Verify

```powershell
cd server
npm test
cd ..\client
npm run build
```

The server integration suite exercises registration/OTP, password reset, role access, parking approval, search, checkout and payment verification, QR booking tickets, concurrent double-book prevention, owner operations, cancellation/refunds, webhook signatures, admin operations, and input security. Real payment collection requires configured Razorpay test credentials; SMTP and Cloudinary require their respective accounts.

## Deployment notes

Use HTTPS, a production MongoDB database, a long random JWT secret, exact allowed frontend origins, Razorpay webhook secret, SMTP, and Cloudinary credentials. Configure Razorpay webhooks for captured/failed payment and processed refunds at `/api/payments/webhook`. Keep all secret values in the server environment only. See [DEPLOYMENT.md](DEPLOYMENT.md) for the deployment checklist.
