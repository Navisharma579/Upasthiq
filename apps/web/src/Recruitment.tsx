import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Briefcase,
  UserCheck,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  Search,
  Filter,
  ArrowRight,
  ShieldCheck,
  FileText,
  UserPlus,
  Award,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import type {
  JobOpening,
  JobOpeningInput,
  Application,
  ApplicationInput,
  ApplicationStatus,
  OnboardingTask,
  Session,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Badge, Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatCurrency, formatDate } from './format';

interface RecruitmentProps {
  session: Session;
  canManage?: boolean;
}

const initialJobForm: JobOpeningInput = {
  title: '',
  department: 'Engineering',
  location: 'Bengaluru, India (Hybrid)',
  type: 'full_time',
  description: '',
  requirements: '',
  minExperienceYears: 2,
  maxExperienceYears: 6,
  minSalary: 800000,
  maxSalary: 1600000,
  openings: 1,
  status: 'open',
};

const initialCandidateForm: ApplicationInput = {
  jobId: '',
  candidateName: '',
  candidateEmail: '',
  candidatePhone: '',
  experienceYears: 3,
  currentCompany: '',
  expectedSalary: 1200000,
  source: 'careers_page',
  coverLetter: '',
};

export function Recruitment({ session, canManage = false }: RecruitmentProps) {
  const [subTab, setSubTab] = useState<'jobs' | 'candidates' | 'onboarding'>('jobs');
  const [jobs, setJobs] = useState<JobOpening[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [onboardingTasks, setOnboardingTasks] = useState<OnboardingTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modals / Drawers
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [jobForm, setJobForm] = useState<JobOpeningInput>(initialJobForm);
  const [candidateModalOpen, setCandidateModalOpen] = useState(false);
  const [candidateForm, setCandidateForm] = useState<ApplicationInput>(initialCandidateForm);
  const [selectedJobFilter, setSelectedJobFilter] = useState<string>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadAllData = async () => {
    setLoading(true);
    setError('');
    try {
      const [jobsRes, tasksRes] = await Promise.all([
        api<{ items: JobOpening[] }>('/jobs'),
        api<{ tasks: OnboardingTask[] }>('/onboarding').catch(() => ({ tasks: [] })),
      ]);
      setJobs(jobsRes.items || []);
      setOnboardingTasks(tasksRes.tasks || []);

      // Load applications for all jobs
      const allApps: Application[] = [];
      for (const j of jobsRes.items || []) {
        try {
          const appsRes = await api<{ items: Application[] }>(`/jobs/${j.id}/applications`);
          allApps.push(...(appsRes.items || []).map((a) => ({ ...a, job: { title: j.title, department: j.department } })));
        } catch {
          // ignore individual job load failure
        }
      }
      setApplications(allApps);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAllData();
  }, []);

  const handleCreateJob = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('create-job');
    setError('');
    try {
      const res = await api<{ job: JobOpening }>('/jobs', {
        method: 'POST',
        body: jobForm,
      });
      setJobs((prev) => [res.job, ...prev]);
      setJobModalOpen(false);
      setJobForm(initialJobForm);
      setSuccessMsg(`Job opening "${res.job.title}" created successfully!`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateCandidate = async (e: FormEvent) => {
    e.preventDefault();
    if (!candidateForm.jobId) {
      setError('Please select a job opening for this candidate.');
      return;
    }
    setBusyAction('create-candidate');
    setError('');
    try {
      const res = await api<{ application: Application }>(`/jobs/${candidateForm.jobId}/applications`, {
        method: 'POST',
        body: candidateForm,
      });
      const targetJob = jobs.find((j) => j.id === candidateForm.jobId);
      const enriched: Application = {
        ...res.application,
        job: targetJob ? { title: targetJob.title, department: targetJob.department } : undefined,
      };
      setApplications((prev) => [enriched, ...prev]);
      setCandidateModalOpen(false);
      setCandidateForm(initialCandidateForm);
      setSuccessMsg(`Candidate "${res.application.candidateName}" added to pipeline!`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateStage = async (appId: string, nextStatus: ApplicationStatus) => {
    setBusyAction(`stage-${appId}`);
    try {
      const res = await api<{ application: Application }>(`/applications/${appId}/stage`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status: res.application.status } : a))
      );
      setSuccessMsg(`Candidate moved to ${nextStatus.toUpperCase()} stage.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleHireCandidate = async (appId: string) => {
    if (!confirm('Are you sure you want to hire this candidate? This will automatically create an active employee record, allocate leave balance, and generate standard onboarding checklist tasks.')) {
      return;
    }
    setBusyAction(`hire-${appId}`);
    try {
      const res = await api<{ application: Application; employee: any; onboardingTasks: OnboardingTask[] }>(
        `/applications/${appId}/hire`,
        { method: 'POST' }
      );
      setApplications((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status: 'hired', convertedEmployeeId: res.employee.id } : a))
      );
      setOnboardingTasks((prev) => [...res.onboardingTasks, ...prev]);
      setSuccessMsg(`🎉 Successfully hired ${res.employee.firstName} ${res.employee.lastName} (${res.employee.employeeCode})! 6 Onboarding tasks generated.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleTask = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'completed' ? 'pending' : 'completed';
    setBusyAction(`task-${taskId}`);
    try {
      const res = await api<{ task: OnboardingTask }>(`/onboarding/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setOnboardingTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: res.task.status, completedAt: res.task.completedAt } : t))
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyAction(null);
    }
  };

  // Filtered lists
  const filteredCandidates = applications.filter((a) => {
    const matchesSearch =
      a.candidateName.toLowerCase().includes(search.toLowerCase()) ||
      a.candidateEmail.toLowerCase().includes(search.toLowerCase()) ||
      (a.job?.title || '').toLowerCase().includes(search.toLowerCase());
    const matchesJob = selectedJobFilter === 'all' || a.jobId === selectedJobFilter;
    const matchesStage = stageFilter === 'all' || a.status === stageFilter;
    return matchesSearch && matchesJob && matchesStage;
  });

  return (
    <div className="page-container" style={{ padding: '24px 32px' }}>
      {/* Header & KPI Summary */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#4F46E5' }}>
              <Briefcase size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: 'var(--text-main, #0f172a)' }}>
                Recruitment & Onboarding (ATS Lite)
              </h1>
              <p style={{ margin: '4px 0 0', color: 'var(--text-muted, #64748b)', fontSize: 14 }}>
                End-to-end applicant tracking, 1-click candidate hiring, and new joiner onboarding checklists.
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <button
            type="button"
            className="button secondary"
            onClick={() => void loadAllData()}
            disabled={loading}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          {canManage && (
            <>
              <button
                type="button"
                className="button secondary"
                onClick={() => setCandidateModalOpen(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <UserPlus size={16} />
                Add Candidate
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => setJobModalOpen(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Plus size={16} />
                Post Job Opening
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI metric cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Active Job Openings</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: '#4F46E5' }}>
            {jobs.filter((j) => j.status === 'open').length}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{jobs.length} total postings</div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Candidates in Pipeline</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: '#0284C7' }}>
            {applications.filter((a) => !['hired', 'rejected', 'withdrawn'].includes(a.status)).length}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{applications.length} applications logged</div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Hired Employees</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: '#16A34A' }}>
            {applications.filter((a) => a.status === 'hired').length}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Converted via 1-click onboarding</div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Pending Onboarding Tasks</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: '#D97706' }}>
            {onboardingTasks.filter((t) => t.status !== 'completed').length}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            {onboardingTasks.filter((t) => t.status === 'completed').length} completed
          </div>
        </div>
      </div>

      {/* Notifications */}
      {successMsg && (
        <div style={{ background: '#DCFCE7', border: '1px solid #86EFAC', borderRadius: 8, padding: '12px 16px', color: '#166534', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}>✕</button>
        </div>
      )}
      {error && <ErrorNotice message={error} />}

      {/* Tab Switcher */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border, #e2e8f0)', marginBottom: 20, gap: 24 }}>
        <button
          type="button"
          onClick={() => setSubTab('jobs')}
          style={{
            padding: '10px 4px',
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'jobs' ? '2px solid #4F46E5' : '2px solid transparent',
            color: subTab === 'jobs' ? '#4F46E5' : 'var(--text-muted)',
            fontWeight: subTab === 'jobs' ? 700 : 500,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Briefcase size={18} />
          Job Openings ({jobs.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('candidates')}
          style={{
            padding: '10px 4px',
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'candidates' ? '2px solid #4F46E5' : '2px solid transparent',
            color: subTab === 'candidates' ? '#4F46E5' : 'var(--text-muted)',
            fontWeight: subTab === 'candidates' ? 700 : 500,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <UserPlus size={18} />
          Candidate Pipeline ({applications.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('onboarding')}
          style={{
            padding: '10px 4px',
            background: 'none',
            border: 'none',
            borderBottom: subTab === 'onboarding' ? '2px solid #4F46E5' : '2px solid transparent',
            color: subTab === 'onboarding' ? '#4F46E5' : 'var(--text-muted)',
            fontWeight: subTab === 'onboarding' ? 700 : 500,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <CheckCircle2 size={18} />
          Onboarding Checklist ({onboardingTasks.length})
        </button>
      </div>

      {/* SUBTAB 1: JOB OPENINGS */}
      {subTab === 'jobs' && (
        <div>
          {loading ? (
            <Loading label="Loading job openings..." />
          ) : jobs.length === 0 ? (
            <Empty
              title="No job openings published yet"
              description="Create job vacancies to attract talent and kick off the hiring workflow."
              action={
                canManage ? (
                  <button type="button" className="button primary" onClick={() => setJobModalOpen(true)}>
                    Post First Job
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
              {jobs.map((job) => (
                <div key={job.id} className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#4F46E5', textTransform: 'uppercase' }}>
                        {job.department}
                      </span>
                      <Badge status={job.status} />
                    </div>

                    <h3 style={{ fontSize: 18, fontWeight: 700, margin: '8px 0 4px', color: 'var(--text-main)' }}>
                      {job.title}
                    </h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                      📍 {job.location} · {job.type.replace('_', ' ')}
                    </p>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                      <span style={{ fontSize: 12, background: 'var(--soft, #f1f5f9)', padding: '2px 8px', borderRadius: 4 }}>
                        Exp: {job.minExperienceYears}{job.maxExperienceYears ? `–${job.maxExperienceYears}` : '+'} yrs
                      </span>
                      {job.minSalary && (
                        <span style={{ fontSize: 12, background: 'var(--soft, #f1f5f9)', padding: '2px 8px', borderRadius: 4 }}>
                          ₹{Math.round(job.minSalary / 100000)}L – ₹{Math.round((job.maxSalary || job.minSalary) / 100000)}L
                        </span>
                      )}
                      <span style={{ fontSize: 12, background: 'var(--soft, #f1f5f9)', padding: '2px 8px', borderRadius: 4 }}>
                        {job.openings} opening{job.openings > 1 ? 's' : ''}
                      </span>
                    </div>

                    <p style={{ fontSize: 13, color: 'var(--text-main)', marginTop: 12, lineHeight: 1.5 }}>
                      {job.description.slice(0, 140)}...
                    </p>
                  </div>

                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      👥 <strong>{applications.filter((a) => a.jobId === job.id).length}</strong> applicants
                    </div>
                    <button
                      type="button"
                      className="button secondary"
                      style={{ fontSize: 12, padding: '4px 10px' }}
                      onClick={() => {
                        setSelectedJobFilter(job.id);
                        setSubTab('candidates');
                      }}
                    >
                      View Candidates →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: CANDIDATE PIPELINE (ATS) */}
      {subTab === 'candidates' && (
        <div>
          {/* Filters Bar */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 20 }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
              <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Search candidates by name, email, or role..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: '100%', paddingLeft: 36 }}
                className="input"
              />
            </div>

            <select
              value={selectedJobFilter}
              onChange={(e) => setSelectedJobFilter(e.target.value)}
              className="select"
              style={{ width: 200 }}
            >
              <option value="all">All Job Openings</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>

            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="select"
              style={{ width: 160 }}
            >
              <option value="all">All Stages</option>
              <option value="applied">Applied</option>
              <option value="shortlisted">Shortlisted</option>
              <option value="interview">Interview</option>
              <option value="offer">Offer</option>
              <option value="hired">Hired</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {loading ? (
            <Loading label="Loading candidate pipeline..." />
          ) : filteredCandidates.length === 0 ? (
            <Empty
              title="No candidates found"
              description="No candidates match the selected filters or search query."
              action={
                canManage ? (
                  <button type="button" className="button primary" onClick={() => setCandidateModalOpen(true)}>
                    Add Candidate
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {filteredCandidates.map((cand) => (
                <div
                  key={cand.id}
                  className="card"
                  style={{
                    padding: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 16,
                  }}
                >
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        background: '#EEF2FF',
                        color: '#4F46E5',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 16,
                      }}
                    >
                      {cand.candidateName.slice(0, 2).toUpperCase()}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>
                          {cand.candidateName}
                        </h4>
                        <Badge status={cand.status} />
                      </div>

                      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                        {cand.job?.title || 'Open Position'} · {cand.candidateEmail} {cand.candidatePhone ? `· ${cand.candidatePhone}` : ''}
                      </div>

                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                        Exp: {cand.experienceYears} yrs {cand.currentCompany ? `at ${cand.currentCompany}` : ''} · Expected: ₹{((cand.expectedSalary || 0) / 100000).toFixed(1)}L · Applied: {formatDate(cand.createdAt)}
                      </div>
                    </div>
                  </div>

                  {/* Actions & Stage Progression */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {canManage && cand.status !== 'hired' && (
                      <>
                        {cand.status === 'applied' && (
                          <button
                            type="button"
                            className="button secondary"
                            style={{ fontSize: 12, padding: '6px 10px' }}
                            disabled={busyAction === `stage-${cand.id}`}
                            onClick={() => void handleUpdateStage(cand.id, 'shortlisted')}
                          >
                            Shortlist
                          </button>
                        )}
                        {cand.status === 'shortlisted' && (
                          <button
                            type="button"
                            className="button secondary"
                            style={{ fontSize: 12, padding: '6px 10px' }}
                            disabled={busyAction === `stage-${cand.id}`}
                            onClick={() => void handleUpdateStage(cand.id, 'interview')}
                          >
                            Schedule Interview
                          </button>
                        )}
                        {cand.status === 'interview' && (
                          <button
                            type="button"
                            className="button secondary"
                            style={{ fontSize: 12, padding: '6px 10px' }}
                            disabled={busyAction === `stage-${cand.id}`}
                            onClick={() => void handleUpdateStage(cand.id, 'offer')}
                          >
                            Make Offer
                          </button>
                        )}
                        {['offer', 'interview', 'shortlisted'].includes(cand.status) && (
                          <button
                            type="button"
                            className="button primary"
                            style={{ fontSize: 12, padding: '6px 12px', background: '#16A34A', borderColor: '#16A34A' }}
                            disabled={busyAction === `hire-${cand.id}`}
                            onClick={() => void handleHireCandidate(cand.id)}
                          >
                            🎉 1-Click Hire & Onboard
                          </button>
                        )}
                        {cand.status !== 'rejected' && (
                          <button
                            type="button"
                            className="button secondary"
                            style={{ fontSize: 12, padding: '6px 10px', color: '#EF4444' }}
                            disabled={busyAction === `stage-${cand.id}`}
                            onClick={() => void handleUpdateStage(cand.id, 'rejected')}
                          >
                            Reject
                          </button>
                        )}
                      </>
                    )}

                    {cand.status === 'hired' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#16A34A', fontWeight: 600, fontSize: 13, background: '#DCFCE7', padding: '6px 12px', borderRadius: 8 }}>
                        <CheckCircle2 size={16} />
                        Hired (Onboarding Active)
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: ONBOARDING CHECKLIST */}
      {subTab === 'onboarding' && (
        <div>
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Company Onboarding Tasks</h3>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>
              Checklist automatically assigned to newly hired candidates covering documentation, hardware, compliance, and orientation.
            </p>
          </div>

          {loading ? (
            <Loading label="Loading onboarding tasks..." />
          ) : onboardingTasks.length === 0 ? (
            <Empty
              title="No onboarding tasks yet"
              description="Hire candidates from the Candidate Pipeline to automatically initialize their onboarding workflow."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {onboardingTasks.map((task) => (
                <div
                  key={task.id}
                  className="card"
                  style={{
                    padding: '14px 18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: task.status === 'completed' ? 'var(--soft, #f8fafc)' : 'var(--card-bg, #ffffff)',
                    opacity: task.status === 'completed' ? 0.85 : 1,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <input
                      type="checkbox"
                      checked={task.status === 'completed'}
                      onChange={() => void handleToggleTask(task.id, task.status)}
                      disabled={busyAction === `task-${task.id}`}
                      style={{ width: 18, height: 18, cursor: 'pointer' }}
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            textDecoration: task.status === 'completed' ? 'line-through' : 'none',
                            color: task.status === 'completed' ? 'var(--text-muted)' : 'var(--text-main)',
                          }}
                        >
                          {task.title}
                        </span>
                        <Badge status={task.status} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {task.description} · Category: <strong>{task.category.toUpperCase()}</strong> · Assigned to: <strong>{task.assignedTo.toUpperCase()}</strong>
                      </div>
                    </div>
                  </div>

                  <div>
                    {task.status === 'completed' ? (
                      <span style={{ fontSize: 12, color: '#16A34A', fontWeight: 600 }}>
                        Completed {task.completedAt ? formatDate(task.completedAt) : ''}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: '#D97706', fontWeight: 600 }}>
                        Pending Action
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: POST JOB OPENING */}
      {jobModalOpen && (
        <Drawer
          title="Post New Job Opening"
          subtitle="Create a vacancy and define compensation, experience, and department."
          close={() => setJobModalOpen(false)}
        >
          <form onSubmit={handleCreateJob} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Job Title">
              <input
                type="text"
                required
                className="input"
                placeholder="e.g. Senior Backend Engineer"
                value={jobForm.title}
                onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })}
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Department">
                <input
                  type="text"
                  required
                  className="input"
                  placeholder="e.g. Engineering, Sales, Operations"
                  value={jobForm.department}
                  onChange={(e) => setJobForm({ ...jobForm, department: e.target.value })}
                />
              </Field>

              <Field label="Employment Type">
                <select
                  className="select"
                  value={jobForm.type}
                  onChange={(e) => setJobForm({ ...jobForm, type: e.target.value as any })}
                >
                  <option value="full_time">Full-Time</option>
                  <option value="part_time">Part-Time</option>
                  <option value="contract">Contract</option>
                  <option value="intern">Intern</option>
                </select>
              </Field>
            </div>

            <Field label="Office Location">
              <input
                type="text"
                required
                className="input"
                placeholder="e.g. Bengaluru, India (Hybrid)"
                value={jobForm.location}
                onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })}
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Min Experience (Years)">
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={jobForm.minExperienceYears}
                  onChange={(e) => setJobForm({ ...jobForm, minExperienceYears: Number(e.target.value) })}
                />
              </Field>

              <Field label="Openings Count">
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={jobForm.openings}
                  onChange={(e) => setJobForm({ ...jobForm, openings: Number(e.target.value) })}
                />
              </Field>
            </div>

            <Field label="Job Description">
              <textarea
                required
                rows={3}
                className="input"
                placeholder="Key responsibilities and goals for this position..."
                value={jobForm.description}
                onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })}
              />
            </Field>

            <Field label="Job Requirements">
              <textarea
                required
                rows={3}
                className="input"
                placeholder="Qualifications, skills, and past background expected..."
                value={jobForm.requirements}
                onChange={(e) => setJobForm({ ...jobForm, requirements: e.target.value })}
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <button type="button" className="button secondary" onClick={() => setJobModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="button primary" disabled={busyAction === 'create-job'}>
                {busyAction === 'create-job' ? 'Publishing...' : 'Publish Job Opening'}
              </button>
            </div>
          </form>
        </Drawer>
      )}

      {/* MODAL: ADD CANDIDATE */}
      {candidateModalOpen && (
        <Drawer
          title="Add Candidate to Pipeline"
          subtitle="Record applicant profile and attach to an open vacancy."
          close={() => setCandidateModalOpen(false)}
        >
          <form onSubmit={handleCreateCandidate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Select Job Opening">
              <select
                className="select"
                required
                value={candidateForm.jobId}
                onChange={(e) => setCandidateForm({ ...candidateForm, jobId: e.target.value })}
              >
                <option value="">Select a vacancy...</option>
                {jobs.filter((j) => j.status === 'open').map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} ({j.department})
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Candidate Full Name">
              <input
                type="text"
                required
                className="input"
                placeholder="e.g. Priya Nair"
                value={candidateForm.candidateName}
                onChange={(e) => setCandidateForm({ ...candidateForm, candidateName: e.target.value })}
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Email Address">
                <input
                  type="email"
                  required
                  className="input"
                  placeholder="priya.nair@example.com"
                  value={candidateForm.candidateEmail}
                  onChange={(e) => setCandidateForm({ ...candidateForm, candidateEmail: e.target.value })}
                />
              </Field>

              <Field label="Phone Number">
                <input
                  type="tel"
                  className="input"
                  placeholder="+91 98765 43210"
                  value={candidateForm.candidatePhone}
                  onChange={(e) => setCandidateForm({ ...candidateForm, candidatePhone: e.target.value })}
                />
              </Field>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Experience (Years)">
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={candidateForm.experienceYears}
                  onChange={(e) => setCandidateForm({ ...candidateForm, experienceYears: Number(e.target.value) })}
                />
              </Field>

              <Field label="Current Company">
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Infotech Systems"
                  value={candidateForm.currentCompany}
                  onChange={(e) => setCandidateForm({ ...candidateForm, currentCompany: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Cover Note / Bio">
              <textarea
                rows={2}
                className="input"
                placeholder="Candidate background summary or referral notes..."
                value={candidateForm.coverLetter}
                onChange={(e) => setCandidateForm({ ...candidateForm, coverLetter: e.target.value })}
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <button type="button" className="button secondary" onClick={() => setCandidateModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="button primary" disabled={busyAction === 'create-candidate'}>
                {busyAction === 'create-candidate' ? 'Adding...' : 'Add Candidate'}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}
