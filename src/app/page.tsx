"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { Menu, X, Mail, GitBranch, Zap, Shield, Clock, Users, ArrowRight, Check, AlertCircle, Loader2, FileText, Activity, Lock } from "lucide-react"

interface Simulation {
  simulationId: string
  status: string
  activationUrl: string
  estimatedCompletion: string
  preFlightChecks: {
    oauthStatus: string
    webhookReachability: object
    backupUserConfirmation: string
  }
}

interface SilenceDetections {
  detections: Array<{
    threadId: string
    platform: string
    lastOwnerResponse: string
    hoursSilent: number
    urgencyScore: number
    participantCount: number
    subject: string
    snippet: string
    suggestedEscalation: string | null
  }>
  metrics: {
    totalSilent: number
    criticalCount: number
    avgResponseTime: number
  }
}

interface ContinuityScore {
  score: number
  breakdown: {
    automationCoverage: number
    documentationCompleteness: number
    delegationReadiness: number
    systemRedundancy: number
  }
  percentile: number
  trend: string
  recommendations: string[]
}

interface Dependencies {
  scanId: string
  dependencies: Array<{
    systemId: string
    name: string
    category: string
    authType: string
    lastOwnerAccess: string
    automationStatus: string
    failureImpact: string
    alternativeOwners: string[]
  }>
  graphData: {
    nodes: any[]
    edges: any[]
  }
}

interface EscalationSimulation {
  simulationRunId: string
  results: Array<{
    requestId: string
    escalationPath: string[]
    sentAt: string
    acknowledgedAt: string | null
    resolvedAt: string | null
    responseTimeSeconds: number | null
    escalationLevel: number
  }>
  aggregateMetrics: {
    avgResponseTime: number
    escalationSuccessRate: number
    bottleneckUsers: string[]
  }
}

interface Report {
  reportId: string
  status: string
  downloadUrl: string
  expiresAt: string
  pageCount: number
}

export default function Home() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  
  // Simulation state
  const [simulation, setSimulation] = useState<Simulation | null>(null)
  const [creatingSimulation, setCreatingSimulation] = useState(false)
  const [simulationError, setSimulationError] = useState<string | null>(null)
  
  // Feature data states
  const [silenceData, setSilenceData] = useState<SilenceDetections | null>(null)
  const [loadingSilence, setLoadingSilence] = useState(false)
  const [silenceError, setSilenceError] = useState<string | null>(null)
  
  const [continuityData, setContinuityData] = useState<ContinuityScore | null>(null)
  const [loadingContinuity, setLoadingContinuity] = useState(false)
  const [continuityError, setContinuityError] = useState<string | null>(null)
  
  const [dependenciesData, setDependenciesData] = useState<Dependencies | null>(null)
  const [loadingDependencies, setLoadingDependencies] = useState(false)
  const [dependenciesError, setDependenciesError] = useState<string | null>(null)
  
  const [escalationData, setEscalationData] = useState<EscalationSimulation | null>(null)
  const [loadingEscalation, setLoadingEscalation] = useState(false)
  const [escalationError, setEscalationError] = useState<string | null>(null)
  
  // Report generation states
  const [generatingReport, setGeneratingReport] = useState<string | null>(null)
  const [reportData, setReportData] = useState<Report | null>(null)
  const [reportError, setReportError] = useState<string | null>(null)
  
  // Activation state
  const [activating, setActivating] = useState(false)
  const [activationData, setActivationData] = useState<any>(null)
  const [activationError, setActivationError] = useState<string | null>(null)

  const createSimulation = async () => {
    setCreatingSimulation(true)
    setSimulationError(null)
    
    try {
      const response = await fetch('/api/v1/simulations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId: "550e8400-e29b-41d4-a716-446655440000",
          durationDays: 5,
          startTime: new Date().toISOString(),
          escalationConfig: {
            backupUsers: [
              { userId: "550e8400-e29b-41d4-a716-446655440001", role: "backup_admin", maxEscalationsPerDay: 5 }
            ],
            urgencyKeywords: ["urgent", "critical", "asap", "emergency"],
            autoRespondersEnabled: true
          },
          interceptConfig: {
            pauseWebhooks: ["https://api.example.com/webhooks/*"],
            emailForwardingRules: [
              { fromPattern: "*@urgent.com", forwardTo: "backup@company.com" }
            ],
            silenceThresholdHours: 24
          }
        })
      })
      
      if (!response.ok) {
        throw new Error(`Failed to create simulation: ${response.statusText}`)
      }
      
      const data: Simulation = await response.json()
      setSimulation(data)
      
      // Fetch related data
      fetchSilenceDetections(data.simulationId)
      fetchContinuityScore(data.simulationId)
      scanDependencies(data.simulationId)
      simulateEscalations(data.simulationId)
      
    } catch (err) {
      setSimulationError(err instanceof Error ? err.message : 'Failed to create simulation')
    } finally {
      setCreatingSimulation(false)
    }
  }

  const fetchSilenceDetections = async (simulationId: string) => {
    setLoadingSilence(true)
    setSilenceError(null)
    
    try {
      const response = await fetch(`/api/v1/simulations/${simulationId}/silence-detections?thresholdHours=24&includeResolved=false&urgencyFilter=medium`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      })
      
      if (!response.ok) throw new Error('Failed to fetch silence detections')
      
      const data: SilenceDetections = await response.json()
      setSilenceData(data)
    } catch (err) {
      setSilenceError(err instanceof Error ? err.message : 'Failed to load silence data')
    } finally {
      setLoadingSilence(false)
    }
  }

  const fetchContinuityScore = async (simulationId: string) => {
    setLoadingContinuity(true)
    setContinuityError(null)
    
    try {
      const response = await fetch(`/api/v1/scores/continuity?simulationId=${simulationId}&recalculate=false`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      })
      
      if (!response.ok) throw new Error('Failed to fetch continuity score')
      
      const data: ContinuityScore = await response.json()
      setContinuityData(data)
    } catch (err) {
      setContinuityError(err instanceof Error ? err.message : 'Failed to load continuity score')
    } finally {
      setLoadingContinuity(false)
    }
  }

  const scanDependencies = async (simulationId: string) => {
    setLoadingDependencies(true)
    setDependenciesError(null)
    
    try {
      const response = await fetch('/api/v1/dependencies/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulationId,
          scanDepth: "deep",
          includeInactiveDays: 90
        })
      })
      
      if (!response.ok) throw new Error('Failed to scan dependencies')
      
      const data: Dependencies = await response.json()
      setDependenciesData(data)
    } catch (err) {
      setDependenciesError(err instanceof Error ? err.message : 'Failed to scan dependencies')
    } finally {
      setLoadingDependencies(false)
    }
  }

  const simulateEscalations = async (simulationId: string) => {
    setLoadingEscalation(true)
    setEscalationError(null)
    
    try {
      const response = await fetch('/api/v1/escalations/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulationId,
          testScenario: "standard",
          mockRequestCount: 5,
          urgencyDistribution: {
            critical: 20,
            high: 30,
            medium: 50
          }
        })
      })
      
      if (!response.ok) throw new Error('Failed to simulate escalations')
      
      const data: EscalationSimulation = await response.json()
      setEscalationData(data)
    } catch (err) {
      setEscalationError(err instanceof Error ? err.message : 'Failed to simulate escalations')
    } finally {
      setLoadingEscalation(false)
    }
  }

  const activateSimulation = async () => {
    if (!simulation) return
    
    setActivating(true)
    setActivationError(null)
    
    try {
      const response = await fetch(`/api/v1/simulations/${simulation.simulationId}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmationCode: "123456",
          immediateStart: true
        })
      })
      
      if (!response.ok) throw new Error('Failed to activate simulation')
      
      const data = await response.json()
      setActivationData(data)
      
      // Refresh simulation status
      setSimulation(prev => prev ? { ...prev, status: 'active' } : null)
    } catch (err) {
      setActivationError(err instanceof Error ? err.message : 'Failed to activate')
    } finally {
      setActivating(false)
    }
  }

  const generateReport = async (reportType: string) => {
    if (!simulation) return
    
    setGeneratingReport(reportType)
    setReportError(null)
    
    try {
      const response = await fetch('/api/v1/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulationId: simulation.simulationId,
          reportType,
          includeSections: ["failure_analysis", "automation_roi", "sop_gaps", "escalation_metrics"],
          deliveryEmail: "user@example.com"
        })
      })
      
      if (!response.ok) throw new Error('Failed to generate report')
      
      const data: Report = await response.json()
      setReportData(data)
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Failed to generate report')
    } finally {
      setGeneratingReport(null)
    }
  }

  const getIcon = (iconName: string) => {
    const icons: Record<string, React.ReactNode> = {
      mail: <Mail className="w-6 h-6" />,
      gitBranch: <GitBranch className="w-6 h-6" />,
      zap: <Zap className="w-6 h-6" />,
      shield: <Shield className="w-6 h-6" />,
      clock: <Clock className="w-6 h-6" />,
      users: <Users className="w-6 h-6" />,
      alert: <AlertCircle className="w-6 h-6" />,
      activity: <Activity className="w-6 h-6" />,
      fileText: <FileText className="w-6 h-6" />,
      lock: <Lock className="w-6 h-6" />
    }
    return icons[iconName] || <Shield className="w-6 h-6" />
  }

  const features = [
    {
      id: 'silence',
      title: 'Email Silence Detection',
      description: silenceData 
        ? `${silenceData.metrics.totalSilent} silent threads detected (${silenceData.metrics.criticalCount} critical). Avg response time: ${Math.round(silenceData.metrics.avgResponseTime)}h`
        : 'Monitor email threads exceeding response thresholds with sentiment analysis',
      icon: 'mail',
      loading: loadingSilence,
      error: silenceError