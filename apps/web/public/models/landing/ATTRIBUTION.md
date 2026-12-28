# 3D device model attribution

These assets are used under the Creative Commons Attribution 4.0 International license (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/.

- **iPhone 17 Pro Max** by MajdyModels: https://sketchfab.com/3d-models/iphone-17-pro-max-87fc1df741384124a8ce0226d2b2058d
- **MacBook Pro M3 16-inch (2024)** by jackbaeten: https://sketchfab.com/3d-models/macbook-pro-m3-16-inch-2024-8e34fc2b303144f78490007d91ff57c4

The models are scaled and positioned for the landing scene. Their display surfaces are overlaid with the app's interactive, synthetic preview UI. The assets do not imply Apple endorsement.

The iPhone and MacBook meshes are licensed visual stand-ins, not exact meshes of the 2026 product revisions. The tablet is modeled in Three.js with machined-aluminum, glass, camera, control, and port details. The iPhone's unused display/filler texture references are removed from its GLB because its screen is replaced by the live app component. MacBook texture maps are served as separate PNGs, allowing browser caching and keeping them out of the model's initial GLB payload.

`v1/phone-poster.webp`, `v1/showcase-compact.webp`, and `v1/showcase-wide.webp` are text-free renders of the models above, captured by `apps/web/scripts/capture-landing-posters.ts`. They are derivatives of the CC BY 4.0 models and carry the same attribution and license.

`v1/` is served with an immutable one-year cache header. Replace a model or poster by adding a new folder such as `v2/`, never by editing files in `v1/`.
