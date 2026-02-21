import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import neo4j, { Driver, Session, Node as Neo4jNode, Relationship } from 'neo4j-driver';
import { v4 as uuidv4 } from 'uuid';
import puppeteer from 'puppeteer';

const requestSchema = z.object({
  simulationId: z.string().uuid(),
  workflowIds: z.array(z.string().uuid()).optional(),
  analysisDepth: z.union([z.literal(3), z.literal(5), z.literal(7)])
});

const driver: Driver = neo4j.driver(
  process.env.NEO4J_URI || 'bolt://localhost:7687',
  neo4j.auth.basic(
    process.env.NEO4J_USER || 'neo4j',
    process.env.NEO4J_PASSWORD || 'password'
  )
);

interface GraphNode {
  id: string;
  type: 'process' | 'system';
  name: string;
  isOwnerDependent: boolean;
  criticality: string;
  manualHoursPerMonth: number;
  automationStatus: string;
  weight: number;
}

interface GraphEdge {
  source: string;
  target: string;
  relationshipType: string;
  weight: number;
}

interface CriticalPath {
  pathId: string;
  processName: string;
  blockingSteps: string[];
  ownerTouchpoints: number;
  cascadeFailureRisk: number;
  estimatedDowntimeHours: number;
  affectedRevenue: number;
}

class GraphProcessor {
  private nodes: Map<string, GraphNode>;
  private edges: Map<string, string[]>;
  private incomingEdges: Map<string, string[]>;
  private nodeWeights: Map<string, number>;

  constructor(nodes: GraphNode[], edges: GraphEdge[]) {
    this.nodes = new Map(nodes.map(n => [n.id, n]));
    this.edges = new Map();
    this.incomingEdges = new Map();
    this.nodeWeights = new Map();

    nodes.forEach(n => {
      this.edges.set(n.id, []);
      this.incomingEdges.set(n.id, []);
      this.nodeWeights.set(n.id, n.weight || 1);
    });

    edges.forEach(e => {
      if (this.edges.has(e.source)) {
        this.edges.get(e.source)!.push(e.target);
      }
      if (this.incomingEdges.has(e.target)) {
        this.incomingEdges.get(e.target)!.push(e.source);
      }
    });
  }

  calculatePageRank(damping = 0.85, iterations = 100): Map<string, number> {
    const N = this.nodes.size;
    const rank = new Map<string, number>();
    const nodeList = Array.from(this.nodes.keys());
    
    nodeList.forEach(n => rank.set(n, 1 / N));
    
    for (let i = 0; i < iterations; i++) {
      const newRank = new Map<string, number>();
      for (const node of nodeList) {
        let sum = 0;
        const incoming = this.incomingEdges.get(node) || [];
        for (const incomingNode of incoming) {
          const outgoingCount = this.edges.get(incomingNode)?.length || 1;
          sum += (rank.get(incomingNode) || 0) / outgoingCount;
        }
        newRank.set(node, (1 - damping) / N + damping * sum);
      }
      nodeList.forEach(n => rank.set(n, newRank.get(n)!));
    }
    
    return rank;
  }

  calculateBetweennessCentrality(): Map<string, number> {
    const centrality = new Map<string, number>();
    const nodeList = Array.from(this.nodes.keys());
    
    nodeList.forEach(n => centrality.set(n, 0));
    
    for (const s of nodeList) {
      const S: string[] = [];
      const P = new Map<string, string[]>();
      const sigma = new Map<string, number>();
      const D = new Map<string, number>();
      
      nodeList.forEach(w => {
        P.set(w, []);
        sigma.set(w, 0);
        D.set(w, -1);
      });
      
      sigma.set(s, 1);
      D.set(s, 0);
      
      const Q = [s];
      let head = 0;
      
      while (head < Q.length) {
        const v = Q[head++];
        S.push(v);
        const neighbors = this.edges.get(v) || [];
        for (const w of neighbors) {
          if (D.get(w)! < 0) {
            Q.push(w);
            D.set(w, D.get(v)! + 1);
          }
          if (D.get(w) === D.get(v)! + 1) {
            sigma.set(w, sigma.get(w)! + sigma.get(v)!);
            P.get(w)!.push(v);
          }
        }
      }
      
      const delta = new Map<string, number>();
      nodeList.forEach(v => delta.set(v, 0));
      
      while (S.length > 0) {
        const w = S.pop()!;
        for (const v of P.get(w)!) {
          const c = (sigma.get(v)! / sigma.get(w)!) * (1 + delta.get(w)!);
          delta.set(v, delta.get(v)! + c);
        }
        if (w !== s) {
          centrality.set(w, centrality.get(w)! + delta.get(w)!);
        }
      }
    }
    
    const max = Math.max(...centrality.values()) || 1;
    nodeList.forEach(n => centrality.set(n, (centrality.get(n)! / max) * 100));
    
    return centrality;
  }

  simulateOwnerAbsence(ownerDependentNodes: Set<string>, maxDepth: number): { 
    reachable: Set<string>; 
    unreachable: Set<string>;
    cascadeImpact: Map<string, number>;
  } {
    const entryPoints: string[] = [];
    const allNodes = new Set(this.nodes.keys());
    
    for (const [id, node] of this.nodes) {
      if (!node.isOwnerDependent) {
        const hasOwnerDependentInput = (this.incomingEdges.get(id) || []).some(
          parent => this.nodes.get(parent)?.isOwnerDependent
        );
        if (!hasOwnerDependentInput) {
          entryPoints.push(id);
        }
      }
    }
    
    const visited = new Set<string>();
    const queue: { node: string; level: number; path: string[] }[] = [];
    
    entryPoints.forEach(ep => {
      if (!ownerDependentNodes.has(ep)) {
        queue.push({ node: ep, level: 0, path: [] });
        visited.add(ep);
      }
    });
    
    const nodePaths = new Map<string, string[]>();
    
    while (queue.length > 0) {
      const { node, level, path } = queue.shift()!;
      const currentPath = [...path, node];
      nodePaths.set(node, currentPath);
      
      if (level >= maxDepth) continue;
      
      const neighbors = this.edges.get(node) || [];
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor) && !ownerDependentNodes.has(neighbor)) {
          visited.add(neighbor);
          queue.push({ node: neighbor, level: level + 1, path: currentPath });
        }
      }
    }
    
    const unreachable = new Set<string>();
    const cascadeImpact = new Map<string, number>();
    
    for (const node of allNodes) {
      if (!visited.has(node) && !ownerDependentNodes.has(node)) {
        unreachable.add(node);
        const incoming = this.incomingEdges.get(node) || [];
        const blockedBy = incoming.filter(p => ownerDependentNodes.has(p) || !visited.has(p));
        cascadeImpact.set(node, blockedBy.length);
      }
    }
    
    return { reachable: visited, unreachable, cascadeImpact };
  }

  getBlockingSteps(path: string[]): string[] {
    return path.filter(nodeId => {
      const node = this.nodes.get(nodeId);
      return node?.isOwnerDependent || node?.automationStatus === 'manual';
    }).map(id => this.nodes.get(id)?.name || id);
  }

  calculateRevenueImpact(nodeIds: Set<string>): number {
    let revenue = 0;
    const hourlyRates: Record<string, number> = {
      'HIGH': 500,
      'MEDIUM': 200,
      'LOW': 50
    };
    
    for (const id of nodeIds) {
      const node = this.nodes.get(id);
      if (node) {
        const rate = hourlyRates[node.criticality] || 100;
        const hours = node.manualHoursPerMonth / 30;
        revenue += rate * hours * 24;
      }
    }
    
    return Math.round(revenue);
  }
}

async function generateHeatmap(
  nodes: GraphNode[], 
  edges: GraphEdge[], 
  criticalPaths: CriticalPath[],
  pageRank: Map<string, number>,
  betweenness: Map<string, number>
): Promise<string> {
  const browser = await puppeteer.launch({ 
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 800 });
    
    const nodeData = nodes.map(n => ({
      id: n.id,
      name: n.name,
      type: n.type,
      isCritical: criticalPaths.some(cp => cp.blockingSteps.includes(n.name)),
      pageRank: pageRank.get(n.id) || 0,
      betweenness: betweenness.get(n.id) || 0,
      isOwnerDependent: n.isOwnerDependent
    }));
    
    const edgeData = edges.map(e => ({
      source: e.source,
      target: e.target,
      weight: e.weight
    }));
    
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <script src="https://d3js.org/d3.v7.min.js"></script>
        <style>
          body { margin: 0; background: #f8f9fa; }
          svg { width: 1200px; height: 800px; }
          .node { stroke: #fff; stroke-width: 2px; }
          .link { stroke: #999; stroke-opacity: 0.6; }
          .critical { fill: #dc3545; }
          .owner-dep { fill: #fd7e14; }
          .automated { fill: #28a745; }
          .system { fill: #6c757d; }
        </style>
      </head>
      <body>
        <svg id="viz"></svg>
        <script>
          const width = 1200, height = 800;
          const svg = d3.select("#viz");
          
          const simulation = d3.forceSimulation(${JSON.stringify(nodeData)})
            .force("link", d3.forceLink(${JSON.stringify(edgeData)}).id(d => d.id).distance(100))
            .force("charge", d3.forceManyBody().strength(-300))
            .force("center", d3.forceCenter(width / 2, height / 2))
            .force("collision", d3.forceCollide().radius(30));
          
          const link = svg.append("g")
            .selectAll("line")
            .data(${JSON.stringify(edgeData)})
            .enter().append("line")
            .attr("class", "link")
            .attr("stroke-width", d => Math.sqrt(d.weight));
          
          const node = svg.append("g")
            .selectAll("circle")
            .data(${JSON.stringify(nodeData)})
            .enter().append("circle")
            .attr("class", d => {
              if (d.isCritical) return "node critical";
              if (d.isOwnerDependent) return "node owner-dep";
              if (d.type === 'system') return "node system";
              return "node automated";
            })
            .attr("r", d => 5 + (d.pageRank * 20))
            .call(d3.drag());
          
          node.append("title")
            .text(d => d.name + " (PR: " + d.pageRank.toFixed(2) + ")");
          
          simulation.on("tick", () => {
            link
              .attr("x1", d => d.source.x)
              .attr("y1", d => d.source.y)
              .attr("x2", d => d.target.x)
              .attr("y2", d => d.target.y);
            node
              .attr("cx", d => d.x)
              .attr("cy", d => d.y);
          });
          
          // Stop after stabilization
          setTimeout(() => simulation.stop(), 3000);
        </script>
      </body>
      </html>
    `;
    
    await page.setContent(html, { waitUntil: 'networkidle0' });
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    const element = await page.$('svg');
    const screenshot = await element!.screenshot({ type: 'png' });
    
    return screenshot.toString('base64');
  } finally {
    await browser.close();
  }
}

export async function POST(request: NextRequest) {
  const session: Session = driver.session();
  
  try {
    const body = await request.json();
    const validated = requestSchema.parse(body);
    const { simulationId, workflowIds, analysisDepth } = validated;
    
    const simulationResult = await session.run(
      `MATCH (s:Simulation {id: $simulation