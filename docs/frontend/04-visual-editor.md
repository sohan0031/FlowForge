# Visual workflow editor

Open an owned workflow and choose **Open visual editor**. The authenticated route is `/workflows/:workflowId/editor`. An unavailable or malformed response shows an error and retry. It never initializes a replacement empty workflow.

## Building a workflow

1. Drag a palette item onto the canvas or activate its Add button. Dragging uses React Flow viewport coordinates. Select a node on the canvas or through **Choose element**.
2. Configure the manual trigger, approved product GET, top-level field selection, typed condition or message output. **Apply changes** updates the local graph. **Reset** restores the last applied values.
3. Use the handles or choose a source, a branch when applicable, **Connect to** and **Connect**. Conditions require distinct true and false destinations. Both paths use the same graph rules. The editor rejects joins, duplicate connections, cycles and invalid ports.
4. Select a node or edge and use **Delete selected** or Delete on the canvas. Removing nodes removes incident edges. Changing selection or deleting with pending configuration requires an explicit decision. Invalid fields stay editable.
5. **Save workflow** persists the entire graph including coordinates. Structurally acceptable incomplete configurations can remain DRAFT. **Save and validate** saves first. **Validate workflow** checks the saved revision. READY describes server validation only. Use **Run saved workflow** for clean READY workflows, including transforms and conditions. See [execution semantics](../backend/02-direct-execution.md) for runtime field and type requirements.

## Changes, conflicts and sessions

- The loaded or acknowledged graph is the baseline. The session reducer tracks applied operations. The panel uses a pending form owned by the session. Object key order, selection and canvas measurements do not affect dirty state. Array order, position and typed data do.
- During a write you may continue editing. Only the submitted snapshot is acknowledged. Failed writes leave edits available. A timeout may occur after a server commit, so retrying the same version can produce a conflict.
- On conflict, keep editing locally or request the latest server copy. Confirming reload replaces all edits only after a successful fetch. Copy anything needed before reloading. There is no automatic merge.
- React Router's data router enables route and history blocking. Cancel stays in the editor. Save and leave applies pending fields when explicitly requested and waits for success. Discard and leave abandons local work. Explicit sign-out uses the same guard. Native dialogs provide modal focus and Escape cancellation.
- Refresh and tab close request a browser warning while protected. Browsers may suppress it. No network save occurs during unload. The in-memory session remains subject to expiry and 401 invalidation. Sign-in is required again and unsaved drafts cannot be recovered after session loss. No workflow data is written to browser storage.

See [revision checks](../architecture/05-api-contracts.md#editor-revision-consistency-module-9) and [testing](03-testing.md).

## UI-2 editor controls

**Auto layout** is explicit. It uses measured sizes and stable dependency layers, ordering true before false under the same parent. Disconnected nodes share available layers. Cyclic drafts use document order to break layout ties without changing edges. The existing reducer applies position updates. Unchanged coordinates do not dirty the workflow. Fit, zoom, minimap and selection stay local.

Minimize the inspector to regain canvas space without discarding form values. Closing it clears selection through the pending-change guard. Validation issues with a resolvable node offer **Locate**. Card summaries restrict HTTP text to product paths and describe free-text values without displaying them. Decorative paths carry no execution state.

On narrower screens open **More workflow actions** for execution history and automatic triggers. The trigger dialog fetches settings on demand. Copy endpoint copies only the same-origin webhook address. Protect the one-time signing key before closing or refreshing. Rotation, revocation and schedule removal require confirmation.
