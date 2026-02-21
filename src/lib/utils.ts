import { randomUUID } from 'crypto';

export interface ErrorResponse {
  error: string;
  code: string;
}

export function createErrorResponse(error: string, code: string): ErrorResponse {
  return { error, code };
}

export function validateEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export function formatDate(d: Date | string | number): string {
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) {
    throw new Error('Invalid date value provided');
  }
  return date.toISOString();
}

export function generateId(): string {
  return randomUUID();
}