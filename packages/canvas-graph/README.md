# `@speckit-studio/canvas-graph`

Low-level, domain-agnostic Canvas 2D diagram rendering engine with an optional React viewport host and interactive minimap.

Designed for dense graphs (100+ nodes, 50+ tightly routed connectors) where CSS-transformed DOM/SVG renderers suffer GPU compositor tile overflow during rapid zooming. The backing canvas texture stays strictly bounded to `viewportCss × clampDpr(devicePixelRatio <= 3)` regardless of zoom level (`0.1x`–`4.0x`).

## Entrypoints

| Import Path | Contents | Runtime Dependencies |
| --- | --- | --- |
| `@speckit-studio/canvas-graph` | Headless core engine: geometry types, camera projection & `CameraAnimator`, `SpatialGrid` culling & hit-testing, `RenderScheduler`, `InteractionController`, host-scoped `resolveThemeTokens` / `observeThemeChanges`, and Canvas 2D drawing primitives (`drawVectorIcon`, `drawPillBadge`, `strokeEdgePath`, `drawArrowhead`, `drawDotGrid`, cached text measurement/wrapping). | **None** (`0` runtime deps, no React, no icon library) |
| `@speckit-studio/canvas-graph/react` | Optional `<DiagramCanvasHost>` and `<DiagramMinimap>` components wired with zero-re-render camera/hover loops, keyboard navigation, and `aria-live` status announcements. | Optional peer `react >= 18.0.0` |

## Quickstart (Custom Domain)

```tsx
import { useMemo, useRef } from "react";
import {
  resolveThemeTokens,
  traceRoundedRect,
  type DiagramCanvasHostHandle,
  type DiagramRendererDelegate,
  type DiagramScene,
} from "@speckit-studio/canvas-graph";
import { DiagramCanvasHost, DiagramMinimap, type DiagramMinimapHandle } from "@speckit-studio/canvas-graph/react";

interface StepNode {
  title: string;
}

export function WorkflowCanvas() {
  const hostRef = useRef<DiagramCanvasHostHandle | null>(null);
  const minimapRef = useRef<DiagramMinimapHandle | null>(null);

  const scene = useMemo<DiagramScene<StepNode, null>>(() => {
    const nodes = [
      {
        id: "start",
        kind: "step",
        x: 80,
        y: 80,
        width: 200,
        height: 84,
        zIndex: 10,
        isContainer: false,
        selectable: true,
        draggable: true,
        connectable: true,
        data: { title: "Ingest Event" },
      },
    ];
    return {
      nodes,
      edges: [],
      nodeById: new Map(nodes.map((n) => [n.id, n])),
      edgeById: new Map(),
      contentBounds: { x: 80, y: 80, width: 200, height: 84 },
      showGrid: true,
      gridSize: 16,
    };
  }, []);

  const delegate = useMemo<DiagramRendererDelegate<StepNode, null>>(
    () => ({
      drawContainer: () => {},
      drawEdge: () => {},
      drawEdgeLabel: () => {},
      drawNode: ({ ctx, theme }, node) => {
        traceRoundedRect(ctx, node.x, node.y, node.width, node.height, theme.radiusContainer);
        ctx.fillStyle = theme.backgroundCard;
        ctx.fill();
        ctx.strokeStyle = theme.border;
        ctx.stroke();
        ctx.fillStyle = theme.textPrimary;
        ctx.font = `600 13px ${theme.fontSans}`;
        ctx.fillText(node.data.title, node.x + 12, node.y + 32);
      },
      drawMinimapNode: (ctx, node, theme) => {
        ctx.fillStyle = theme.accents.blue;
        ctx.fillRect(node.x, node.y, node.width, node.height);
      },
      isEdgeDimmed: () => false,
      isEdgeFocused: () => false,
      isEdgeLabelVisible: () => false,
    }),
    [],
  );

  return (
    <DiagramCanvasHost
      scene={scene}
      delegate={delegate}
      hostRef={hostRef}
      ariaLabel="Workflow diagram"
      isPanTool={false}
      isReadonly={false}
      isSnapToGrid
      selectedNodeIds={new Set()}
      selectedEdgeId={null}
      hoveredNodeId={null}
      hoveredEdgeId={null}
      hasActiveAnimation={() => false}
      onCameraChange={(cam, vp) => {
        minimapRef.current?.syncCamera(cam, vp, hostRef.current?.getThemeTokens() ?? resolveThemeTokens());
      }}
      callbacks={{
        onHoverNode: () => {},
        onHoverEdge: () => {},
        onSelectNodes: () => {},
        onSelectEdge: () => {},
        onClearSelection: () => {},
        onNodeAction: () => {},
        onNodeDoubleClick: () => {},
        onDragStart: () => {},
        onDragEnd: () => {},
        onDragCancel: () => {},
        onConnect: () => {},
        onMoveStart: () => {},
        onMoveEnd: () => {},
      }}
    >
      <DiagramMinimap
        scene={scene}
        delegate={delegate}
        minimapRef={minimapRef}
        initialCamera={{ x: 0, y: 0, zoom: 1 }}
        initialViewport={{ width: 800, height: 600, dpr: 1 }}
        initialTheme={resolveThemeTokens()}
        onNavigateCamera={(cam) => hostRef.current?.setCamera(cam, { notifyMove: true })}
      />
    </DiagramCanvasHost>
  );
}
```

## Theme & Vector Icon Customization

- **Host CSS Variables (Default + Custom)**: `resolveThemeTokens(hostEl, themeOptions)` automatically resolves Studio/Astryx semantic CSS custom properties (`DEFAULT_THEME_VAR_MAP`) with host-scoped light/dark detection and accessible built-in defaults. Pass `themeOptions.cssVarMap`, `themeOptions.defaults`, or `themeOptions.overrides` to bind any other design system.
- **Library-Agnostic Vector Icons**: `drawVectorIcon(ctx, icon, x, y, size, color, strokeWidth)` accepts plain SVG primitive tuples (`[["path", { d: "..." }]]`), `{ nodes, viewBoxSize }` definitions, or any structural forward-ref icon component (such as `lucide-react` icons) without coupling the package to an icon library.

## Standalone Verification

```bash
pnpm --filter @speckit-studio/canvas-graph build
pnpm --filter @speckit-studio/canvas-graph typecheck
pnpm --filter @speckit-studio/canvas-graph test
```
