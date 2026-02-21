import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { google } from 'googleapis';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { JWT } from 'google-auth-library';

const prisma = new PrismaClient();
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

const pubsubWebhookSchema = z.object({
  message: z.object({
    data: z.string(),
    messageId: z.string(),
    publishTime: z.string().datetime()
  }),
  subscription: z.string()
});

const gmailNotificationSchema = z.object({
  emailAddress: z.string().email(),
  historyId: z.string()
});

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

interface CriticalAlert {
  threadId: string;
  externalThreadId: string;
  subject: string;
  hoursSilent: number;
  simulationId: string;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validation = pubsubWebhookSchema.safeParse(body);
    
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid Pub/Sub message format', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { message } = validation.data;
    
    let payload: unknown;
    try {
      const decoded = Buffer.from(message.data, 'base64').toString('utf-8');
      payload = JSON.parse(decoded);
    } catch {
      return NextResponse.json(
        { error: 'Failed to decode base64 payload', code: 'DECODE_ERROR' },
        { status: 400 }
      );
    }

    const gmailValidation = gmailNotificationSchema.safeParse(payload);
    if (!gmailValidation.success) {
      return NextResponse.json(
        { error: 'Invalid Gmail notification payload', code: 'PAYLOAD_ERROR' },
        { status: 400 }
      );
    }

    const { emailAddress, historyId: currentHistoryId } = gmailValidation.data;

    const user = await prisma.user.findUnique({
      where: { email: emailAddress },
      include: {
        simulations: {
          where: { status: 'active' },
          orderBy: { createdAt: 'desc' },
          take: 1
        },
        gmailIntegration: true
      }
    });

    if (!user || user.simulations.length === 0) {
      return NextResponse.json(
        { error: 'No active simulation found for email', code: 'SIMULATION_NOT_FOUND' },
        { status: 404 }
      );
    }

    const simulation = user.simulations[0];
    const integration = user.gmailIntegration;

    if (!integration || !integration.accessToken) {
      return NextResponse.json(
        { error: 'Gmail integration not configured', code: 'INTEGRATION_MISSING' },
        { status: 404 }
      );
    }

    const oauth2Client = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET
    );

    oauth2Client.setCredentials({
      access_token: integration.accessToken,
      refresh_token: integration.refreshToken,
      expiry_date: integration.expiresAt ? integration.expiresAt.getTime() : undefined
    });

    if (integration.expiresAt && integration.expiresAt < new Date()) {
      try {
        const { credentials } = await oauth2Client.refreshAccessToken();
        oauth2Client.setCredentials(credentials);
        
        await prisma.gmailIntegration.update({
          where: { userId: user.id },
          data: {
            accessToken: credentials.access_token,
            expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : undefined
          }
        });
      } catch (refreshError) {
        return NextResponse.json(
          { error: 'Failed to refresh Gmail access token', code: 'TOKEN_REFRESH