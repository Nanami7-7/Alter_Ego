# Alter Ego

Nanami's personal website for study notes, projects, and everyday life. Built with Astro, Svelte, and TypeScript, based on [Aemeath](https://github.com/Jarvis0227/Aemeath).

[简体中文](README.md) · [Maintenance documentation](docs/README.md) · [Issues](https://github.com/Nanami7-7/Alter_Ego/issues)

## Features

- Personalized homepage, desktop/mobile wallpaper rotation, and appearance settings.
- A 4K floral intro with four character openers, random or explicit selection, audio controls, skip, and a persistent disable setting.
- Homepage resources take priority. Choosing playback downloads the animation with progress feedback before playing. Disabling or skipping the intro avoids downloading its videos.
- Articles, categories, tags, archives, Pagefind search, and RSS.
- Lazy-loaded public gallery previews with full images on demand, plus a client-side encrypted private gallery.
- Waline comments, Umami analytics, server status, useful links, and feed reader entry points.
- Image previews, font subsetting, release checks, and backup/recovery tooling.

Current acceptance status and deferred work are documented in [the maintenance index](docs/README.md) and [TODO list](docs/site-todo.md). The personal site version lives in `src/config/siteConfig.ts`; release notes live in `src/data/blog-changelog.ts`. The package version tracks the upstream theme.

## Development

Use Node.js 22.23.4 or newer and pnpm 9.14.4. Release checks and backup tools also require Python 3.11+. See [maintenance](docs/maintenance.md) for the validated local environment.

```sh
git clone https://github.com/Nanami7-7/Alter_Ego.git
cd Alter_Ego
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Before starting or building, set your own `GALLERY_PRIVATE_PASSWORD` in local `.env.local` as described in the [gallery guide](docs/gallery-setup.md). CI generates an ephemeral test password for each build.

Open the address printed by Astro. Run `pnpm build` and `pnpm preview` to preview a production build.

## Configuration

| Area | Location |
| --- | --- |
| Site identity, domain, version | `src/config/siteConfig.ts` |
| Theme and component settings | `src/config/` and its [guide](src/config/README.md) |
| Posts | `src/content/` |
| Public illustrations | `public/gallery/illustrations/` |
| Gallery management and encryption | [Gallery guide](docs/gallery-setup.md) |
| Intro implementation and asset generation | `src/components/features/HomePortfolioIntro.astro`, `src/scripts/home-petal-animation.js`, `scripts/media/` |
| Deployment, recovery, security | [Maintenance index](docs/README.md) |

Configure your own identity, domain, and external services after cloning. Private gallery inputs, video masters, production credentials, and backups are stored outside Git. Prepare your own inputs to reproduce those assets.

## Validation and deployment

```sh
pnpm check
pnpm type-check
pnpm build
pnpm release:assets
```

`pnpm release:check` runs the full local release gate. GitHub Actions validates pushes and pull requests targeting `main`, and supports manual runs. The code-style workflow is manual while existing lint findings are being resolved. Follow [maintenance](docs/maintenance.md) for production deployment and rollback.

Waline is deployed separately. Manage service credentials and databases through the runtime environment. See [security status](docs/security.md) for remaining dependency advisories and maintained patches.

## Layout

```text
src/          Pages, components, configuration, styles, and posts
public/       Public static assets
scripts/      Build, release, media, and maintenance tools
docs/         Current maintenance documentation
.github/      CI, dependency updates, and issue templates
```

`.gitignore` covers local build output, temporary evidence, caches, and private inputs. Keep full backups, private gallery materials, and recovery keys according to the [recovery guide](docs/backup-recovery.md).

## Credits and license

Customized from [Jarvis0227/Aemeath](https://github.com/Jarvis0227/Aemeath). Preserve upstream copyright notices. See [LICENSE](LICENSE) for the code license. Illustrations, character footage, fonts, and other media retain their respective authors' rights and licenses.
