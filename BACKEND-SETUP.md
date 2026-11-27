# Golden Calabash V2 — Separate backend

This project has its own Supabase project and does not use the original restaurant website's backend.

- Supabase project: golden-calabash-v2
- Project reference: bivnhwnyrrmmbeezcdrf
- Region: eu-west-1
- API URL: https://bivnhwnyrrmmbeezcdrf.supabase.co
- Publishable key: retrieve from Supabase Project Settings → API Keys → Publishable key.

Set these Vite environment variables in local development and in the Vercel project:

- VITE_SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY

Never put a Supabase service-role key in frontend code, GitHub, or Vercel client-exposed variables. The frontend uses only the publishable key. Authentication, database tables, row-level security, and storage policies will be created in later stages.
