# Curves and editable text

## Draw a curve through points

Choose **Paths → Spline** or press **C**. Click each point the curve should pass through. Backspace removes the last point. Press Enter or double-click to finish an open curve. Click the first point to close a loop with at least three anchors.

LaserTool switches to **Nodes** when you finish. The spline is stored as a chain of cubic Bézier segments. Moving an anchor moves its handles with it. Neighbouring anchors stay where you placed them.

- Drag a blue handle to rotate the tangent while preserving the other handle’s length.
- Hold **Alt** (Option on Mac) while dragging to adjust just one side. Hold **Shift** to mirror the length as well as the angle.
- Select an anchor and choose **Node tools → Handle coordinates** for independent X and Y values in millimetres. Use **Smooth** first if the anchor has no handles.
- Double-click an edge in Nodes mode to insert an anchor. Use **Corner** to remove both handles.

For manual tangents from the first click, choose **Pen** and drag at each point. For one circular arc through three points, use **Arc**.

## Put letters on a curve

1. Select the curve. To reuse existing lettering, Shift-select the editable text too.
2. Open **Text and codes → Text on path**. Choose Inter, IBM Plex Mono or Roboto Slab. Each text object uses one typeface. Use separate objects to combine fonts.
3. Adjust height, tracking, alignment, baseline, start offset and direction. Shorten the text or reduce its height if it exceeds the guide.
4. Apply. The original guide becomes construction geometry and is excluded from output. If you also need a cut outline, duplicate it first.
5. Drag the selected lettering or use the arrow keys on the canvas for 1 mm steps, or Shift and arrows for 10 mm. Double-click the lettering to edit it again.

Text retains a snapshot of the guide. To follow a revised curve, select the text and the revised guide and use **Text on path** again. Save as a LaserTool study to retain editable text and handles.
