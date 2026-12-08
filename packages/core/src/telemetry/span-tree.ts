import type { SpanRecord, SpanTreeNode } from '@evalloom/contracts';

/**
 * Reconstructs a deterministic hierarchical span tree from a flat span list.
 * Handles out-of-order spans and guards against cyclic parentSpanId references.
 */
export function buildSpanTree(spans: ReadonlyArray<SpanRecord>): SpanTreeNode[] {
  const sorted = [...spans].sort((a, b) => {
    const startDiff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
    if (startDiff !== 0) {
      return startDiff;
    }
    return a.externalSpanId.localeCompare(b.externalSpanId);
  });

  const nodesByExternalId = new Map<string, SpanTreeNode>();
  for (const span of sorted) {
    nodesByExternalId.set(span.externalSpanId, { ...span, children: [] });
  }

  const roots: SpanTreeNode[] = [];

  for (const span of sorted) {
    const node = nodesByExternalId.get(span.externalSpanId);
    if (!node) {
      continue;
    }

    const parentId = span.parentSpanId;
    if (!parentId || parentId === span.externalSpanId) {
      roots.push(node);
      continue;
    }

    const parent = nodesByExternalId.get(parentId);
    if (!parent || createsCycle(node, parentId, nodesByExternalId)) {
      roots.push(node);
      continue;
    }

    parent.children.push(node);
  }

  return roots;
}

function createsCycle(
  candidate: SpanTreeNode,
  targetParentId: string,
  nodesByExternalId: Map<string, SpanTreeNode>
): boolean {
  const visited = new Set<string>([candidate.externalSpanId]);
  let currentId: string | null = targetParentId;

  while (currentId) {
    if (visited.has(currentId)) {
      return true;
    }
    visited.add(currentId);
    const parentNode = nodesByExternalId.get(currentId);
    currentId = parentNode?.parentSpanId ?? null;
  }

  return false;
}
