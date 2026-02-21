import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sql } from '@vercel/postgres'; // or pg
import { Redis } from 'ioredis';
import { randomUUID } from 'crypto';

// Redis client
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

// Validation schema
const querySchema = z.object({
  simulationId: z.string().uuid(),
  recalculate: z.enum(['true', 'false']).transform((val) => val === 'true').default('false'),
});

export async function GET(request: NextRequest) {
  try {
    // Parse query params
    const { searchParams } = new URL(request.url);
    const validation = querySchema.safeParse({
      simulationId: searchParams.get('simulationId'),
      recalculate: searchParams.get('recalculate') || 'false',
    });

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid input parameters', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { simulationId, recalculate } = validation.data;

    // Check cache
    const cacheKey = `continuity:score:${simulationId}`;
    if (!recalculate) {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return NextResponse.json(JSON.parse(cached));
      }
    }

    // Get simulation data
    const simResult = await sql`
      SELECT id, owner_id, status, start_time, end_time 
      FROM simulations 
      WHERE id = ${simulationId}
    `;
    
    if (simResult.rowCount === 0) {
      return NextResponse.json(
        { error: 'Simulation not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const simulation = simResult.rows[0];
    const ownerId = simulation.owner_id;

    // 1. Automation Coverage (0-30 points)
    const autoResult = await sql`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN automation_status = 'automated' THEN 1 END) as automated,
        COUNT(CASE WHEN automation_status = 'partially_automated' THEN 1 END) as partial
      FROM business_processes 
      WHERE owner_id = ${ownerId}
    `;
    
    const autoData = autoResult.rows[0];
    const totalProcesses = parseInt(autoData.total) || 0;
    const automatedCount = parseInt(autoData.automated) || 0;
    const partialCount = parseInt(autoData.partial) || 0;
    
    let automationScore = 0;
    if (totalProcesses > 0) {
      // Full automation = 1.0, partial = 0.5
      const coverage = (automatedCount + (partialCount * 0.5)) / totalProcesses;
      automationScore = Math.round(coverage * 30);
    }

    // 2. Documentation Completeness (0-25 points) - focus on critical processes
    const docResult = await sql`
      SELECT 
        COUNT(*) as total_critical,
        COUNT(CASE WHEN sop_documented = true THEN 1 END) as documented
      FROM business_processes 
      WHERE owner_id = ${ownerId} AND criticality = 'critical'
    `;
    
    const docData = docResult.rows[0];
    const criticalTotal = parseInt(docData.total_critical) || 0;
    const documentedCount = parseInt(docData.documented) || 0;
    
    let documentationScore = 0;
    if (criticalTotal > 0) {
      documentationScore = Math.round((documentedCount / criticalTotal) * 25);
    } else if (totalProcesses > 0) {
      // If no critical processes defined, check all
      const allDocResult = await sql`
        SELECT 
          COUNT(*) as total,
          COUNT(CASE WHEN sop_documented = true THEN 1 END) as documented
        FROM business_processes 
        WHERE owner_id = ${ownerId}
      `;
      const allDoc = allDocResult.rows[0];
      documentationScore = Math.round((parseInt(allDoc.documented) / parseInt(allDoc.total)) * 25);
    }

    // 3. Delegation Readiness (0-25 points) - from escalation events
    const escResult = await sql`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN success = true THEN 1 END) as successful,
        AVG(response_time_seconds) as avg_response
      FROM escalation_events 
      WHERE simulation_id = ${simulationId}
    `;
    
    const escData = escResult.rows[0];
    const totalEscalations = parseInt(escData.total) || 0;
    const successfulEscalations = parseInt(escData.successful) || 0;
    const avgResponse = parseFloat(escData.avg_response) || 0;
    
    let delegationScore = 0;
    if (totalEscalations > 0) {
      const successRate = successfulEscalations / totalEscalations;
      // Response time factor: < 5 min = 1.0, > 30 min = 0.0
      let speedFactor = 0;
      if (avgResponse <= 300) speedFactor = 1.0;
      else if (avgResponse >= 1800) speedFactor = 0.0;
      else speedFactor = 1.0 - ((avgResponse - 300) / 1500);
      
      delegationScore = Math.round(((successRate * 0.7) + (speedFactor * 0.3)) * 25);
    }

    // 4. System Redundancy (0-20 points)
    const depResult = await sql`
      SELECT 
        COUNT(*) as total,
        COUNT(CASE WHEN is_single_point_of_failure = true THEN 1 END) as spof,
        COUNT(CASE WHEN credentials_shared = true THEN 1 END) as shared_creds
      FROM system_dependencies 
      WHERE simulation_id = ${simulationId}
    `;
    
    const depData = depResult.rows[0];
    const totalDeps = parseInt(depData.total) || 0;
    const spofCount = parseInt(depData.spof) || 0;
    const sharedCount = parseInt(depData.shared_creds) || 0;
    
    let redundancyScore = 20;
    if (totalDeps > 0) {
      // Deduct for SPOFs
      const spofPenalty = (spofCount / totalDeps) * 20;
      // Bonus for shared credentials (redundancy in access)
      const sharedBonus = (sharedCount / totalDeps) * 5; // max 5 bonus points
      
      redundancyScore = Math.round(20 - spofPenalty + sharedBonus);
      redundancyScore = Math.max(0, Math.min(20, redundancyScore)); // Clamp 0-20
    }

    // Calculate total score
    const totalScore = automationScore + documentationScore + delegationScore + redundancyScore;
    
    // Apply penalty for critical SPOFs (additional penalty beyond component score)
    let finalScore = totalScore;
    if (spofCount > 0) {
      // Deduct 5 points per critical SPOF, max 15
      const additionalPenalty = Math.min(spofCount * 5, 15);
      finalScore = Math.max(0, finalScore - additionalPenalty);
    }

    // Calculate percentile vs industry benchmark
    // Assuming a table `continuity_score_benchmarks` with scores from other customers
    const benchResult = await sql`
      SELECT 
        COUNT(*) as total_benchmarks,
        COUNT(CASE BY score <= ${finalScore} THEN 1 END) as rank
      FROM continuity_score_benchmarks
    `;
    
    let percentile = 50;
    if (benchResult.rowCount > 0 && parseInt(benchResult.rows[0].total_benchmarks) > 0) {
      const totalBench = parseInt(benchResult.rows[0].total_benchmarks);
      const rank = parseInt(benchResult.rows[0].rank);
      percentile = Math.round((rank / totalBench) * 100);
    }

    // Determine trend
    const prevResult = await sql`
      SELECT score 
      FROM continuity_scores 
      WHERE owner_id = ${ownerId} 
      AND simulation_id != ${simulationId}
      AND created_at < NOW()
      ORDER BY created_at DESC 
      LIMIT 1
    `;
    
    let trend: 'improving' | 'stable' | 'declining' = 'stable';
    if (prevResult.rowCount > 0) {
      const prevScore = parseInt(prevResult.rows[0].score);
      const diff = finalScore - prevScore;
      if (diff > 5) trend = 'improving';
      else if (diff < -5) trend = 'declining';
    }

    // Generate recommendations
    const recommendations: string[] = [];
    if (automationScore < 15) {
      recommendations.push(`Increase automation coverage (currently ${Math.round((automatedCount/totalProcesses)*100)}%). Focus on high-volume manual processes identified in the automation gap analysis.`);
    }
    if (documentationScore < 12) {
      recommendations.push(`Document critical SOPs (only ${Math.round((documentedCount/criticalTotal)*100)}% of critical processes documented). Prioritize single points of failure.`);
    }
    if (delegationScore < 12) {
      recommendations.push(`Improve delegation readiness (escalation success rate: ${Math.round((successfulEscalations/totalEscalations)*100)}%). Test escalation paths with backup team members.`);
    }
    if (redundancyScore < 10) {
      recommendations.push(`Eliminate single points of failure (${spofCount} identified). Implement shared credentials and backup access for critical systems.`);
    }
    if (finalScore < 50) {
      recommendations.push(`Critical: Overall resilience score is low (${finalScore}/100). Immediate action required to establish business continuity protocols.`);
    }

    // Construct response
    const response = {
      score: finalScore,
      breakdown: {
        automationCoverage: automationScore,
        documentationCompleteness: documentationScore,
        delegationReadiness: delegationScore,
        systemRedundancy: redundancyScore,
      },
      percentile,
      trend,
      recommendations,
    };

    // Cache result
    await redis.setex(cacheKey, 3600, JSON.stringify(response));
    
    // Store score for trend analysis and benchmarks
    await sql`
      INSERT INTO continuity_scores (id, simulation_id, owner_id, score, breakdown, created_at)
      VALUES (${randomUUID()}, ${simulationId}, ${ownerId}, ${finalScore}, ${JSON.stringify(response.breakdown)}, NOW())
    `;

    return NextResponse.json(response);

  } catch (error) {
    console.error('Continuity score calculation error:', error);
    return NextResponse.json(
      { error: 'Internal server error', code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
