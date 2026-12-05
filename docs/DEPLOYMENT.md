# Deployment of the workspace

The original repository-root Next app has moved into apps/personal. When
releasing this workspace, configure the existing personal project as below.
Deploying code does not reset or seed Google Sheets. Keep its existing domain
and three GOOGLE_* values so saved history and browser recovery remain intact.

## Personal project

- Keep the existing Vercel project and domain.
- Set **Root Directory** to `apps/personal`.
- Enable **Include source files outside of the Root Directory in the Build Step**
  so packages/ui, packages/tracker, config and the root lockfile are available.
- Use the Next.js preset, the app’s `npm run build`, default .next output, and
  workspace-aware dependency installation from the root lockfile. Remove any
  old command overrides that assume the Next app is at the repository root.
- Keep the existing three GOOGLE_* variables on this personal project only.
- Test a preview before promoting the personal production update. Keep the same
  production URL so browser recovery continues using the same origin.

## Public project

- Create a separate Vercel project from the same repository.
- Set its Production branch to `codex/public-app`. Keep the personal project's
  existing Production branch, settings and domain unchanged. Do not promote a
  public-branch preview on the personal project.
- Set **Root Directory** to `apps/public` with the same outside-source option.
- Use the Next.js preset, app build command, and default .next output.
- Demo mode is browser-only; signed-in accounts use Supabase. Add
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
  `NEXT_PUBLIC_SITE_URL` to this project. Set the site URL to its exact HTTPS
  production origin and rebuild after changing it. Do not copy personal Google
  Sheets credentials or Supabase secret/service-role keys into this project.
- In Supabase Auth URL Configuration, use that production origin as Site URL
  and allow its `/auth/callback` URL. Keep localhost callbacks for development.
- In the existing Google Web OAuth client, add the production origin to
  Authorized JavaScript origins. Its Authorized redirect URI remains the
  Supabase project's `/auth/v1/callback` URL; the client secret stays in Supabase.
- Use the new project’s distinct domain and verify it before sharing.

With both projects connected to the same branch, a push can trigger both builds.
For separate release timing, choose deployment branch or promotion settings
before enabling those production updates.

Vercel documents shared source access and multiple projects in its
[monorepo FAQ](https://vercel.com/docs/monorepos/monorepo-faq).
