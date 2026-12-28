# 3D device model attribution

These assets are used under the Creative Commons Attribution 4.0 International license (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/.

- **iPhone 17 Pro Max** by MajdyModels: https://sketchfab.com/3d-models/iphone-17-pro-max-87fc1df741384124a8ce0226d2b2058d
- **MacBook Pro M3 16-inch (2024)** by jackbaeten: https://sketchfab.com/3d-models/macbook-pro-m3-16-inch-2024-8e34fc2b303144f78490007d91ff57c4

The models are scaled and positioned for the landing scene. Their display surfaces are overlaid with the app's interactive, synthetic preview UI. The assets do not imply Apple endorsement.

The iPhone and MacBook meshes are licensed visual stand-ins, not exact meshes of the 2026 product revisions. The tablet is modeled in Three.js with machined-aluminum, glass, camera, control, and port details. The iPhone's display surface is replaced by the live app component, so its GLB carries no textures.

## Folders

- `v2/` holds the optimized models the landing page loads: `iphone-17-pro-max.glb`, `macbook-pro-16.glb`, and the MacBook's maps in `macbook-pro-16-textures/texture-NN.webp`. They are derivatives of the CC BY 4.0 models above and carry the same attribution and license.
- `v1/` holds only the text-free posters `phone-poster.webp`, `showcase-compact.webp`, and `showcase-wide.webp`, rendered from the models by `apps/web/scripts/capture-landing-posters.ts`. They are derivatives under the same license. The original `v1` GLB files and PNG textures were removed because `v2` replaces them.

## How `v2/` was produced

`apps/web/scripts/optimize-landing-models.ts` rebuilds `v2/` from the original GLB files and PNG textures (pass them with `--source`). It removes unreferenced data (orphaned embedded images and texture coordinate sets no material reads), welds duplicate vertices, compresses geometry with meshopt (`EXT_meshopt_compression`), and re-encodes the textures as WebP at quality 90 (`EXT_texture_webp`). The meshes are not simplified. The output is deterministic.

The MacBook textures stay separate same-origin files. three's GLTFLoader reads images embedded in a GLB through `blob:` URLs, and the app's Content Security Policy (`connect-src`) blocks them. Separate files also allow browser caching and keep the maps out of the model's initial GLB payload.

`v1/` and `v2/` are served with an immutable one-year cache header. Replace a model or poster by adding a new folder such as `v3/`, never by editing files in an existing folder.
