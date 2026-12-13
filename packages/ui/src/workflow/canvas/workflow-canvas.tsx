import {
  Background, BaseEdge, Controls, EdgeLabelRenderer, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useInternalNode, useNodesState, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/base.css";
import { useEffect, type DragEvent, type KeyboardEvent } from "react";
import type { Target, Transition, WorkflowDocument, WorkflowState } from "@nomos/shared";
import { Icon } from "../../components/icons.tsx";
import { edgeGeometry } from "./edge-geometry.ts";
import "./canvas.css";

// The only module that knows the canvas library. Everything in and out speaks the NOMOS document.

export type CanvasProps = {
  document: WorkflowDocument;
  selected: Target | null;
  /** Ids of States and Transitions with errors. */
  broken: ReadonlySet<string>;
  onSelect: (update: (current: Target | null) => Target | null) => void;
  onMove: (moves: { id: string; x: number; y: number }[]) => void;
  onConnect: (from: string, to: string) => void;
  onDelete: () => void;
  /** Something from the palette was dropped, maybe on a Transition. */
  onDropTool: (data: DataTransfer, at: { x: number; y: number }, transitionId: string | null) => void;
};

type StateNode = Node<{ state: WorkflowState; broken: boolean }, "state">;
type TransitionEdge = Edge<{ transition: Transition; broken: boolean; returns: boolean; select: () => void }, "transition">;

function StateNodeView({ data: { state, broken } }: NodeProps<StateNode>) {
  return (
    <div className={`state-node${broken ? " broken" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <strong>{state.name}</strong>
      <span>{[state.initial && "Initial", state.terminal && "Final", state.active && "Active"].filter(Boolean).join(" · ") || "State"}</span>
      {broken && <Icon name="warning" size={16} />}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function TransitionEdgeView({ source, target, markerEnd, data }: EdgeProps<TransitionEdge>) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  if (!from || !to || !data) return null;
  const box = (node: typeof from) => ({ ...node.internals.positionAbsolute, width: node.measured.width ?? 0, height: node.measured.height ?? 0 });
  const { path, labelX, labelY } = edgeGeometry(box(from), box(to), data.returns);
  const { guards, effects } = data.transition;
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} interactionWidth={28} />
      <EdgeLabelRenderer>
        <div className="edge-label nodrag nopan" data-transition={data.transition.id} style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }} onClick={data.select}>
          {guards.length > 0 && <span className="guard"><Icon name="guard" size={14} />{guards.length}</span>}
          {effects.length > 0 && <span className="effect"><Icon name="effect" size={14} />{effects.length}</span>}
          {data.broken && <span className="broken"><Icon name="warning" size={14} /></span>}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

/** Approximate size of a State, to drop it centered on the pointer. */
const NODE = { width: 168, height: 68 };
const NODE_TYPES = { state: StateNodeView };
const EDGE_TYPES = { transition: TransitionEdgeView };

function Canvas({ document, selected, broken, onSelect, onMove, onConnect, onDelete, onDropTool }: CanvasProps) {
  const flow = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<StateNode>([]);

  // The document is the truth. The library keeps only what it measured and the position of a drag in progress.
  useEffect(() => {
    setNodes((previous) => document.states.map((state) => ({
      ...previous.find((n) => n.id === state.id),
      id: state.id,
      type: "state",
      position: { x: state.x, y: state.y },
      selected: selected?.type === "state" && selected.id === state.id,
      ariaLabel: `${state.itemType === "story" ? "Story State" : "State"} ${state.name}`,
      data: { state, broken: broken.has(state.id) },
    })));
  }, [document.states, selected, broken, setNodes]);

  const name = (id: string) => document.states.find((s) => s.id === id)?.name ?? "missing State";
  const edges = document.transitions.map((transition): TransitionEdge => ({
    id: transition.id,
    type: "transition",
    source: transition.from,
    target: transition.to,
    selected: selected?.type === "transition" && selected.id === transition.id,
    ariaLabel: `Transition ${name(transition.from)} to ${name(transition.to)}`,
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: "var(--edge)" },
    data: {
      transition,
      broken: broken.has(transition.id),
      returns: document.transitions.some((t) => t.from === transition.to && t.to === transition.from),
      select: () => onSelect(() => ({ type: "transition", id: transition.id })),
    },
  }));

  const selectFrom = (type: Target["type"], changes: Iterable<{ type: string; id?: string; selected?: boolean }>) => {
    for (const change of changes) {
      if (change.type !== "select" || !change.id) continue;
      const { id } = change;
      if (change.selected) onSelect(() => ({ type, id }));
      else onSelect((current) => (current?.type === type && current.id === id ? null : current));
    }
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    const { x, y } = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const hit = event.target instanceof Element ? event.target.closest("[data-transition], .react-flow__edge") : null;
    onDropTool(event.dataTransfer, { x: Math.round(x - NODE.width / 2), y: Math.round(y - NODE.height / 2) }, hit?.getAttribute("data-transition") ?? hit?.getAttribute("data-id") ?? null);
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    event.preventDefault();
    onDelete();
  };

  return (
    <div className="canvas" role="group" aria-label="Workflow canvas" onKeyDown={keys}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={(changes) => {
          onNodesChange(changes);
          selectFrom("state", changes);
          const moves = [...changes].flatMap((c) => (c.type === "position" && c.position && !c.dragging ? [{ id: c.id, x: Math.round(c.position.x), y: Math.round(c.position.y) }] : []));
          if (moves.length > 0) onMove(moves);
        }}
        onEdgesChange={(changes) => selectFrom("transition", changes)}
        onConnect={(c) => onConnect(c.source, c.target)}
        onPaneClick={() => onSelect(() => null)}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDrop={drop}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        selectionKeyCode={null}
        snapToGrid
        snapGrid={[10, 10]}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: "40px" }}
        minZoom={0.3}
        maxZoom={1.6}
       
      >
        <Background gap={20} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export const WorkflowCanvas = (props: CanvasProps) => <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
