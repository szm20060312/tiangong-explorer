# Free build

## Start a design

The first time you open **Build**, you can start with the current layout. Later visits prioritize a local design. Use **Copy to Build** in Explore or History to create a separate copy. **New design** starts with an empty scene and keeps your other designs.

Use **Add object** for the first module. Search, filter or star items in the **Library**. Select a thumbnail to preview a model, then confirm. The expansion, power and logistics modules are teaching concepts.

## Attach a Tianzhou cargo vehicle

1. Begin with a T configuration. In Build tools, select **Tianzhou cargo vehicle**.
2. Open **Attach to a port**. Check that the host is Tianhe's aft port. If the new model has several ports, choose a port on that model too.
3. Select **Preview fit**. The cyan model shows the proposed pose. Check the receiving port and roll angle. Confirmation adds the vehicle and connection in a single operation.
4. Review occupied ports and estimated mass in the library's Layout tab. Undo once to remove both the new vehicle and its connection.

A free port can still be obstructed. Try another one if the arrays intersect or the approach path is blocked. Passing these geometry checks does not establish real hardware compatibility.

## Move, dock and detach

Use **Add object** to place an independent object. Select a module and drag freely, constrain it to an axis or use the rotation rings. Connected modules move together. To move one module independently, choose its occupied port under **Dock or detach**, then detach it.

For manual docking, select the moving module's port and a target port on another assembly. Use the port markers to choose them in 3D. Choose auto-alignment or a roll angle. Confirm after checking the preview. If there are no targets, check whether the ports belong to the same assembly.

## Preview, undo and save

Previews do not change the design. Press `Esc` to cancel. With the canvas focused, press `Enter` to confirm an action other than removal. Undo with `Ctrl+Z` and redo with `Ctrl+Shift+Z`. On macOS use Command. Check the save message before leaving. Undo history ends when you reload.

Confirm or cancel pending previews before selecting **Simulate**. Flight uses a separate copy. Docking, departures and parameter edits during a mission leave the original design intact.
