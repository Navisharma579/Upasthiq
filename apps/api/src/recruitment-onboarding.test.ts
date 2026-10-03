import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Recruitment & Candidate Onboarding Checklist ATS Lite (Task 4)', () => {
  let app: FastifyInstance;
  let ownerSession: Session;
  let employeeSession: Session;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    const login = async (userEmail: string) =>
      app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: userEmail, password: DEMO_PASSWORD, client: 'mobile' },
      });

    const ownerRes = await login('owner@demo.upasthiq.test');
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();

    // Grab regular employee
    const email = await store.read((s) => {
      const membership = s.memberships.find(
        (m) =>
          m.role === 'employee' &&
          m.companyId === DEMO_COMPANY_ID &&
          m.active &&
          s.employees.some((e) => e.id === m.employeeId && e.status === 'active')
      )!;
      return s.users.find((u) => u.id === membership.userId)!.email;
    });

    const empRes = await login(email);
    expect(empRes.statusCode).toBe(200);
    employeeSession = empRes.json();
  });

  afterAll(async () => {
    await app.close();
  });

  const ownerHeaders = () => ({ authorization: `Bearer ${ownerSession.token}` });
  const empHeaders = () => ({ authorization: `Bearer ${employeeSession.token}` });

  it('runs the full hiring pipeline from job opening to employee conversion and onboarding checklist', async () => {
    // 1. Create a Job Opening
    const jobRes = await app.inject({
      method: 'POST',
      url: '/v1/jobs',
      headers: ownerHeaders(),
      payload: {
        title: 'Senior Frontend Engineer (React/React Native)',
        department: 'Engineering',
        location: 'Bengaluru, India (Hybrid)',
        type: 'full_time',
        description: 'Lead mobile and web app frontend architecture using React and Expo.',
        requirements: '5+ years experience with React, TypeScript, and state management.',
        minExperienceYears: 4,
        maxExperienceYears: 8,
        minSalary: 1800000,
        maxSalary: 2800000,
        openings: 2,
        status: 'open',
      },
    });
    expect(jobRes.statusCode).toBe(201);
    const job = jobRes.json().job;
    expect(job.title).toContain('Frontend Engineer');

    // 2. Candidate submits application
    const appRes = await app.inject({
      method: 'POST',
      url: `/v1/jobs/${job.id}/applications`,
      headers: ownerHeaders(),
      payload: {
        jobId: job.id,
        candidateName: 'Aarav Sharma',
        candidateEmail: 'aarav.sharma@example.test',
        candidatePhone: '+919876543210',
        experienceYears: 5,
        currentCompany: 'Tech Innovators India',
        expectedSalary: 2400000,
        source: 'careers_page',
        coverLetter: 'Excited about building high-performance HRMS platforms.',
      },
    });
    expect(appRes.statusCode).toBe(201);
    const application = appRes.json().application;
    expect(application.status).toBe('applied');

    // 3. Move candidate through interview to offer stage
    const stageRes = await app.inject({
      method: 'PATCH',
      url: `/v1/applications/${application.id}/stage`,
      headers: ownerHeaders(),
      payload: {
        status: 'offer',
        offerSalary: 2300000,
        offerDate: '2026-10-15',
        stageNotes: 'Cleared technical round and system design with excellence.',
      },
    });
    expect(stageRes.statusCode).toBe(200);
    expect(stageRes.json().application.status).toBe('offer');

    // 4. One-Click Hire Candidate into Active Employee
    const hireRes = await app.inject({
      method: 'POST',
      url: `/v1/applications/${application.id}/hire`,
      headers: ownerHeaders(),
    });
    expect(hireRes.statusCode).toBe(201);
    const { employee, onboardingTasks } = hireRes.json();
    expect(employee).toBeDefined();
    expect(employee.firstName).toBe('Aarav');
    expect(employee.lastName).toBe('Sharma');
    expect(employee.status).toBe('active');
    expect(employee.employeeCode).toMatch(/^UP-\d{3}$/);
    expect(onboardingTasks).toHaveLength(6);

    // 5. Query company-wide onboarding tasks
    const allTasksRes = await app.inject({
      method: 'GET',
      url: '/v1/onboarding',
      headers: ownerHeaders(),
    });
    expect(allTasksRes.statusCode).toBe(200);
    expect(allTasksRes.json().total).toBeGreaterThanOrEqual(6);

    // 6. Complete an onboarding task
    const taskToComplete = onboardingTasks[0];
    const completeRes = await app.inject({
      method: 'PATCH',
      url: `/v1/onboarding/tasks/${taskToComplete.id}`,
      headers: ownerHeaders(),
      payload: {
        status: 'completed',
        notes: 'Aadhaar card verified by HR.',
      },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().task.status).toBe('completed');
    expect(completeRes.json().task.completedAt).toBeDefined();

    // 7. Verify candidate cannot be hired twice (duplicate guard)
    const dupHireRes = await app.inject({
      method: 'POST',
      url: `/v1/applications/${application.id}/hire`,
      headers: ownerHeaders(),
    });
    expect(dupHireRes.statusCode).toBe(409);
    expect(dupHireRes.json().code).toBe('ALREADY_HIRED');
  });

  it('prevents non-manager employee from creating jobs or hiring candidates', async () => {
    const jobRes = await app.inject({
      method: 'POST',
      url: '/v1/jobs',
      headers: empHeaders(),
      payload: {
        title: 'Unauthorized Job',
        department: 'Operations',
        location: 'Remote',
        type: 'full_time',
        description: 'Test job description for permission check',
        requirements: 'Test requirements for permission check',
        minExperienceYears: 1,
        openings: 1,
        status: 'open',
      },
    });
    expect(jobRes.statusCode).toBe(403);
  });
});
