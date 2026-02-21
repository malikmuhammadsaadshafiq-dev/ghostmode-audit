import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { Queue } from 'bullmq';
import { google } from 'googleapis';
import axios from 'axios';

const deactivateSchema = z.object({
  reason: z.enum(['completed', 'emergency', 'test_complete']),
  restoreSettings: z.boolean()
});

const paramsSchema = z.object({
  id: z.string().uuid()
});

const reportQueue = new Queue('report-generation', {
  connection: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD
  }
});

const ghostModeQueue = new Queue('ghost-mode-scheduler', {
  connection: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD
  }
});

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const paramValidation = paramsSchema.safeParse(params);
    if (!paramValidation.success) {
      return NextResponse.json(
        { error: 'Invalid simulation ID format', code: 'INVALID_PARAMS' },
        { status: 400 }
      );
    }

    const { id } = paramValidation.data;

    const body = await request.json();
    const bodyValidation = deactivateSchema.safeParse(body);
    
    if (!bodyValidation.success) {
      return NextResponse.json(
        { error: `Invalid request body: ${bodyValidation.error.message}`, code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { reason, restoreSettings } = bodyValidation.data;

    const simulation = await prisma.simulation.findUnique({
      where: { id },
      include: {
        emailThreads: true,
        systemDependencies: true,
        escalationEvents: true,
        auditLogs: true
      }
    });

    if (!simulation) {
      return NextResponse.json(
        { error: 'Simulation not found', code: 'NOT_FOUND