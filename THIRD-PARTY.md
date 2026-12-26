# What this repository holds from others

## The 3D body

`static/body.bin`, the test files in `tests/e2e/media`, and the exercise videos and pictures of the
branch `media` are made from [human-muscle-rig](https://github.com/robin38n/human-muscle-rig):

> human-muscle-rig © 2026 Robin Neubauer, licensed under CC BY 4.0
> (https://creativecommons.org/licenses/by/4.0/). Adapted from BodyParts3D, © The Database Center for
> Life Science licensed under CC Attribution 4.0 International
> (https://dbarchive.biosciencedbc.jp/en/bodyparts3d/).

Changed here: fuller muscles; colours for the muscles that work; in `static/body.bin` no bones and
no rig (see `scripts/make-body.mjs`); poses, equipment, light and camera in the videos.

If you share them, keep this credit. The app shows it wherever the body is seen.

## Components

`src/lib/components/ui/{badge,button,calendar,card,empty,skeleton}` come from
[shadcn-svelte](https://github.com/huntabyte/shadcn-svelte), changed here:

> MIT License
>
> Copyright (c) 2023 Hunter Johnston <https://github.com/huntabyte>
> Copyright (c) 2023 CokaKoala <https://github.com/adriangonz97>
> Copyright (c) 2023 shadcn
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Claude's mark

`src/lib/components/app/ClaudeMark.svelte` has the drawing from [simple-icons](https://github.com/simple-icons/simple-icons)
(CC0 1.0). Claude is a trademark of Anthropic, which has no part in this project.

## What npm brings

The rest is not in the repository: `npm ci` brings it, each with its own licence. In the built app are
Svelte, SvelteKit, bits-ui, three.js, Tailwind CSS, tailwind-variants and valibot (MIT), UI SDK and
@internationalized/date (Apache-2.0), the Lucide icons (ISC) and the Geist font (SIL OFL 1.1).
