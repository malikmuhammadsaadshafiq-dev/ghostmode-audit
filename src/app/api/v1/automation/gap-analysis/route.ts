import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import Fuse from 'fuse.js';
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const requestSchema = z.object({
  simulationId: z.string().uuid(),
  processCategories: z.array(z.string()).default([]),
  minRoiThreshold: z.number().min(0).max(10000).default(0),
});

interface BusinessProcess {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  manualHoursPerMonth: number;
  automationStatus: string;
  criticality: string;
}

interface ZapierApp {
  id: string;
  name: string;
  description: string;
  slug: string;
}

interface MakeApp {
  name: string;
  label: string;
  description: string;
}

interface TemplateMatch {
  id: string;
  platform: 'zapier' | 'make';
  title: string;
  description: string;
  apps: string[];
  connectionCount: number;
}

interface MatchedTemplate {
  templateId: string;
  platform: 'zapier' | 'make';
  matchConfidence: number;
  setupTime: number;
  projectedMonthlySavings: number;
  roi: number;
}

interface Gap {
  processId: string;
  currentManualTime: number;
  matchedTemplates: MatchedTemplate[];
  implementationComplexity: 'low' | 'medium' | 'high';
}

async function getOwnerIdFromSimulation(simulationId: string): Promise<string> {
  const query = 'SELECT owner_id FROM simulations WHERE id = $1';
  const result = await pool.query(query, [simulationId]);
  
  if (result.rows.length === 0) {
    throw new Error('Simulation not found');
  }
  
  return result.rows[0].owner_id;
}

async function fetchManualProcesses(ownerId: string, categories: string[]): Promise<BusinessProcess[]> {
  let query = `
    SELECT id, owner_id, name, description, manual_hours_per_month, automation_status, criticality 
    FROM business_processes 
    WHERE owner_id = $1 
    AND automation_status = 'manual'
  `;
  
  const params: any[] = [ownerId];
  
  if (categories.length > 0) {
    query += ` AND criticality = ANY($2::text[])`;
    params.push(categories);
  }
  
  const result = await pool.query(query, params);
  
  return result.rows.map(row => ({
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description || '',
    manualHoursPerMonth: parseFloat(row.manual_hours_per_month) || 0,
    automationStatus: row.automation_status,
    criticality: row.criticality,
  }));
}

async function fetchZapierTemplates(): Promise<TemplateMatch[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    
    const response = await fetch('https://api.zapier.com/v1/apps', {
      headers: {
        'Authorization': `Bearer ${process.env.ZAPIER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });
    
    clearTimeout(timeout);
    
    if (!response.ok) {
      console.error(`Zapier API error: ${response.status}`);
      return [];
    }
    
    const data = await response.json();
    
    return (data.apps || []).map((app: ZapierApp) => ({
      id: app.id || app.slug,
      platform: 'zapier' as const,
      title: app.name,
      description: app.description || '',
      apps: [app.slug || app.name],
      connectionCount: 1,
    }));
  } catch (error) {
    console.error('Zapier fetch error:', error);
    return [];
  }
}

async function fetchMakeTemplates(): Promise<TemplateMatch[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    
    const response = await fetch('https://api.integromat.com/v1/apps', {
      headers: {
        'Authorization': `Token ${process.env.MAKE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });
    
    clearTimeout(timeout);
    
    if (!response.ok) {
      console.error(`Make API error: ${response.status}`);
      return [];
    }
    
    const data = await response.json();
    
    return (data.apps || []).map((app: MakeApp) => ({
      id: app.name,
      platform: 'make' as const,
      title: app.label,
      description: app.description || '',
      apps: [app.name],
      connectionCount: 1,
    }));
  } catch (error) {
    console.error('Make fetch error:', error);
    return [];
  }
}

function calculateComplexity(connectionCount: number): 'low' | 'medium' | 'high' {
  if (connectionCount <= 2) return 'low';
  if (connectionCount <= 4) return 'medium';
  return 'high';
}

function calculateRoi(manualHoursMonthly: number, hourlyRate: number, automationMonthlyCost: number): number {
  const manualCost = manualHoursMonthly * hourlyRate;
  const netSavings = manualCost - automationMonthlyCost;
  
  if (automationMonthlyCost === 0) return manualCost > 0 ? 9999 : 0;
  
  return (netSavings / automationMonthlyCost) * 100;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validated = requestSchema.parse(body);
    
    const { simulationId, processCategories, minRoiThreshold } = validated;
    
    const ownerId = await getOwnerIdFromSimulation(simulationId);
    const processes = await fetchManualProcesses(ownerId, processCategories);
    
    if (processes.length === 0) {
      return NextResponse.json({
        gaps: [],
        totalOpportunityCost: 0,
      });
    }
    
    const [zapierTemplates, makeTemplates] = await Promise.all([
      fetchZapierTemplates(),
      fetchMakeTemplates(),
    ]);
    
    const allTemplates = [...zapierTemplates, ...makeTemplates];
    
    if (allTemplates.length === 0) {
      return NextResponse.json({
        gaps: [],
        totalOpportunityCost: 0,
      });
    }
    
    const fuseOptions