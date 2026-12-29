### Installation

1. **Clone and Install**
   ```bash
   cd frontend && npm install
   cd ../backend && npm install
   ```

2. **Database Setup**
   - Create a PostgreSQL database
   - Run `database/schema.sql` to create the base schema
   - Run `database/seed.sql` to seed skill categories
   - Run migrations from `backend/migrations/` and `database/migrations/`

3. **Environment Configuration**
   - Copy `.env.example` to `.env` in both `frontend/` and `backend/`
   - Fill in your database URL, JWT secret, Mailjet API key and secret, verified sender address, and Cloudinary connection string (`CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`)

4. **Start Development**
   ```bash
   # Backend
   cd backend && npm run dev
   
   # Frontend (new terminal)
   cd frontend && npm run dev
   ```

5. **Access Application**
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:5000/api
   - Health check: http://localhost:5000/api/health

## Deployment

- **Backend**: Deploy the root `render.yaml` Blueprint to create the Render web service and its PostgreSQL database. For a manual service, use the `backend/` directory and set `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL`, and any optional Stripe or Cloudinary variables your deployment uses. Set `MAILJET_API_KEY`, `MAILJET_API_SECRET`, and a verified `MAILJET_FROM_EMAIL` to enable OTP registration and password-reset emails. Mailjet's free plan includes SMTP Relay, with a 6,000-email monthly cap and 200-email daily cap. Set `EMBED_API_KEY` (an OpenRouter key) to enable semantic skill matching; without it the Learning Companion degrades to listing the newest skill offers instead of relevance-ranked matches.
- **Database**: The backend applies `database/schema.sql` on first startup only when the public schema is empty, then runs incremental migrations. It does not seed demo data. Render's free PostgreSQL databases expire after 30 days, so back up or migrate before then.
- **Frontend**: Deployed on Vercel from the `frontend/` directory. Set `VITE_API_URL` to the Render backend URL in Vercel project env.
- **CORS**: `backend/server.js` allowlists `localhost:5173`, the Vercel production domain, and any `*.vercel.app` preview build. Add custom domains via the `FRONTEND_URL` env var.
- **Stripe Webhook**: Point `/api/payments/webhook` at the Render URL and register the signing secret as `STRIPE_WEBHOOK_SECRET`.
- **Startup Migrations**: `config/migrations.js` runs idempotent schema migrations on every boot before the cron jobs start.

## License
This project is part of a BSc Computer Science Final Year Project at the University of Botswana.

