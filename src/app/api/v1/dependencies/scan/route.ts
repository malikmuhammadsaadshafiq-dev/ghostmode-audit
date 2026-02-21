import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { db } from '@/lib/db';
import { neo4jDriver } from '@/lib/neo4j';
import { clickhouseClient } from '@/lib/clickhouse';
import { verifyJWT } from '@/lib/auth';

const scanRequestSchema = z.object({
  simulationId: z.string().uuid(),
  scanDepth: z.enum(['surface', 'deep', 'comprehensive']),
  includeInactiveDays: z.number().int().min(1).max(365).default(90)
});

interface OAuthTokenRecord {
  provider: string;
  user_id: string;
  expires_at: Date;
  refresh_token: string;
  scopes: string[];
  is_service_account: boolean;
}

interface APILogEntry {
  api_key: string;
  user_id: string;
  endpoint: string;
  timestamp: string;
  key_type: 'service' | 'personal' | 'oauth';
  system_name: string;
}

interface PasswordManagerEntry {
  id: string;
  name: string;
  shared_with: string[];
  owner_id: string;
}

interface GraphSystem {
  id: string;
  name: string;
  category: 'saas' | 'api' | 'database';
}

interface GraphRelationship {
  source: string;
  target: string;
  type: string;
  weight: number;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Missing authorization header', code: 'AUTH_001' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const jwtPayload = await verifyJWT(token);
    if (!jwtPayload?.sub) {
      return NextResponse.json(
        { error: 'Invalid or expired token', code: 'AUTH_002' },
        { status: 401 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON body', code: 'PARSE_001' },
        { status: 400 }
      );
    }

    const validation = scanRequestSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { 
          error: 'Validation failed', 
          code: 'VALIDATION_001',
          details: validation.error.issues.map(i => `${i.path.join('.')}: ${i.message}`)
        },
        { status: 400 }
      );
    }

    const { simulationId, scanDepth, includeInactiveDays } = validation.data;
    const scanId = uuidv4();

    const simResult = await db.query(
      `SELECT id, owner_id, start_time, end_time, status 
       FROM simulations 
       WHERE id = $1`,
      [simulationId]
    );

    if (simResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Simulation not found', code: