# Upasthiq Vercel deployment

Only the existing Vercel project linked to Navisharma579/Upasthiq is in scope. Do not change any other project or team-wide setting.

## Project settings

- Root Directory: repository root (leave the Vercel setting empty).
- Framework Preset: Vite. This is a Vite frontend with a Node API function, not a standalone Fastify deployment.
- Node.js: 22.x or 24.x.
- Build Command: npm run build
- Output Directory: dist (the Vite configuration writes to the repository root).
- Install Command: defined in the root vercel.json, installing the web, API and contracts workspaces with build dependencies.

The build now checks both the browser code and the Vercel API entrypoint. The latter previously imported an undeclared @vercel/node dependency and was excluded from the frontend type check. The function uses standard Node HTTP types instead.

API rewrites carry the original /v1 path explicitly because internal rewrites can now deliver the destination URL. The adapter restores the route and removes the routing-only query parameter before Fastify validates it. Login, query parameters and POST bodies have dedicated regression tests. Activation and password-reset links also resolve to the SPA.

## Project environment variables

- MONGODB_URI, or the existing alias MONGO_URI: the project's MongoDB connection string. No source-code fallback is used.
- MFA_ENCRYPTION_KEY: the existing stable 64-hex-character key. Do not replace a live key without a migration/recovery plan; existing MFA secrets depend on it.
- WEB_ORIGIN: the HTTPS production origin, with no path. If unset, VERCEL_PROJECT_PRODUCTION_URL or VERCEL_URL is used.

Configure variables on this project only for the required Preview/Production environments. Do not paste secret values into logs or documentation. A database credential existed in earlier source commits; removing it from current source does not remove it from Git history. Rotate that credential through the database provider and update this project's environment when authorized.

## Verification

1. Run npm run build and the web/server regression tests.
2. Confirm the Vercel build is Ready, not just that the frontend compiled.
3. Check / loads the application, /v1/health/live returns JSON, and a direct /activate link loads the frontend.
4. Verify authentication rejects invalid credentials with the API's JSON error rather than an HTML 404.

Local successful compilation does not establish a successful Vercel deployment. Live settings, environment availability and runtime connectivity must be verified in the requested account. No database reset, user provisioning or unrelated project migration is part of this deployment repair.
