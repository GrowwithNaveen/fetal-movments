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
- Set **Root Directory** to `apps/public` with the same outside-source option.
- Use the Next.js preset, app build command, and default .next output.
- The current browser-only demo needs no credentials. Never copy Google
  credentials into it. Supabase configuration comes with the later authenticated
  implementation, not this refactor.
- Use the new project’s distinct domain and verify it before sharing.

With both projects connected to the same branch, a push can trigger both builds.
For separate release timing, choose deployment branch or promotion settings
before enabling those production updates.

Vercel documents shared source access and multiple projects in its
[monorepo FAQ](https://vercel.com/docs/monorepos/monorepo-faq).
