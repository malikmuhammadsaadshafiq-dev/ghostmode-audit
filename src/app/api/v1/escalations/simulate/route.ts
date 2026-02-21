import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import OpenAI from 'openai';
import sgMail from '@sendgrid/mail';
import twilio from 'twilio';
import { Queue } from 'bullmq';
import Imap from 'imap-simple';
import { db } from '@/lib/db'; // Assuming this exists
import { verifyJwt } from '@/lib/auth'; // Assuming this exists

// Zod schemas
const inputSchema = z.object({
  simulationId: z.string().uuid(),
  testScenario: z.enum(['standard', 'crisis', 'peak_load']),
  mockRequestCount: z.number().int().min(1).max(100).default(5),
  urgencyDistribution: z.object({
    critical: z.number().min(0).max(1),
    high: z.number().min(0).max(1),
    medium: z.number().min(0).max(1)
  }).refine(data => data.critical + data.high + data.medium === 1, {
    message: "Urgency distribution must sum to 1"
  })
});

// Types based on output schema
interface EscalationResult {
  requestId: string;
  escalationPath: string[];
  sentAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  responseTimeSeconds: number | null;
  escalationLevel: number;
}

interface AggregateMetrics {
  avgResponseTime: number;
  escalationSuccessRate: number;
  bottleneckUsers: string[];
}

// Service initialization
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
sgMail.setApiKey(process.env.SENDGRID_API_KEY);
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
const escalationQueue = new Queue('escalation-simulation', {
  connection: { host: 'localhost', port: 6379 } // From requirements
});

// Helper functions...
```

Now the implementation details:

1. **Generate Mock Requests**: Use GPT-4 to generate realistic business requests based on the simulation context.

2. **Send Notifications**: 
   - Email via SendGrid with custom headers X-Simulation-Id, X-Request-Id, Subject prefix [SIMULATION]
   - SMS via Twilio with prefix "SIMULATION: "
   - Include tracking pixel for opens (1x1 image with unique URL)
   - Include tracking links for clicks

3. **IMAP Monitoring**: 
   - Connect to reply-to inbox
   - Search for replies to the sent messages
   - Match by Message-ID or custom headers
   - Update database when found

4. **Cascade Escalation**:
   - If no response in 30 mins, escalate to next level
   - Use BullMQ delayed jobs (30 minutes delay)

5. **Database Operations**:
   - Insert EscalationEvent records
   - Update Simulation status
   - Query backup team members

Let me write the actual implementation:

Key considerations:
- The endpoint must be async and return JSON
- Must handle errors with the specified format { error: string, code: string }
- Must validate JWT auth (bearer token)
- Must check if simulation exists and is active

For the database queries, I'll write them as if using a generic SQL client or Prisma. Since the user specified the data models, I'll reference those tables.

The GPT-4 prompt should include business context from the simulation settings.

The IMAP monitoring is tricky because it needs to be persistent. In a real implementation, this would be a separate service, but for this file, I'll implement a function that sets up the monitoring and handles the initial check, with the understanding that in production this would be a background worker.

Actually, given the constraints of a single file and "fully implemented", I'll implement the logic that:
1. Creates the records
2. Sends the notifications
3. Schedules the follow-up jobs
4. Returns the initial state

The cascade escalation logic will be defined as a separate function that can be called by the queue worker, but for the sake of completeness, I'll include the queue processor logic in the file or at least the job definition.

Wait, in Next.js App Router, we can't easily define the BullMQ worker in the same file as the route handler in a way that it will run. But I can define the processor function and export it, or include it as a named export.

Actually, the user asked for "ONLY this one file", so I should include everything needed. I'll define the worker processor as a separate function that would be imported by the actual worker file, but since this is the only file, I'll include it.

But the route.ts file in Next.js 14 typically exports the HTTP methods (GET, POST, etc.). I can also export other functions.

Let me write the complete code:

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import OpenAI from 'openai';
import sgMail from '@sendgrid/mail';
import { Twilio } from 'twilio';
import { Queue, Job } from 'bullmq';
import { simpleParser } from 'mailparser';
import { ImapFlow } from 'imapflow';
import { db } from '@/lib/db';
import { verifyAuth } from '@/lib/auth';

// Validation schemas
const urgencyDistributionSchema = z.object({
  critical: z.number().min(0).max(1),
  high: z.number().min(0).max(1),
  medium: z.number().min(0).max(1)
}).refine((data) => {
  const sum = data.critical + data.high + data.medium;
  return Math.abs(sum - 1) < 0.001;
}, {
  message: "Urgency distribution must sum to 1"
});

const inputSchema = z.object({
  simulationId: z.string().uuid(),
  testScenario: z.enum(['standard', 'crisis', 'peak_load']),
  mockRequestCount: z.number().int().min(1).max(100).default(5),
  urgencyDistribution: urgencyDistributionSchema
});

// Service clients
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
sgMail.setApiKey(process.env.SENDGRID_API_KEY || '');
const twilioClient = new Twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

// Redis connection for BullMQ
const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD
};

const escalationQueue = new Queue('escalation-simulation', {
  connection: redisConnection,
  defaultJobOptions: {
    removeOnComplete: 100,
    removeOnFail: 50
  }
});

// Types
interface MockRequest {
  id: string;
  urgency: 'critical' | 'high' | 'medium';
  requestType: string;
  description: string;
  businessContext: string;
}

interface BackupTeamMember {
  id: string;
  email: string;
  phone: string | null;
  escalationLevel: number;
  userId: string;
}

interface EscalationResult {
  requestId: string;
  escalationPath: string[];
  sentAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  responseTimeSeconds: number | null;
  escalationLevel: number;
}

// Error helper
function createErrorResponse(error: string, code: string, status: number = 400) {
  return NextResponse.json({ error, code }, { status });
}

// Generate mock requests using GPT-4
async function generateMockRequests(
  simulationId: string,
  count: number,
  scenario: string,
  distribution: { critical: number; high: number; medium: number }
): Promise<MockRequest[]> {
  // Fetch simulation config for context
  const simulation = await db.simulation.findUnique({
    where: { id: simulationId },
    include: { owner: true }
  });

  if (!simulation) throw new Error('Simulation not found');

  const urgencies: Array<'critical' | 'high' | 'medium'> = [];
  for (let i = 0; i < count; i++) {
    const rand = Math.random();
    if (rand < distribution.critical) urgencies.push('critical');
    else if (rand < distribution.critical + distribution.high) urgencies.push('high');
    else urgencies.push('medium');
  }

  const requests: MockRequest[] = [];
  
  for (let i = 0; i < count; i++) {
    const urgency = urgencies[i];
    
    const completion = await openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `Generate a realistic business escalation request for a ${scenario} scenario. 
          Business context: ${simulation.config?.businessContext || 'General business operations'}.
          Owner: ${simulation.owner?.name || 'Business Owner'}.
          Return JSON only: { "requestType": "string", "description": "string", "businessContext": "string" }`
        },
        {
          role: 'user',
          content: `Generate a ${urgency} urgency mock request that would test delegation effectiveness.`
        }
      ],
      temperature: 0.7,
      response_format: { type: 'json_object' }
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error('Failed to generate mock request');

    const parsed = JSON.parse(content);
    requests.push({
      id: uuidv4(),
      urgency,
      requestType: parsed.requestType,
      description: parsed.description,
      businessContext: parsed.businessContext
    });
  }

  return requests;
}

// Send notification via SendGrid and Twilio
async function sendEscalationNotification(
  request: MockRequest,
  teamMember: BackupTeamMember,
  simulationId: string,
  trackingDomain: string
): Promise<{ emailMessageId: string; smsSid: string | null }> {
  const trackingPixelUrl = `${trackingDomain}/api/v1/tracking/pixel?sim=${simulationId}&req=${request.id}&user=${teamMember.userId}`;
  const trackingLinkUrl = `${trackingDomain}/api/v1/tracking/click?sim=${simulationId}&req=${request.id}&user=${teamMember.userId}&redirect=`;
  
  const emailHtml = `
    <div style="border: 3px solid #ff6b6b; padding: 20px; margin: 10px;">
      <h1 style="color: #ff6b6b;">[SIMULATION] URGENT: ${request.urgency.toUpperCase()} - ${request.requestType}</h1>
      <p><strong>This is a simulation test.</strong> No actual action required.</p>
      <hr/>
      <h2>${request.requestType}</h2>
      <p>${request.description}</p>
      <p><strong>Business Context:</strong> ${request.businessContext}</p>
      <p><strong>Urgency:</strong> ${request.urgency}</p>
      <p><strong>Simulation ID:</strong> ${simulationId}</p>
      <p><strong>Request ID:</strong> ${request.id}</p>
      <a href="${trackingLinkUrl}${encodeURIComponent('https://example.com/respond')}" style="padding: 10px 20px; background: #007bff; color: white; text-decoration: none; border-radius: 5px;">Simulate Response</a>
      <img src="${trackingPixelUrl}" width="1" height="1" alt="" />
    </div>
  `;

  const emailMsg = {
    to: teamMember.email,
    from: process.env.FROM_EMAIL || 'simulation@ghostmode.app',
    subject: `[SIMULATION] [${request.urgency.toUpperCase()}] ${request.requestType}`,
    html: emailHtml,
    headers: {
      'X-Simulation-Id': simulationId,
      'X-Request-Id': request.id,
      'X-Escalation-Level': teamMember.escalationLevel.toString(),
      'X-Test-Scenario': 'true',
      'Precedence': 'bulk'
    },
    customArgs: {
      simulation_id: simulationId,
      request_id: request.id,
      user_id: teamMember.userId
    }
  };

  const [emailResult] = await sgMail.send(emailMsg);
  
  let smsSid: string | null = null;
  
  if (teamMember.phone && request.urgency === 'critical') {
    const sms = await twilioClient.messages.create({
      body: `[SIMULATION] CRITICAL: ${request.requestType}. Check email ${teamMember.email}. SimID: ${simulationId}`,
      to: teamMember.phone,
      from: process.env.TWILIO_PHONE_NUMBER
    });
    smsSid = sms.sid;
  }

  return {
    emailMessageId: emailResult.headers['x-message-id'] || uuidv4(),
    smsSid
  };
}

// Setup IMAP monitoring for replies
async function setupReplyMonitoring(
  simulationId: string,
  requestId: string,
  teamMemberEmail: string
): Promise<void> {
  // In production, this would spawn a background worker or use webhooks
  // For this implementation, we schedule a job to check for replies
  await escalationQueue.add('monitor-reply', {
    simulationId,
    requestId,
    teamMemberEmail,
    startedAt: Date.now()
  }, {
    delay: 60000, // Check after 1 minute
    attempts: 30, // Check for 30 minutes total
    backoff: {
      type: 'fixed',
      delay: 60000 // Every minute
    }
  });
}

// Process cascade escalation
async function processCascadeEscalation(
  simulationId: string,
  requestId: string,
  currentLevel: number
): Promise<void> {
  const event = await db.escalationEvent.findFirst({
    where: { simulationId, requestType: requestId }
  });

  if (!event || event.acknowledgedAt) return; // Already acknowledged

  // Get next level team member
  const nextTeamMember = await db.backupTeamMember.findFirst({
    where: {
      simulationId,
      escalationLevel: currentLevel + 1
    },
    orderBy: { escalationLevel: 'asc' }
  });

  if (!nextTeamMember) return; // No more escalation levels

  // Generate new request for escalation
  const mockRequest: MockRequest = {
    id: uuidv4(),
    urgency: 'critical',
    requestType: `ESCALATED: ${event.requestType}`,
    description: `Previous level ${currentLevel} did not respond within threshold. ${event.requestType}`,
    businessContext: 'Escalation cascade'
  };

  const { emailMessageId } = await sendEscalationNotification(
    mockRequest,
    nextTeamMember,
    simulationId,
    process.env.APP_URL || 'https://app.ghostmode.com'
  );

  await db.escalationEvent.create({
    data: {
      id: uuidv4(),
      simulationId,
      requestType: mockRequest.id,
      sentAt: new Date(),
      escalationPath: [...(event.escalationPath as string[]), nextTeamMember.userId],
      responseTimeSeconds: null,
      success: false
    }
  });

  // Schedule next cascade check
  await escalationQueue.add('cascade-escalation', {
    simulationId,
    requestId: mockRequest.id,
    currentLevel: currentLevel + 1
  }, {
    delay: 30 * 60 * 1000 // 30 minutes
  });
}

// Calculate metrics
function calculateMetrics(results: EscalationResult[]): {
  avgResponseTime: number;
  escalationSuccessRate: number;
  bottleneckUsers: string[];
} {
  const acknowledged = results.filter(r => r.acknowledgedAt);
  const responseTimes = acknowledged
    .map(r => r.responseTimeSeconds)
    .filter((t): t is number => t !== null);
  
  const avgResponseTime = responseTimes.length > 0 
    ? responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length 
    : 0;
  
  const escalationSuccessRate = results.length > 0 
    ? (acknowledged.length / results.length) * 100 
    : 0;

  // Find bottleneck users (users with highest escalation levels or no response)
  const userResponseCounts: Record<string, { count: number; level: number; responded: boolean }> = {};
  
  results.forEach(r => {
    const userId = r.escalationPath[r.escalationPath.length - 1];
    if (!userResponseCounts[userId]) {
      userResponseCounts[userId] = { count: 0, level: r.escalationLevel, responded: !!r.acknowledgedAt };
    }
    userResponseCounts[userId].count++;
    if (r.escalationLevel > userResponseCounts[userId].level) {
      userResponseCounts[userId].level = r.escalationLevel;
    }
  });

  const bottleneckUsers = Object.entries(userResponseCounts)
    .filter(([_, data]) => !data.responded || data.level > 2)
    .map(([userId]) => userId);

  return {
    avgResponseTime,
    escalationSuccessRate,
    bottleneckUsers
  };
}

// Main handler
export async function POST(request: NextRequest) {
  try {
    // Auth validation
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return createErrorResponse('Unauthorized', 'AUTH_MISSING_TOKEN', 401);
    }

    const token = authHeader.substring(7);
    const payload = await verifyAuth(token);
    if (!payload) {
      return createErrorResponse('Invalid token', 'AUTH_INVALID_TOKEN', 401);
    }

    // Input validation
    const body = await request.json();
    const validationResult = inputSchema.safeParse(body);
    
    if (!validationResult.success) {
      return createErrorResponse(
        validationResult.error.errors.map(e => e.message).join(', '),
        'VALIDATION_ERROR',
        400
      );
    }

    const { simulationId, testScenario, mockRequestCount, urgencyDistribution } = validationResult.data;

    // Verify simulation exists and is active
    const simulation = await db.simulation.findUnique({
      where: { id: simulationId },
      include: {
        owner: {
          include: {
            backupTeam: true
          }
        }
      }
    });

    if (!simulation) {
      return createErrorResponse('Simulation not found', 'SIMULATION_NOT_FOUND', 404);
    }

    if (simulation.status !== 'active') {
      return createErrorResponse('Simulation is not active', 'SIMULATION_INACTIVE', 400);
    }

    // Get backup team members
    const backupTeam = await db.backupTeamMember.findMany({
      where: { ownerId: simulation.ownerId },
      orderBy: { escalationLevel: 'asc' }
    });

    if (backupTeam.length === 0) {
      return createErrorResponse('No backup team configured', 'NO_BACKUP_TEAM', 400);
    }

    const simulationRunId = uuidv4();
    const results: EscalationResult[] = [];
    const trackingDomain = process.env.APP_URL || 'https://app.ghostmode.com';

    // Generate mock requests
    const mockRequests = await generateMockRequests(
      simulationId,
      mockRequestCount,
      testScenario,
      urgencyDistribution
    );

    // Process each mock request
    for (const mockRequest of mockRequests) {
      // Select initial team member based on urgency and round-robin
      const initialTeamMember = backupTeam[0]; // Start with level 1
      
      const requestId = uuidv4();
      const sentAt = new Date();

      // Send notifications
      const { emailMessageId } = await sendEscalationNotification(
        mockRequest,
        initialTeamMember,
        simulationId,
        trackingDomain
      );

      // Create escalation event record
      await db.escalationEvent.create({
        data: {
          id: requestId,
          simulationId,
          requestType: mockRequest.requestType,
          sentAt,
          escalationPath: [initialTeamMember.userId],
          responseTimeSeconds: null,
          success: false,
          acknowledgedAt: null,
          resolvedAt: null
        }
      });

      // Setup reply monitoring
      await setupReplyMonitoring(simulationId, requestId, initialTeamMember.email);

      // Schedule cascade escalation check (30 minutes)
      await escalationQueue.add('cascade-escalation', {
        simulationId,
        requestId,
        currentLevel: initialTeamMember.escalationLevel,
        scenario: testScenario
      }, {
        delay: 30 * 60 * 1000, // 30 minutes
        jobId: `cascade-${simulationId}-${requestId}`
      });

      // Log audit event
      await db.auditLog.create({
        data: {
          id: uuidv4(),
          simulationId,
          eventType: 'ESCALATION_SENT',
          severity: mockRequest.urgency === 'critical' ? 'critical' : mockRequest.urgency === 'high' ? 'high' : 'medium',
          metadata: {
            requestId,
            teamMemberId: initialTeamMember.id,
            urgency: mockRequest.urgency,
            emailMessageId,
            scenario: testScenario
          },
          createdAt: new Date()
        }
      });

      results.push({
        requestId,
        escalationPath: [initialTeamMember.userId],
        sentAt: sentAt.toISOString(),
        acknowledgedAt: null,
        resolvedAt: null,
        responseTimeSeconds: null,
        escalationLevel: initialTeamMember.escalationLevel
      });
    }

    // Calculate initial metrics (will be updated as responses come in)
    const aggregateMetrics = calculateMetrics(results);

    return NextResponse.json({
      simulationRunId,
      results,
      aggregateMetrics
    }, { status: 200 });

  } catch (error) {
    console.error('Escalation simulation error:', error);
    return createErrorResponse(
      error instanceof Error ? error.message : 'Internal server error',
      'INTERNAL_ERROR',
      500
    );
  }
}

// Export queue processor for background jobs
export async function processEscalationJob(job: Job) {
  const { name, data } = job;
  
  if (name === 'cascade-escalation') {
    await processCascadeEscalation(data.simulationId, data.requestId, data.currentLevel);
  } else if (name === 'monitor-reply') {
    // Check for replies via IMAP
    const client = new ImapFlow({
      host: process.env.IMAP_HOST || 'imap.gmail.com',
      port: parseInt(process.env.IMAP_PORT || '993'),
      secure: true,
      auth: {
        user: process.env.IMAP_USER || '',
        pass: process.env.IMAP_PASS || ''
      }
    });

    try {
      await client.connect();
      const mailbox = await client.mailboxOpen('INBOX');
      
      // Search for replies to our simulation emails
      const since = new Date(data.startedAt);
      const searchQuery = ['SINCE', since.toISOString().split('T')[0], 'SUBJECT', '[SIMULATION]'];
      
      const messages = await client.fetch(searchQuery, { source: true });
      
      for await (const message of messages) {
        const parsed = await simpleParser(message.source);
        
        // Check if this is a reply to our request
        if (parsed.inReplyTo || parsed.references) {
          // Update the escalation event
          const receivedAt = parsed.date || new Date();
          const event = await db.escalationEvent.findFirst({
            where: { 
              simulationId: data.simulationId,
              id: data.requestId
            }
          });

          if (event && !event.acknowledgedAt) {
            const responseTimeSeconds = Math.floor(
              (receivedAt.getTime() - event.sentAt.getTime()) / 1000
            );

            await db.escalationEvent.update({
              where: { id: data.requestId },
              data: {
                acknowledgedAt: receivedAt,
                responseTimeSeconds,
                success: true
              }
            });

            // Remove cascade job since we got a response
            const cascadeJobId = `cascade-${data.simulationId}-${data.requestId}`;
            await escalationQueue.remove(cascadeJobId);
          }
        }
      }
      
      await client.logout();
    } catch (err) {
      console.error('IMAP monitoring error:', err);
      throw err;
    }
  }
}
```

Wait