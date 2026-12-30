# Licence report

| Field | Value |
| --- | --- |
| Project | DataGEMS user interface (`dg-app-ui`) |
| Release | `v1.2.0` |
| Project licence | European Union Public Licence v. 1.2 (EUPL-1.2), in [`LICENSE`](https://github.com/datagems-eosc/dg-app-ui/blob/main/LICENSE) |

The tables list the direct dependencies in `package.json` with the licence that each installed package declares, as reported by `pnpm licenses list --prod` and `pnpm licenses list --dev` on an installation from the release's `pnpm-lock.yaml`.

## EUPL-1.2 obligations

- Copyleft: the UI and works derived from it are distributed or communicated under the EUPL-1.2, or under a licence listed as compatible in the EUPL appendix where the EUPL allows it.
- Source code: whoever distributes or communicates the UI, including providing online access to it, makes the corresponding source code available.
- Notices: copyright notices, the licence text and the disclaimer stay with the code.

## Production dependencies

`dependencies` holds 28 packages. Their licences are compatible with distributing the UI under the EUPL-1.2.

| Package | Licence |
| --- | --- |
| `@codemirror/autocomplete` | MIT |
| `@codemirror/commands` | MIT |
| `@codemirror/lang-sql` | MIT |
| `@codemirror/language` | MIT |
| `@codemirror/state` | MIT |
| `@codemirror/view` | MIT |
| `@lezer/highlight` | MIT |
| `@next/font` | MIT |
| `@uiw/react-md-editor` | MIT |
| `clsx` | MIT |
| `flowbite-react` | MIT |
| `geist` | OFL-1.1 |
| `lucide-react` | ISC |
| `maplibre-gl` | BSD-3-Clause |
| `next` | MIT |
| `next-auth` | ISC |
| `pino` | MIT |
| `pino-pretty` | MIT |
| `react` | MIT |
| `react-dom` | MIT |
| `react-markdown` | MIT |
| `react-pdf` | MIT |
| `react-syntax-highlighter` | MIT |
| `rehype-sanitize` | MIT |
| `remark-gfm` | MIT |
| `remark-math` | MIT |
| `sass` | MIT |
| `tailwind-merge` | MIT |

`react-pdf` depends on `pdfjs-dist`, which provides the PDF renderer and is licensed under Apache-2.0.

## Development dependencies

`devDependencies` holds 36 packages for building, checking and testing the UI. Their licences are compatible with the EUPL-1.2.

| Package | Licence |
| --- | --- |
| `@biomejs/biome` | MIT OR Apache-2.0 |
| `@chromatic-com/storybook` | MIT |
| `@commitlint/cli` | MIT |
| `@commitlint/config-conventional` | MIT |
| `@eslint/eslintrc` | MIT |
| `@storybook/addon-a11y` | MIT |
| `@storybook/addon-docs` | MIT |
| `@storybook/addon-onboarding` | MIT |
| `@storybook/addon-vitest` | MIT |
| `@storybook/nextjs-vite` | MIT |
| `@tailwindcss/postcss` | MIT |
| `@testing-library/jest-dom` | MIT |
| `@testing-library/react` | MIT |
| `@testing-library/user-event` | MIT |
| `@types/node` | MIT |
| `@types/react` | MIT |
| `@types/react-dom` | MIT |
| `@types/react-syntax-highlighter` | MIT |
| `@vitejs/plugin-react` | MIT |
| `@vitest/browser-playwright` | MIT |
| `@vitest/coverage-v8` | MIT |
| `cypress` | MIT |
| `eslint` | MIT |
| `eslint-config-next` | MIT |
| `eslint-plugin-storybook` | MIT |
| `husky` | MIT |
| `jsdom` | MIT |
| `lint-staged` | MIT |
| `playwright` | Apache-2.0 |
| `prettier` | MIT |
| `storybook` | MIT |
| `tailwindcss` | MIT |
| `tsx` | MIT |
| `typescript` | Apache-2.0 |
| `vite` | MIT |
| `vitest` | MIT |

## Compatibility rationale

1. MIT, ISC, BSD-3-Clause and Apache-2.0 allow use, modification and redistribution as part of a work under another licence, provided their copyright and licence notices are kept.
2. None of the listed dependencies imposes copyleft terms that conflict with the EUPL-1.2.
3. The patent grant of Apache-2.0 applies to the Apache-licensed code and does not restrict distribution of the UI under the EUPL-1.2.
4. The `geist` package holds the Geist fonts under the SIL Open Font License 1.1 (OFL-1.1). The OFL allows the fonts to be bundled and redistributed with software under any licence. The fonts themselves stay under the OFL.
5. `@biomejs/biome` is offered under MIT or Apache-2.0, at the user's choice.

## Conclusion

The direct dependencies of release `v1.2.0` and `pdfjs-dist` are licensed under terms that permit distribution of the UI under the EUPL-1.2.
