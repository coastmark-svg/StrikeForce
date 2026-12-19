# Strike Force

Isometric 3D naval battleship strategy game built with React, TypeScript, Tailwind CSS, and Three.js.

## Deploy to GitHub Pages

This project is pre-configured with relative asset paths (`base: './'`), a `.nojekyll` file, and a GitHub Actions workflow at `.github/workflows/deploy-pages.yml`.

1. Push this repository to GitHub with `main` as your default branch.
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.

Every push to `main` (or manual run under the **Actions** tab) will automatically build the app and publish `dist/` to GitHub Pages.

## Local Development

```bash
npm install
npm run dev
```

To build locally for static hosting:

```bash
npm run build
npm run preview
```
