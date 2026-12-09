import { NextResponse } from 'next/server';
import { readReleaseInfo } from '@/lib/release-info';

export function GET() {
  return NextResponse.json({
    status: 'ok',
    mockAgent: process.env.MOCK_AGENT === 'true',
    ...readReleaseInfo(process.env),
    timestamp: new Date().toISOString(),
  });
}
