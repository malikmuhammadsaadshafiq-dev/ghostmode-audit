import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { db } from '@/lib/db';

const redisConnection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const simulationQueue = new Queue('ghost-mode-simulations', {
  connection: redisConnection,
});

const backupUserSchema = z.object({
  userId: z.string().uuid(),
  role: z.string(),
  maxEscalationsPerDay: z.number().int().positive(),
});

const emailForwardingRuleSchema = z.object({
  fromPattern: z.string(),
  forwardTo: z.string().email(),
});

const escalationConfigSchema = z.object({
  backupUsers: z.array(backupUserSchema).min(1),
  urgencyKeywords: z.array(z.string()),
  autoRespondersEnabled: z.boolean(),
});

const interceptConfigSchema = z.object({
  pauseWebhooks: z.array(z.string().url()),
  emailForwardingRules: z.array(emailForwardingRuleSchema),
  silenceThresholdHours: z.number().int().positive().default(24),
});

const createSimulationSchema = z.object({
  ownerId: z.string().uuid(),
  durationDays: z.number().int().max(14).default(5),
  startTime: z.string().datetime(),
  escalationConfig: escalationConfigSchema,
  interceptConfig: interceptConfigSchema,
});

async function validateOAuthToken(provider: string, accessToken: string): Promise<boolean> {
  try {
    if (provider === 'gmail') {
      const response = await fetch(`https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      return response.status === 200;
    } else if (provider === 'outlook') {
      const response = await fetch('https://graph.microsoft.com/v1.0/me', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Accept': 'application/json',
        },
      });
      return response.status === 200;
    }
    return false;
  } catch (error) {
    return false;
  }
}

async function getOwnerOAuthTokens(ownerId: string): Promise<Array<{provider: string, accessToken: string}>> {
  const result = await db.query(
    'SELECT provider, access_token FROM oauth_tokens WHERE owner_id = $1 AND provider IN ($2, $3)',
    [ownerId, 'gmail', 'outlook']
  );
  return result.rows.map((row: any) => ({
    provider: row.provider,
    accessToken: row.access_token,
  }));
}

async function testWebhookReachability(urls: string[]): Promise<Record<string, boolean>> {
  const results: Record<string, boolean> = {};
  
  await Promise.all(urls.map(async (url) => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      
      const response = await fetch(url, {
        method: 'HEAD',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      results[url] = response.status < 500;
    } catch (error) {
      results[url] = false;
    }
  }));
  
  return results;
}

async function checkBackupUserStatus(ownerId: string, backupUsers: Array<{userId: string}>): Promise<'pending' | 'confirmed'> {
  const userIds = backupUsers.map(u => u.userId);
  
  const result = await db.query(
    `SELECT COUNT(DISTINCT user_id) as confirmed_count 
     FROM backup_user_confirmations 
     WHERE owner_id = $1 
     AND user_id = ANY($2) 
     AND status = 'confirmed'`,
    [ownerId, userIds]
  );
  
  const confirmedCount = parseInt(result.rows[0].confirmed_count);
  return confirmedCount === userIds.length ? 'confirmed' : 'pending';
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validatedData = createSimulationSchema.parse(body);
    
    const simulationId = randomUUID();
    const simulationToken = randomUUID();
    
    const start