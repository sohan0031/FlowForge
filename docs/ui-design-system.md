# FlowForge UI conventions

Start with `frontend/src/design.css`, loaded after the existing page styles. Use the approved external references for proportions and lighting. Never ship reference images. Keep editor and execution content changes in their own phases.

- **Palette** — use `--background` (#070a16), `--surface` (#101627), `--border` (#374463), `--violet` (#602aff) and `--action` for primary controls. Use text tokens on dark surfaces. Pair semantic color with labels and icons. Trigger is purple, HTTP cyan, transform indigo, condition amber and output mint. Coral denotes failure.
- **Layout** — use the system sans stack headed by Inter, fluid heading sizes, `--gap` and `--round`. Reuse Brand with the SVG favicon, WorkspaceLayout, AuthLayout, PasswordField, BackendStatus and FlowArt. Use panel, pill, primary-action, outline-action and icon-action classes. Keep data overflow within a named focusable table region. Preserve the 768px drawer breakpoint and compact desktop navigation.
- **Interaction** — links navigate and buttons act. Use native modal dialogs with labelled controls and Escape dismissal. Give icon buttons stable accessible names and collapsed links keyboard-visible tooltips. Keep focus rings, field descriptions, visible errors, status announcements and keyboard access. Use skeleton for pending requests and offer retry on failure.
- **Motion** — favor 180–350 ms transitions and subtle transform/opacity loops. Only animate decorative wires. Status and progress always reflect server data. Respect reduced motion, pause hidden-page animation and cancel frame callbacks on cleanup.
- **Data** — key private views by account, cancel stale requests, validate responses and avoid cache reuse across sessions. A missing metric differs from zero. GraphPreview layers actual edges, summarizes cycles or dense drafts and never invokes handlers.

Manual review should include a new account, populated and pending-only history, long names, keyboard navigation, a dirty editor, authentication recovery, reduced motion and narrow screens.

## UI-2 workflow surfaces

Use `flows.css` for the library, metadata fields and shared run and trigger actions. Keep graph styles in the lazy editor bundle. The compact rail defaults to collapsed only on the editor route. The editor uses the available dynamic viewport with a fixed-height action row, independently scrolling inspector and bounded feedback. Container queries adapt the floating controls to the width remaining after navigation and inspection.

Use NodeIcon and the five node accent classes on the canvas and inspector. Keep branch text and focus outlines visible independently of color. Animate inner cards and SVG strokes without moving React Flow wrappers. Suppress particles above 40 edges and honor shared hidden-page and reduced-motion rules. The minimap yields to keyboard controls on small canvases. Keep destructive actions in native confirmation dialogs.
