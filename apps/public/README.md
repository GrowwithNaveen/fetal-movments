# Public demo starter

Run `npm run dev:public` from the repository root and open
http://127.0.0.1:3002. Build with `npm run build:public` and serve with
`npm run start:public`.

This folder is an independently buildable Next.js app. It uses the same tracker,
belly, undo, intensity, history, and feedback components as the personal app, with
generic copy and clearly labeled browser-only persistence. It makes no backend
requests and requires no environment variables.

Demo records, recovery, and the active-tab lock have separate keys prefixed with
`movement-tracker:public-demo:`. A different browser or origin starts empty.
There is no access to Sowmya’s Google Sheet or personal app source.

Supabase accounts, a login screen, cloud history, seeded sample sessions, and a
demo reset flow are future work. There are no pretend account controls or
unconfigured cloud-save claims in this starter. A future authenticated adapter
will implement `TrackerStore`; authenticated recovery and locks must also be
scoped by user ID, and sample history must stay separate from account data.

See [deployment settings](../../docs/DEPLOYMENT.md) when ready to publish.
