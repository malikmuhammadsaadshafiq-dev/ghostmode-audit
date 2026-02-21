import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import puppeteer from 'puppeteer';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';

const prisma = new PrismaClient();
const s3Client = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
const sesClient = new SESClient({ region: process.env.AWS_REGION || 'us-east-1' });

const BUCKET_NAME = process.env.REPORTS_BUCKET_NAME || 'ghostmode-reports';
const JWT_PUBLIC_KEY = process.env.JWT_PUBLIC_KEY || '';

const requestSchema = z.object({
  simulationId: z.string().uuid(),
  reportType: z.enum(['executive', 'technical', 'full']),
  includeSections: z.array(z.enum(['failure_analysis', 'automation_roi', 'sop_gaps', 'escalation_metrics'])),
  deliveryEmail: z.string().email()
});

const responseSchema = z.object({
  reportId: z.string().uuid(),
  status: z.enum(['generating', 'ready', 'failed']),
  downloadUrl: z.string(),
  expiresAt: z.string().datetime(),
  pageCount: z.number().int().min(0)
});

type ReportInput = z.infer<typeof requestSchema>;

function verifyAuth(req: NextRequest): { userId: string } {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('Missing or invalid authorization header');
  }
  const token = authHeader.substring(7);
  try {
    const decoded = jwt.verify(token, JWT_PUBLIC_KEY, { algorithms: ['RS256'] }) as { sub: string };
    return { userId: decoded.sub };
  } catch (error) {
    throw new Error('Invalid or expired token');
  }
}

function calculateNPV(monthlySavings: number, upfrontCost: number, months: number = 24, discountRate: number = 0.08): number {
  const monthlyRate = discountRate / 12;
  let npv = -upfrontCost;
  for (let i = 1; i <= months; i++) {
    npv += monthlySavings / Math.pow(1 + monthlyRate, i);
  }
  return Math.round(npv * 100) / 100;
}

function generateHTMLReport(data: