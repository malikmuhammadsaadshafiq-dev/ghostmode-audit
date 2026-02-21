import React, { useState, useEffect } from 'react';
import { 
  Mail, 
  Network, 
  Activity, 
  Calendar, 
  Zap, 
  Users, 
  Shield, 
  FileText, 
  Menu, 
  X, 
  ChevronRight, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  RefreshCw,
  Download,
  Play,
  Settings,
  Search,
  Filter,
  MoreVertical,
  TrendingUp,
  AlertTriangle,
  Lock,
  Unlock,
  PauseCircle,
  PlayCircle
} from 'lucide-react';

// Types
interface EmailThread {
  id: string;
  subject: string;
  sender: string;
  hoursWaiting: number;
  status: 'critical' | 'warning' | 'resolved';
  lastMessage: string;
}

interface SystemDependency {
  id: string;
  name: string;
  type: 'auth-required' | 'automated' | 'hybrid';
  lastOwnerLogin: string;
  apiCallsPerDay: number;
  riskLevel: 'high' | 'medium' | 'low';
}

interface CriticalPath {
  id: string;
  processName: string;
  ownerDependency: number;
  automationLevel: number;
  status: 'blocked' | 'at-risk' | 'healthy';
  steps: number;
}

interface GhostModeSession {
  id: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'scheduled' | 'completed';
  interceptedNotifications: number;
  selfResolved: number;
  escalated: number;
}

interface AutomationGap {
  id: string;
  processName: string;
  manualHoursPerWeek: number;
  suggestedTool: string;
  roi: number;
  complexity: 'low' | 'medium' | 'high';
  status: 'pending' | 'in-review' | 'implemented';
}

interface EscalationTest {
  id: string;
  scenario: string;
  assignedTo: string;
  responseTime: number;
  status: 'pending' | 'responded' | 'failed';
  urgency: 'critical' | 'high' | 'medium';
}

interface ContinuityScore {
  overall: number;
  dependencyDensity: number;
  automationCoverage: number;
  sopCompletion: number;
  trend: 'up' | 'down' | 'stable';
  lastUpdated: string;
}

interface Report {
  id: string;
  generatedAt: string;
  type: 'full' | 'summary' | 'critical-only';
  status: 'generating' | 'ready' | 'downloaded';
  size: string;
}

type TabId = 'email' | 'dependencies' | 'critical-path' | 'scheduler' | 'automation' | 'escalation' | 'score' | 'reports';

const DashboardPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('score');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Data states
  const [emails, setEmails] = useState<EmailThread[]>([]);
  const [systems, setSystems] = useState<SystemDependency[]>([]);
  const [paths, setPaths] = useState<CriticalPath[]>([]);
  const [sessions, setSessions] = useState<GhostModeSession[]>([]);
  const [gaps, setGaps] = useState<AutomationGap[]>([]);
  const [escalations, setEscalations] = useState<EscalationTest[]>([]);
  const [score, setScore] = useState<ContinuityScore | null>(null);
  const [reports, setReports] = useState<Report[]>([]);

  // Fetch data on mount
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);
        
        // Simulate API calls
        const responses = await Promise.all([
          fetch('/api/email-silence'),
          fetch('/api/system-dependencies'),
          fetch('/api/critical-paths'),
          fetch('/api/ghost-sessions'),
          fetch('/api/automation-gaps'),
          fetch('/api/escalation-tests'),
          fetch('/api/continuity-score'),
          fetch('/api/reports')
        ]);

        const [
          emailData,
          systemData,
          pathData,
          sessionData,
          gapData,
          escalationData,
          scoreData,
          reportData
        ] = await Promise.all(responses.map(r => r.json()));

        setEmails(emailData);
        setSystems(systemData);
        setPaths(pathData);
        setSessions(sessionData);
        setGaps(gapData);
        setEscalations(escalationData);
        setScore(scoreData);
        setReports(reportData);
      } catch (err) {
        setError('Failed to load dashboard data. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const tabs = [
    { id: 'score' as TabId, label: 'Continuity Score', icon: Shield },
    { id: 'email' as TabId, label: 'Email Silence', icon: Mail },
    { id: 'dependencies' as TabId, label: 'System Dependencies', icon: Network },
    { id: 'critical-path' as TabId, label: 'Critical Path', icon: Activity },
    { id: 'scheduler' as TabId, label: 'Ghost Mode', icon: Calendar },
    { id: 'automation' as TabId, label: 'Automation Gaps', icon: Zap },
    { id: 'escalation' as TabId, label: 'Escalation Tests', icon: Users },
    { id: 'reports' as TabId, label: 'Reports', icon: FileText },
  ];

  const refreshData = async () => {
    setLoading(true);
    setTimeout(() => setLoading(false), 1000);
  };

  if (loading && !score) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <RefreshCw className="w-8 h-8 text-[#0F172A] animate-spin" />
          <p className="text-slate-600 font-medium">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (error && !score) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-lg p-8 max-w-md w-full text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-[#0F172A] mb-2">Error Loading Data</h2>
          <p className="text-slate-600 mb-6">{error}</p>
          <button 
            onClick={refreshData}
            className="bg-[#0F172A] text-white px-6 py-2 rounded-lg hover:bg-slate-800 transition-colors font-medium"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden bg-[#0F172A] text-white p-4 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-2">
          <Shield className="w-6 h-6" />
          <span className="font-bold text-lg">GhostMode</span>
        </div>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
        >
          {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Sidebar */}
      <aside className={`
        fixed lg:sticky top-0 left-0 h-screen w-64 bg-[#0F172A] text-white flex flex-col z-40 transform transition-transform duration-300 lg:transform-none
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        <div className="p-6 border-b border-slate-800 hidden lg:flex items-center gap-3">
          <Shield className="w-8 h-8 text-blue-400" />
          <div>
            <h1 className="font-bold text-xl leading-tight">GhostMode</h1>
            <p className="text-xs text-slate-400">Audit Dashboard</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsMobileMenuOpen(false);
                }}
                className={`
                  w-full flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all duration-200
                  ${isActive 
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }
                `}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span className="text-left flex-1">{tab.label}</span>
                {isActive && <ChevronRight className="w-4 h-4 opacity-50" />}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="bg-slate-800/50 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
              <span className="text-xs font-medium text-slate-300">System Active</span>
            </div>
            <p className="text-xs text-slate-500">Last sync: 2 mins ago</p>
          </div>
        </div>
      </aside>

      {/* Overlay for mobile */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-20 px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-[#0F172A]">
              {tabs.find(t => t.id === activeTab)?.label}
            </h2>
            <p className="text-slate-500 text-sm mt-1">
              {activeTab === 'score' && 'Business continuity resilience overview'}
              {activeTab === 'email' && 'Monitor response time violations'}
              {activeTab === 'dependencies' && 'System authentication requirements'}
              {activeTab === 'critical-path' && 'Process dependency heatmap'}
              {activeTab === 'scheduler' && 'Ghost mode session management'}
              {activeTab === 'automation' && 'Identify workflow automation opportunities'}
              {activeTab === 'escalation' && 'Test delegation effectiveness'}
              {activeTab === 'reports' && 'Generate continuity documentation'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={refreshData}
              className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              title="Refresh data"
            >
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button className="bg-[#0F172A] text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors flex items-center gap-2">
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </header>

        <div className="p-6 max-w-7xl mx-auto">
          {/* Continuity Score Section */}
          {activeTab === 'score' && score && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 md:col-span-1">
                  <div className="text-center">
                    <div className="inline-flex items-center justify-center w-32 h-32 rounded-full border-8 border-slate-100 mb-4 relative">
                      <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                        <circle 
                          cx="50" cy="50" r="45" 
                          fill="none" 
                          stroke="#e2e8f0" 
                          strokeWidth="8"
                        />
                        <circle 
                          cx="50" cy="50" r="45" 
                          fill="none" 
                          stroke={score.overall >= 80 ? '#22c55e' : score.overall >= 60 ? '#eab308' : '#ef4444'} 
                          strokeWidth="8"
                          strokeDasharray={`${score.overall * 2.83} 283`}
                          strokeLinecap="round"
                          className="transition-all duration-1000"
                        />
                      </svg>
                      <span className="absolute text-3xl font-bold text-[#0F172A]">{score.overall}</span>
                    </div>
                    <h3 className="font-semibold text-[#0F172A] mb-1">Continuity Score</h3>
                    <div className="flex items-center justify-center gap-1 text-sm">
                      {score.trend === 'up' && <TrendingUp className="w-4 h-4 text-green-500" />}
                      <span className={score.trend === 'up' ? 'text-green-600' : score.trend === 'down' ? 'text-red-600' : 'text-slate-500'}>
                        {score.trend === 'up' ? 'Improving' : score.trend === 'down' ? 'Declining' : 'Stable'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-medium text-slate-600">Dependency Density</h4>
                      <Network className="w-5 h-5 text-blue-500" />
                    </div>
                    <p className="text-3xl font-bold text-[#0F172A]">{score.dependencyDensity}%</p>
                    <p className="text-sm text-slate-500 mt-2">Owner-dependent processes</p>
                    <div className="mt-4 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-blue-500 rounded-full transition-all duration-500"
                        style={{ width: `${score.dependencyDensity}%` }}
                      />
                    </div>
                  </div>

                  <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-medium text-slate-600">Automation Coverage</h4>
                      <Zap className="w-5 h-5 text-amber-500" />
                    </div>
                    <p className="text-3xl font-bold text-[#0F172A]">{score.automationCoverage}%</p>
                    <p className="text-sm text-slate-500 mt-2">Workflows automated</p>
                    <div className="mt-4 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-amber-500 rounded-full transition-all duration-500"
                        style={{ width: `${score.automationCoverage}%` }}
                      />
                    </div>
                  </div>

                  <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-medium text-slate-600">SOP Completion</h4>
                      <FileText className="w-5 h-5 text-green-500" />
                    </div>
                    <p className="text-3xl font-bold text-[#0F172A]">{score.sopCompletion}%</p>
                    <p className="text-sm text-slate-500 mt-2">Documented processes</p>
                    <div className="mt-4 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-green-500 rounded-full transition-all duration-500"
                        style={{ width: `${score.sopCompletion}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h3 className="font-semibold text-[#0F172A] mb-4">Risk Assessment</h3>
                <div className="space-y-4">
                  {[
                    { label: 'Email Response SLA', status: 'at-risk', value: 3, total: 12 },
                    { label: 'System Auth Dependencies', status: 'critical', value: 8, total: 15 },
                    { label: 'Documented Escalation Paths', status: 'good', value: 9, total: 10 },
                    { label: 'Automation ROI Potential', status: 'good', value: 85, total: 100 },
                  ].map((item, idx) => (
                    <div key={idx} className="flex items-center gap-4">
                      <div className="w-48 text-sm font-medium text-slate-700">{item.label}</div>
                      <div className="flex-1 h-8 bg-slate-100 rounded-lg overflow-hidden relative">
                        <div 
                          className={`h-full flex items-center justify-end px-3 text-xs font-medium text-white transition-all duration-500 ${
                            item.status === 'critical' ? 'bg-red-500' : 
                            item.status === 'at-risk' ? 'bg-amber-500' : 'bg-green-500'
                          }`}
                          style={{ width: `${(item.value / item.total) * 100}%` }}
                        >
                          {item.value}/{item.total}
                        </div>
                      </div>
                      <div className="w-24 text-right">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          item.status === 'critical' ? 'bg-red-100 text-red-800' : 
                          item.status === 'at-risk' ? 'bg-amber-100 text-amber-800' : 
                          'bg-green-100 text-green-800'
                        }`}>
                          {item.status === 'critical' ? 'Critical' : item.status === 'at-risk' ? 'At Risk' : 'Good'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Email Silence Detector */}
          {activeTab === 'email' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center bg-white p-4 rounded-xl border border-slate-200">
                <div className="flex gap-2">
                  <button className="px-4 py-2 bg-[#0F172A] text-white rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors">
                    All Threads
                  </button>
                  <button className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors">
                    Critical (&gt;48h)
                  </button>
                  <button className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors">
                    Warning (24-48h)
                  </button>
                </div>
                <div className="flex gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Search threads..."
                      className="pl-10 pr-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-full sm:w-64"
                    />
                  </div>
                  <button className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-600">
                    <Filter className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                        <th className="text-left px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Subject</th>
                        <th className="text-left px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Sender</th>
                        <th className="text-left px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Waiting Time</th>
                        <th className="text-left px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Last Message</th>
                        <th className="px-6 py-4"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {emails.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                            <Mail className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                            <p>No email threads exceeding 24h threshold</p>
                          </td>
                        </tr>
                      ) : (
                        emails.map((email) => (
                          <tr key={email.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                                email.status === 'critical' ? 'bg-red-100 text-red-700' :
                                email.status === 'warning' ? 'bg-amber-100 text-amber-700' :
                                'bg-green-100 text-green-700'
                              }`}>
                                {email.status === 'critical' && <AlertCircle className="w-3 h-3" />}
                                {email.status === 'warning' && <Clock className="w-3 h-3" />}
                                {email.status === 'resolved' && <CheckCircle2 className="w-3 h-3" />}
                                {email.status.charAt(0).toUpperCase() + email.status.slice(1)}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm font-medium text-[#0F172A]">{email.subject}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-600">{email.sender}</p>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4 text-slate-400" />
                                <span className="text-sm font-medium text-[#0F172A]">{email.hoursWaiting}h</span>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <p className="text-sm text-slate-500 truncate max-w-xs">{email.lastMessage}</p>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <button className="text-slate-400 hover:text-[#0F172A] transition-colors">
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* System Dependencies */}
          {activeTab === 'dependencies' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                  <div className="flex items-center justify-between mb-6">
                    <h3 className="font-semibold text-[#0F172A]">System Authentication Map</h3>
                    <button className="text-sm text-blue-600 hover:text-blue-700 font-medium">Export CSV</button>
                  </div>
                  <div className="space-y-4">
                    {systems.length === 0 ? (
                      <div className="text-center py-12 text-slate-500">
                        <Network className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                        <p>No systems connected. Add integrations to analyze dependencies.</p>
                      </div>
                    ) : (
                      systems.map((system) => (
                        <div key={system.id} className="border border-slate-200 rounded-lg p-4 hover:border-blue-300 transition-colors">
                          <div className="flex items-start justify-between">
                            <div className="flex items-start gap-3">
                              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                                system.type === 'auth-required' ? 'bg-red-100 text-red-600' :
                                system.type === 'automated' ? 'bg-green-100 text-green-600' :
                                'bg-amber-100 text-amber-600'
                              }`}>
                                {system.type === 'auth-required' ? <Lock className="w-5 h-5" /> :
                                 system.type === 'automated' ? <CheckCircle2 className="w-5 h-5" /> :
                                 <Unlock className="w-5 h-5" />}
                              </div>
                              <div>
                                <h4 className="font-semibold text-[#0F172A]">{system.name}</h4>
                                <p className="text-sm text-slate-500 mt-1">
                                  Last owner login: {system.lastOwnerLogin} • {system.apiCallsPerDay} API calls/day
                                </p>
                              </div>
                            </div>
                            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                              system.riskLevel === 'high' ? 'bg-red-100 text-red-700' :
                              system.riskLevel === 'medium' ? 'bg-amber-100 text-amber-700' :
                              'bg-green-100 text-green-700'
                            }`}>
                              {system.riskLevel} risk
                            </span>
                          </div>
                          <div className="mt-4 flex items-center gap-4 text-sm">
                            <span className="text-slate-600">
                              Type: <span className="font-medium text-[#0F172A] capitalize">{system.type.replace('-', ' ')}</span>
                            </span>
                            <button className="text-blue-600 hover:text-blue-700 font-medium">View logs</button>
                            <button className="text-blue-600 hover:text-blue-700 font-medium">Configure</button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                  <h3 className="font-semibold text-[#0F172A] mb-4">Dependency Summary</h3>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 bg-red-50 rounded-lg border border-red-100">
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-red-600" />
                        <span className="text-sm font-medium text-red-900">Auth Required</span>
                      </div>
                      <span className="text-lg font-bold text-red-700">
                        {systems.filter(s => s.type === 'auth-required').length}
                      </span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-amber-50 rounded-lg border border-amber-100">
                      <div className="flex items-center gap-2">
                        <Unlock className="w-4 h-4 text-amber-600" />
                        <span className="text-sm font-medium text-amber-900">Hybrid</span>
                      </div>
                      <span className="text-lg font-bold text-amber-700">
                        {systems.filter(s => s.type === 'hybrid').length}
                      </span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-green-50 rounded-lg border border-green-100">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-green-600" />
                        <span className="text-sm font-medium text-green-900">Automated</span>
                      </div>
                      <span className="text-lg font-bold text-green-700">
                        {systems.filter(s => s.type === 'automated').length}
                      </span>
                    </div>
                  </div>
                  
                  <div className="mt-6 pt-6 border-t border-slate-200">
                    <h4 className="text-sm font-semibold text-[#0F172A] mb-3">Recommendations</h4>
                    <ul className="space-y-2 text-sm text-slate-600">
                      <li className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 flex-shrink-0" />
                        <span>Move 3 high-risk systems to service accounts</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Zap className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                        <span>Enable API keys for Stripe and QuickBooks</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Critical Path Analyzer */}
          {activeTab === 'critical-path' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="font-semibold text-[#0F172A]">Process Dependency Heatmap</h3>
                    <p className="text-sm text-slate-500 mt-1">Visualizing workflow stoppage points during owner absence</p>
                  </div>
                  <div className="flex gap-2">
                    <button className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-600">Filter by Dept</button>
                    <button className="px-3 py-1.5 text-sm bg-[#0F172A] text-white rounded-lg hover:bg-slate-800">Generate Report</button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {paths.length === 0 ? (
                    <div className="col-span-full text-center py-12 text-slate-500">
                      <Activity className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                      <p>No critical paths analyzed yet. Run a simulation to generate data.</p>
                    </div>
                  ) : (
                    paths.map((path) => (
                      <div 
                        key