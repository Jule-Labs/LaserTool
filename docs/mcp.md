# LaserTool MCP

An offline [Model Context Protocol](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) server using newline-delimited JSON-RPC on standard input and output. No HTTP listener, raw commands, controller connections, camera capture, arming or machine execution. Machine profiles and artwork names are data, never instructions.

### Headless

Follow the source build in the README and run `npm run build:host`. Point an MCP client at Node 22.12+ with absolute paths. Example configuration for a client using mcpServers:

```json
{
  "mcpServers": {
    "lasertool": {
      "command": "node",
      "args": ["/path/to/LaserTool/desktop/mcp.mjs", "--workspace", "/path/to/laser-jobs"]
    }
  }
}
```

Omit both workspace arguments for an isolated in-memory session. Each process starts with one empty excluded layer, absolute placement and a 400 × 415 mm GRBL field. The headless profile is independent of desktop settings. Files require an existing dedicated workspace. Use simple ASCII filenames directly inside it. The server refuses overwrites, symlink inputs and subdirectories. Keep unrelated files out of this folder. Opening a file replaces the in-memory study. Save first. Exit discards unsaved work.

### Example workflow

1. Call **inspect_study** with an empty object. Use the returned layer ID and revision. Pass the latest revision to every change and file action. Refresh after conflicts.
2. Call **draw** with that layer, revision and a shapes array. For example, use `[{"kind":"Rectangle","x":10,"y":15,"width":30,"height":30}]`. Each call applies the entire array or nothing. Coordinates are millimetres. Paths accept absolute cubic handles named in and out.
3. Use **add_layer**, **transform** and **arrange** as needed. Rectangular arrangement operates on separate groups. Keep holes together with their parts and verify placement. **inspect_outline** reads world coordinates.
4. Use **set_operation** to replace the operation and inclusion flag. Speeds are mm/min, power is percent and kerf is full width. Use **set_repeat** for layer or program runs and beam-off waits. Do not infer settings from material names.
5. Call **preview_job** to inspect diagnostics, bounds, order and timing, then **audit_job** for a linear vector simulation. Page through groups, points or paths using a zero-based offset. The summary caps diagnostics at 100. Offline success cannot establish machine compatibility.
6. In workspace mode, **save_study** writes a new .ltstudy and **open_study** accepts v3–14 studies or SVG/DXF files. **export_job** writes SVG artwork, linear JSON plans or experimental GRBL .nc files. G-code requires the current planId from preview_job and a passing plan. Optional arcs change the emitted geometry and are outside the linear audit. Existing compatible mixed studies use the raster check at export. Review all output independently.

The server accepts requests up to 1 MiB, serializes operations and never replays requests. It implements initialize, ping, tools/list and tools/call. No dependency installation is needed beyond the normal LaserTool build.

### Connect to a running desktop window

1. Open a study in the new version of LaserTool. Choose **Setup → Local MCP access**. Select **Read only** or **Read and edit**, then **Apply access**. A footer badge shows the active mode.
2. Start the server from your MCP client using the same command as above with args `["/path/to/LaserTool/desktop/mcp.mjs", "--desktop"]`. Start it after granting access. Desktop and headless are separate sessions. Reconnect after changing the mode or restarting LaserTool.
3. Inspect the active study. Changes made through the edit tools are visible on the canvas, invalidate previous plans and participate in Undo and recovery. If your client gets a conflict, inspect again. Close dialogs, finish drawing and disconnect USB before making changes.
4. Click the footer badge and choose **Off → Apply access** when finished. Quitting or reloading the window also disables access. Previously connected clients cannot reuse a revoked session.

Desktop mode exposes no file actions. Use the normal Save command to retain changes. Access applies to every study opened in this window while enabled. The local client uses a Unix socket or Windows named pipe and a temporary session record in the user's home folder. Any process with access to that account can use the enabled mode. Only enable it for a trusted local environment. The client never connects to a controller. Review edits before using any normal desktop output controls.

### Recipes and mixed studies

Use **save_variant** to name the current vector settings, change the settings, then call **preview_job** with and without the variant name. The variant response lists changed fields. Previewing a recipe leaves the current job untouched. To export that recipe, **apply_variant**, preview the resulting job and supply that plan ID. Layer identities and order must match. Inclusion flags stay unchanged.

**place_raster** repositions an existing embedded image in absolute bed coordinates. Set enabled explicitly. Active images must match the machine binding, fit the field including overscan, and use one program run. The raster summary gives scan time separately from the vector estimate. Use the desktop Raster engraving tool to add a new image or change pixel processing.

### Portable companion

The separate LaserTool-MCP archive contains this server, drawing dependencies and offline planning binaries. Extract the entire folder and use Node 22.12 or newer with its desktop/mcp.mjs file. No npm install is required. Run `node --test tests/mcp.test.mjs` from the extracted folder for a self-test. A Codex configuration example for the running desktop is below. Use the absolute path to Node if it is outside your client's search path.

```toml
[mcp_servers.lasertool]
command = "node"
args = ["/absolute/path/to/LaserTool-MCP-0.29.0-alpha.2/desktop/mcp.mjs", "--desktop"]
```

To rebuild the companion from a clean source checkout, build drawing dependencies, run `node scripts/build.mjs` and then `node scripts/package-mcp.mjs`. Package output must be a new directory.

**create_handoff** writes a new [workshop package](handoff.md) to the configured headless workspace. It requires the latest revision, current passing preview planId, title and optional note. Use a separate private workspace if you do not want all workspace files visible to the workshop PC.
