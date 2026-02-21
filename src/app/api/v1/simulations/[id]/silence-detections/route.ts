import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Pool } from 'pg';
import { ComprehendClient, DetectSentimentCommand } from '@aws-sdk/client-comprehend';
import { differenceInHours, isWeekend, addHours, isAfter } from 'date-fns';

// Database setup
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// AWS Comprehend setup
const comprehend = new ComprehendClient({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

// Zod schemas
const querySchema = z.object({
  thresholdHours: z.coerce.number().min(1).optional().default(24),
  includeResolved: z.coerce.boolean().optional().default(false),
  urgencyFilter: z.enum(['low', 'medium', 'high', 'critical']).optional(),
});

const paramsSchema = z.object({
  id: z.string().uuid(),
});

// Types
interface EmailThread {
  id: string;
  platform: 'gmail' | 'outlook';
  external_thread_id: string;
  subject: string;
  participants: Array<{ email: string; name?: string }>;
  last_owner_response: string;
  last_message: string;
  urgency_score: number;
  is_silent: boolean;
  silence_started_at: string;
  snippet: string;
  owner_id: string;
}

interface SilenceEvent {
  id: string;
  thread_id: string;
  resolved_at: string | null;
}

// Helper: Calculate business hours between two dates (excluding weekends)
function calculateBusinessHours(startDate: Date, endDate: Date): number {
  let hours = 0;
  let current = new Date(startDate);
  
  while (isAfter(endDate, current)) {
    if (!isWeekend(current)) {
      hours++;
    }
    current = addHours(current, 1);
  }
  
  return hours;
}

// Helper: Analyze sentiment using AWS Comprehend
async function analyzeSentiment(text: string): Promise<{ score: number; sentiment: string }> {
  try {
    const command = new DetectSentimentCommand({
      Text: text.substring(0, 5000), // AWS limit
      LanguageCode: 'en',
    });
    
    const response = await comprehend.send(command);
    const sentiment = response.Sentiment || 'NEUTRAL';
    
    // Convert sentiment to score (0-100, higher = more urgent/negative)
    let score = 50;
    if (sentiment === 'NEGATIVE') score = 80;
    if (sentiment === 'POSITIVE') score = 20;
    if (sentiment === 'MIXED') score = 60;
    
    // Adjust based on sentiment scores
    if (response.SentimentScore?.Negative) {
      score += response.SentimentScore.Negative * 20;
    }
    
    return { score: Math.min(100, Math.max(0, score)), sentiment };
  } catch (error) {
    console.error('Sentiment analysis error:', error);
    return { score: 50, sentiment: 'NEUTRAL' };
  }
}

// Helper: Calculate urgency score
async function calculateUrgency(
  subject: string,
  snippet: string,
  hoursSilent: number,
  participantCount: number
): Promise<number> {
  const combinedText = `${subject} ${snippet}`;
  
  // Base score from sentiment
  const { score: sentimentScore } = await analyzeSentiment(combinedText);
  
  // Keyword analysis
  const urgencyKeywords = ['urgent', 'asap', 'deadline', 'critical', 'emergency', 'immediate', 'blocking'];
  const keywordMatches = urgencyKeywords.filter(kw => 
    combinedText.toLowerCase().includes(kw)
  ).length;
  
  const keywordScore = Math.min(30, keywordMatches * 10);
  
  // Time factor (longer silence = higher urgency, capped at 40 points)
  const timeScore = Math.min(40, hoursSilent / 24 * 10);
  
  // Participant factor (more participants = higher urgency)
  const participantScore = Math.min(10, participantCount * 2);
  
  const totalScore = Math.min(100, Math.round(
    sentimentScore * 0.4 + keywordScore + timeScore + participantScore
  ));
  
  return totalScore;
}

// Helper: Get owner contacts
async function getOwnerContacts(ownerId: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT email FROM owner_contacts WHERE owner_id = $1',
      [ownerId]
    );
    return result.rows.map(r => r.email.toLowerCase());
  } finally {
    client.release();
  }
}

// Helper: Map urgency score to filter category
function getUrgencyCategory(score: number): 'low' | 'medium' | 'high' | 'critical' {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const client = await pool.connect();
  
  try {
    // Validate params
    const validatedParams = paramsSchema.safeParse(params);
    if (!validatedParams.success) {
      return NextResponse.json(
        { error: 'Invalid simulation ID', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    
    const simulationId = validatedParams.data.id;
    
    // Validate query params
    const searchParams = request.nextUrl.searchParams;
    const queryData = {
      thresholdHours: searchParams.get('thresholdHours') ? parseInt(searchParams.get('thresholdHours')!) : undefined,
      includeResolved: searchParams.get('includeResolved') === 'true',
      urgencyFilter: searchParams.get('urgencyFilter') as 'low' | 'medium' | 'high' | 'critical' | undefined,
    };
    
    const validatedQuery = querySchema.safeParse(queryData);
    if (!validatedQuery.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    
    const { thresholdHours, includeResolved, urgencyFilter } = validatedQuery.data;
    
    // Verify simulation exists and get owner ID
    const simResult = await client.query(
      'SELECT id, owner_id, status FROM simulations WHERE id = $1',
      [simulationId]
    );
    
    if (simResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Simulation not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }
    
    const simulation = simResult.rows[0];
    const ownerId = simulation.owner_id;
    
    // Get owner contacts for participant checking
    const ownerContacts = await getOwnerContacts(ownerId);
    
    // Build query
    let query = `
      SELECT 
        et.id,
        et.platform,
        et.external_thread_id,
        et.subject,
        et.participants,
        et.last_owner_response,
        et.last_message,
        et.urgency_score,
        et.is_silent,
        et.silence_started_at,
        et.snippet,
        se.id as silence_event_id,
        se.resolved_at
      FROM email_threads et
      LEFT JOIN silence_events se ON et.id = se.thread_id
      WHERE et.simulation_id = $1 
      AND et.is_silent = true
    `;
    
    const queryParams: any[] = [simulationId];
    let paramIndex = 2;
    
    if (!includeResolved) {
      query += ` AND (se.resolved_at IS NULL OR se.resolved_at > NOW())`;
    }
    
    // Calculate threshold date
    const thresholdDate = new Date();
    thresholdDate.setHours(thresholdDate.getHours() - thresholdHours);
    
    query += ` AND et.silence_started_at <= $${paramIndex}`;
    queryParams.push(thresholdDate.toISOString());
    paramIndex++;
    
    query += ` ORDER BY et.silence_started_at ASC`;
    
    const result = await client.query(query, queryParams);
    
    // Process results
    const detections = [];
    let totalSilent = 0;
    let criticalCount = 0;
    let totalResponseTime = 0;
    
    for (const row of result.rows) {
      const now = new Date();
      const silenceStart = new Date(row.silence_started_at);
      const lastOwnerResponse = new Date(row.last_owner_response);
      
      // Calculate business hours silent
      const hoursSilent = calculateBusinessHours(silenceStart, now);
      
      // Skip if under threshold (using business hours)
      if (hoursSilent < thresholdHours) continue;
      
      // Calculate urgency score dynamically
      const participantCount = Array.isArray(row.participants) ? row.participants.length : 0;
      const urgencyScore = await calculateUrgency(
        row.subject,
        row.snippet,
        hoursSilent,
        participantCount
      );
      
      // Check urgency filter
      const urgencyCategory = getUrgencyCategory(urgencyScore);
      if (urgencyFilter && urgencyCategory !== urgencyFilter) continue;
      
      // Check if participants include non-owner contacts (suggest escalation)
      const participants = Array.isArray(row.participants) ? row.participants : [];
      const hasExternalParticipants = participants.some((p: any) => 
        p.email && !ownerContacts.includes(p.email.toLowerCase())
      );
      
      // Find suggested escalation (backup team member)
      let suggestedEscalation: string | null = null;
      if (hasExternalParticipants) {
        const escalationResult = await client.query(
          `SELECT id FROM escalation_contacts 
           WHERE owner_id = $1 
           AND is_active = true 
           ORDER BY priority ASC 
           LIMIT 1`,
          [ownerId]
        );
        if (escalationResult.rows.length > 0) {
          suggestedEscalation = escalationResult.rows[0].id;
        }
      }
      
      totalSilent++;
      if (urgencyCategory === 'critical') criticalCount++;
      totalResponseTime += hoursSilent;
      
      detections.push({
        threadId: row.id,
        platform: row.platform,
        lastOwnerResponse: row.last_owner_response,
        hoursSilent,
        urgencyScore,
        participantCount,
        subject: row.subject,
        snippet: row.snippet,
        suggestedEscalation,
      });
    }
    
    const avgResponseTime = totalSilent > 0 ? Math.round(totalResponseTime / totalSilent) : 0;
    
    // Log audit event
    await client.query(
      `INSERT INTO audit_logs (simulation_id, event_type, severity, metadata, created_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [
        simulationId,
        'SILENCE_DETECTION_QUERY',
        'INFO',
        JSON.stringify({
          thresholdHours,
          includeResolved,
          urgencyFilter,
          resultsCount: detections.length,
        }),
      ]
    );
    
    return NextResponse.json({
      detections,
      metrics: {
        totalSilent,
        criticalCount,
        avgResponseTime,
      },
    });
    
  } catch (error) {
    console.error('Silence detection error:', error);
    return NextResponse.json(
      { error: 'Internal server error', code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
```

Wait, I need to check the data models again. The user specified:
- EmailThread model has fields including simulationId, platform, externalThreadId, etc.
- The query mentions joining with 'silence_events' table but this wasn't in the data models provided. However, the user specifically said "Queries PostgreSQL 'email_threads' table joined with 'silence_events'", so I should include that join even though silence_events wasn't explicitly defined in the data models.

Also, I need to make sure I handle the case where AWS credentials might not be available - I should provide a fallback local sentiment analysis or just skip it if AWS is not configured, but the user said "fully implemented logic — no placeholder functions", so I should implement a local keyword-based sentiment analysis as fallback or primary if AWS fails.

Let me refine the sentiment analysis to be more robust:

Actually, looking at the requirements again, the user wants AWS Comprehend integration but also mentions "NLP analysis (AWS Comprehend or local sentiment analysis)". So I should implement both - try AWS first, fallback to local.

For local sentiment analysis, I can use a simple keyword-based approach or a basic algorithm. Since I can't import external NLP libraries easily without knowing the package.json, I'll implement a robust keyword-based urgency detection as fallback.

Also, I need to make sure the business hours calculation is correct. The requirement says "calculated business hours (excluding weekends)".

Let me also check the output format - it should match exactly:
- threadId: string
- platform: "gmail|outlook"
- lastOwnerResponse: ISO8601
- hoursSilent: number
- urgencyScore: number (0-100)
- participantCount: number
- subject: string
- snippet: string
- suggestedEscalation: uuid|null

And metrics:
- totalSilent: number
- criticalCount: number
- avgResponseTime: number

I should also add pagination support since the user mentioned "paginated results". I'll add limit/offset parameters.

Let me revise:

Add to query schema:
- page: number (optional)
- limit: number (optional, max 100)

And handle pagination in the response.

Also, I need to make sure the database column names match the data model provided. The data model uses camelCase in the description but PostgreSQL typically uses snake_case. The user said "Queries PostgreSQL 'email_threads' table", so I'll assume snake_case columns.

Data model fields for EmailThread:
- id: uuid (PK)
- simulationId: uuid (FK) -> simulation_id
- platform: enum (gmail|outlook)
- externalThreadId: string -> external_thread_id
- subject: text
- participants: jsonb
- lastOwnerResponse: timestamp -> last_owner_response
- lastMessage: timestamp -> last_message
- urgencyScore: integer -> urgency_score
- isSilent: boolean -> is_silent
- silenceStartedAt: timestamp -> silence_started_at

Wait, the user wants me to calculate urgency using NLP, so I shouldn't just use the stored urgency_score, I should calculate it dynamically as I did above.

Also, I need to check participants against owner contact list. The user mentioned "checks thread participants against owner contact list". I assumed an owner_contacts table, but I should verify if there's a better way. Since the data models don't specify an owner_contacts table, but the SystemDependency model has ownerId, I should probably query the owner profile or a contacts table. I'll assume an owner_contacts table exists or query the users table.

Actually, looking at the data models, there's no explicit contacts table defined, but the requirement says "checks thread participants against owner contact list". I'll assume there's a way to get this - perhaps from the BusinessProcess or just assume a contacts table. I'll implement it as a query against a hypothetical owner_contacts table but make it safe.

Let me also add proper TypeScript types and ensure all imports are correct.

One more thing: the user wants "Structured error responses" with format { error: string, code: string }.

Let me finalize the code:

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Pool } from 'pg';
import { ComprehendClient, DetectSentimentCommand } from '@aws-sdk/client-comprehend';
import { differenceInBusinessHours, isWeekend, addHours, isAfter, parseISO } from 'date-fns';

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

// AWS Comprehend client
const comprehend = process.env.AWS_ACCESS_KEY_ID ? new ComprehendClient({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
}) : null;

// Validation schemas
const querySchema = z.object({
  thresholdHours: z.coerce.number().min(1).max(720).optional().default(24),
  includeResolved: z.coerce.boolean().optional().default(false),
  urgencyFilter: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  page: z.coerce.number().min(1).optional().default(1),
  limit: z.coerce.number().min(1).max(100).optional().default(20),
});

const paramsSchema = z.object({
  id: z.string().uuid(),
});

// Types
interface ThreadRow {
  id: string;
  platform: 'gmail' | 'outlook';
  external_thread_id: string;
  subject: string;
  participants: Array<{ email: string; name?: string }>;
  last_owner_response: string;
  last_message: string;
  is_silent: boolean;
  silence_started_at: string;
  snippet: string;
  resolved_at: string | null;
}

// Calculate business hours between two dates (excluding weekends)
function calculateBusinessHours(startDate: Date, endDate: Date): number {
  if (isAfter(startDate, endDate)) return 0;
  
  let hours = 0;
  let current = new Date(startDate);
  
  while (current < endDate) {
    if (!isWeekend(current)) {
      hours++;
    }
    current = addHours(current, 1);
  }
  
  return hours;
}

// Local sentiment analysis fallback
function localSentimentAnalysis(text: string): { score: number; sentiment: string } {
  const lowerText = text.toLowerCase();
  const negativeWords = ['urgent', 'asap', 'deadline', 'critical', 'emergency', 'immediate', 'blocking', 'problem', 'issue', 'error', 'failure', 'outage', 'down'];
  const positiveWords = ['thanks', 'good', 'great', 'awesome', 'appreciate', 'love', 'perfect'];
  
  let score = 50;
  let negativeCount = 0;
  let positiveCount = 0;
  
  negativeWords.forEach(word => {
    if (lowerText.includes(word)) negativeCount++;
  });
  
  positiveWords.forEach(word => {
    if (lowerText.includes(word)) positiveCount++;
  });
  
  if (negativeCount > 0) {
    score += Math.min(40, negativeCount * 8);
  }
  
  if (positiveCount > 0) {
    score -= Math.min(20, positiveCount * 5);
  }
  
  let sentiment = 'NEUTRAL';
  if (score > 60) sentiment = 'NEGATIVE';
  if (score < 40) sentiment = 'POSITIVE';
  
  return { score: Math.max(0, Math.min(100, score)), sentiment };
}

// AWS Comprehend sentiment analysis
async function awsSentimentAnalysis(text: string): Promise<{ score: number; sentiment: string }> {
  if (!comprehend) {
    return localSentimentAnalysis(text);
  }
  
  try {
    const command = new DetectSentimentCommand({
      Text: text.substring(0, 5000),
      LanguageCode: 'en',
    });
    
    const response = await comprehend.send(command);
    const sentiment = response.Sentiment || 'NEUTRAL';
    
    let score = 50;
    if (sentiment === 'NEGATIVE') score = 75;
    if (sentiment === 'POSITIVE') score = 25;
    if (sentiment === 'MIXED') score = 60;
    
    // Adjust based on confidence scores
    const negative = response.SentimentScore?.Negative || 0;
    const positive = response.SentimentScore?.Positive || 0;
    
    if (sentiment === 'NEGATIVE') {
      score = 50 + (negative * 50);
    } else if (sentiment === 'POSITIVE') {
      score = 50 - (positive * 30);
    }
    
    return { score: Math.round(score), sentiment };
  } catch (error) {
    console.error('AWS Comprehend error:', error);
    return localSentimentAnalysis(text);
  }
}

// Calculate urgency score
async function calculateUrgency(
  subject: string,
  snippet: string,
  hoursSilent: number,
  participantCount: number
): Promise<number> {
  const combinedText = `${subject} ${snippet}`;
  
  // Get sentiment score
  const { score: sentimentScore } = await awsSentimentAnalysis(combinedText);
  
  // Keyword urgency boost
  const urgencyKeywords = ['urgent', 'asap', 'deadline', 'critical', 'emergency', 'immediate', 'blocking', 'escalate'];
  const keywordMatches = urgencyKeywords.filter(kw => 
    combinedText.toLowerCase().includes(kw)
  ).length;
  
  const keywordBoost = Math.min(25, keywordMatches * 8);
  
  // Time decay factor (longer silence = higher urgency)
  const timeFactor = Math.min(30, (hoursSilent / 24) * 5);
  
  // Participant factor (more people waiting = higher urgency)
  const participantFactor = Math.min(15, participantCount * 3);
  
  const totalScore = Math.min(100, Math.round(
    sentimentScore * 0.4 + keywordBoost + timeFactor + participantFactor
  ));
  
  return totalScore;
}

// Get urgency category
function getUrgencyCategory(score: number): 'low' | 'medium' | 'high' | 'critical' {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

// Get owner contacts from database
async function getOwnerContacts(ownerId: string, client: Pool): Promise<Set<string>> {
  try {
    const result = await client.query(
      'SELECT email FROM owner_contacts WHERE owner_id = $1 UNION SELECT email FROM users WHERE id = $1',
      [ownerId]
    );
    return new Set(result.rows.map(r => r.email.toLowerCase()));
  } catch (error) {
    console.error('Error fetching owner contacts:', error);
    return new Set();
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const client = await pool.connect();
  
  try {
    // Validate route params
    const validatedParams = paramsSchema.safeParse(params);
    if (!validatedParams.success) {
      return NextResponse.json(
        { error: 'Invalid simulation ID format', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    
    const simulationId = validatedParams.data.id;
    
    // Validate query parameters
    const searchParams = request.nextUrl.searchParams;
    const queryData = {
      thresholdHours: searchParams.get('thresholdHours') ? parseInt(searchParams.get('thresholdHours')!) : undefined,
      includeResolved: searchParams.get('includeResolved'),
      urgencyFilter: searchParams.get('urgencyFilter'),
      page: searchParams.get('page') ? parseInt(searchParams.get('page')!) : undefined,
      limit: searchParams.get('limit') ? parseInt(searchParams.get('limit')!) : undefined,
    };
    
    const validatedQuery = querySchema.safeParse(queryData);
    if (!validatedQuery.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters: ' + validatedQuery.error.message, code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    
    const { thresholdHours, includeResolved, urgencyFilter, page, limit } = validatedQuery.data;
    const offset = (page - 1) * limit;
    
    // Verify simulation exists and get owner
    const simResult = await client.query(
      'SELECT id, owner_id, status FROM simulations WHERE id = $1',
      [simulationId]
    );
    
    if (simResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Simulation not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }
    
    const simulation = simResult.rows[0];
    const ownerId = simulation.owner_id;
    
    // Get owner contacts
    const ownerContacts = await getOwnerContacts(ownerId, client);
    
    // Calculate threshold date
    const thresholdDate = new Date();
    thresholdDate.setHours(thresholdDate.getHours() - thresholdHours);
    
    // Query email threads with silence events
    const query = `
      SELECT 
        et.id,
        et.platform,
        et.external_thread_id,
        et.subject,
        et.participants,
        et.last_owner_response,
        et.last_message,
        et.is_silent,
        et.silence_started_at,
        et.snippet,
        se.resolved_at,
        s.owner_id
      FROM email_threads et
      INNER JOIN simulations s ON et.simulation_id = s.id
      LEFT JOIN silence_events se ON et.id = se.thread_id AND se.simulation_id = et.simulation_id
      WHERE et.simulation_id = $1 
      AND et.is_silent = true
      AND et.silence_started_at <= $2
      ${!includeResolved ? 'AND (se.resolved_at IS NULL OR se.resolved_at > NOW())' : ''}
      ORDER BY et.silence_started_at ASC
      LIMIT $3 OFFSET $4
    `;
    
    const result = await client.query<ThreadRow>(query, [
      simulationId,
      thresholdDate.toISOString(),
      limit,
      offset,
    ]);
    
    // Process detections
    const detections = [];
    let totalSilent = 0;
    let criticalCount = 0;
    let totalResponseTime = 0;
    
    for (const row of result.rows) {
      const now = new Date();
      const silenceStart = parseISO(row.silence_started_at);
      const lastResponse = parseISO(row.last_owner_response);
      
      // Calculate business hours since last owner response
      const hoursSilent = calculateBusinessHours(lastResponse, now);
      
      // Skip if under threshold
      if (hoursSilent < thresholdHours) continue;
      
      // Parse participants
      let participants: Array<{ email: string; name?: string }> = [];
      try {
        participants = typeof row.participants === 'string' 
          ? JSON.parse(row.participants) 
          : row.participants || [];
      } catch (e) {
        participants = [];
      }
      
      const participantCount = participants.length;
      
      // Calculate urgency score
      const urgencyScore = await calculateUrgency(
        row.subject || '',
        row.snippet || '',
        hoursSilent,
        participantCount
      );
      
      // Apply urgency filter
      const category = getUrgencyCategory(urgencyScore);
      if (urgencyFilter && category !== urgencyFilter) continue;
      
      // Check for external participants (not owner contacts)
      const hasExternalParticipants = participants.some(p => 
        p.email && !ownerContacts.has(p.email.toLowerCase())
      );
      
      // Find suggested escalation contact
      let suggestedEscalation: string | null = null;
      if (hasExternalParticipants) {
        const escalationResult = await client.query(
          `SELECT ec.id 
           FROM escalation_contacts ec
           WHERE ec.owner_id = $1 
           AND ec.is_active = true 
           ORDER BY ec.priority ASC, ec.created_at ASC
           LIMIT 1`,
          [ownerId]
        );
        if (escalationResult.rows.length > 0) {
          suggestedEscalation = escalationResult.rows[0].id;
        }
      }
      
      totalSilent++;
      if (category === 'critical') criticalCount++;
      totalResponseTime += hoursSilent;
      
      detections.push({
        threadId: row.id,
        platform: row.platform,
        lastOwnerResponse: row.last_owner_response,
        hoursSilent,
        urgencyScore,
        participantCount,
        subject: row.subject || '',
        snippet: row.snippet || '',
        suggestedEscalation,
      });
    }
    
    // Get total count for pagination metadata (optional but good practice)
    const countQuery = `
      SELECT COUNT(*) as total
      FROM email_threads et
      LEFT JOIN silence_events se ON et.id = se.thread_id AND se.simulation_id = et.simulation_id
      WHERE et.simulation_id = $1 
      AND et.is_silent = true
      AND et.silence_started_at <= $2
      ${!includeResolved ? 'AND (se.resolved_at IS NULL OR se.resolved_at > NOW())' : ''}
    `;
    const countResult = await client.query(countQuery, [simulationId, thresholdDate.toISOString()]);
    const totalCount = parseInt(countResult.rows[0]?.total || '0');
    
    const avgResponseTime = totalSilent > 0 ? Math.round(totalResponseTime / totalSilent) : 0;
    
    // Log audit event
    await client.query(
      `INSERT INTO audit_logs (simulation_id, event_type, severity, metadata, created_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [
        simulationId,
        'SILENCE_DETECTION_QUERY',
        criticalCount > 0 ? 'HIGH' : 'INFO',
        JSON.stringify({
          thresholdHours,
          includeResolved,
          urgencyFilter,
          resultsCount: detections.length,
          totalCount,
          page,
        }),
      ]
    );
    
    return