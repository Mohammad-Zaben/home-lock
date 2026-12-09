# home-lock

مين بالبيت؟ — a tiny phone-first web app to track whether each family member is inside or outside the house, so you know whether it's safe to lock the door.

Next.js (App Router) + a JSON file for storage. No database service needed.

## Run

```bash
npm install
cp .env.example .env.local   # then set HOME_LOCK_PASSWORD (min 6 chars)
npm run build
npm start                    # http://<your-ip>:3000
```

- State is stored in `data/db.json` (last 20 events per person).
- Everyone shares one password, set via `HOME_LOCK_PASSWORD`.
- Serve over HTTPS if it is exposed to the internet.
