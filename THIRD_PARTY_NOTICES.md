# Third-party notices

## Filmmaker knowledge base

The knowledge modules in `src/lib/knowledge/` are distilled from the
"AI Director, Screenwriter & Editor" video skill, part of
[smixs/visual-skills](https://github.com/smixs/visual-skills) by Serge Shima
([sergeshima.com](https://sergeshima.com) · [aimasters.me](https://aimasters.me)),
licensed **CC BY 4.0**. Attribution is provided here and in the README per the
license terms.

## Seedance 2.5 API reference

REST surface (routes, parameters, upload endpoint, polling shape) documented
against [SamurAIGPT/Seedance-2.5-API](https://github.com/SamurAIGPT/Seedance-2.5-API)
(MIT License, © SamurAIGPT).

## Beautiful UI

If components from https://www.beautifului.dev/ are vendored into this project,
they retain their upstream license: **MIT License — Copyright (c) 2026 Shane
Levine** (https://www.beautifului.dev/license). The source link and this notice
must accompany any substantial portion of that software.

## three.js

The interactive 3D floorplan viewer (`src/components/three/PropertyViewer.tsx`)
is built on [three.js](https://github.com/mrdoob/three.js), licensed
**MIT License — © the three.js authors**, with TypeScript types from
`@types/three` ([DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped),
MIT License).

## sculta-3d (external CLI, invoked at runtime — not distributed)

The 3D floorplan builder invokes [sculta](https://github.com/wrong-nebula/sculta)
(the `sculta-3d` npm package), licensed **GPL-3.0**. sculta is never distributed
with this application, never installed as its dependency, and never linked into
it — nothing from it is imported in-process, and no sculta source or binary is
included in this repository. When a producer builds a floorplan, KINO runs the
unmodified CLI as an external child process (`npx -y sculta-3d`), the same way
an application invokes a build tool or shell command: the LLM-authored
Sculta-Pipe script is passed through a sanitized temp file with fixed argv, and
the resulting GLB/PNG artifacts are displayed by KINO's own three.js viewer.
The GPL-3.0 license therefore attaches to sculta itself, not to this codebase.
