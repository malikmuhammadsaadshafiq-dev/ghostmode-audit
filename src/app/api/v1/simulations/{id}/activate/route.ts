import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { google } from 'googleapis';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { verify } from 'jsonwebtoken';
import { createHmac, randomUUID } from 'crypto';
import { Server as SocketIOServer } from 'socket.io';
import { Pool } from 'pg';

const ActivateSchema = z.object({
  confirmationCode: z.string().length(6).regex(/^\d+$/),
  immediateStart: z.boolean()
});

const dbPool = new Pool({ 
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

const redisConnection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false
});

const emailPollerQueue = new Queue('ghostmode-email-poller', { 
  connection: redisConnection.duplicate() 
});

const gmailOAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

function generateTOTPCode(secret: string, timeStep: number): string {
  const timeBuffer = Buffer.alloc(8);
  timeBuffer.writeBigUInt64BE(BigInt(timeStep), 0);
  const hmac = createHmac('sha1', Buffer.from(secret, 'base64')).update(timeBuffer).digest();
  const offset = hmac[hmac.length - 1] &