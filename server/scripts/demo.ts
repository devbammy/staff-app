// Demo API: in-memory MongoDB seeded with a realistic company, for building
// and reviewing the UI locally. Never touches .env or any real database.
//
//   npm run demo          → http://localhost:5001/api (client: VITE_BACKEND_URL)
//
// Sign in with any demo account below; password for all: Demo-pass1
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'development';
process.env.JWT_SECRET ??= 'demo-secret';
process.env.KEEP_ALIVE = 'false';
// Demo-only key so bank and statutory fields work in the demo
process.env.FIELD_ENCRYPTION_KEY ??= 'ZGVtby1vbmx5LWtleS1ub3QtZm9yLXJlYWwtZGF0YSE=';
// Photos kept in memory: no Cloudinary account needed [ID cards]
process.env.STORAGE_DRIVER = 'memory';

const PASSWORD = 'Demo-pass1';
// 5001 so it never collides with a real dev server on 5000
const PORT = Number(process.env.DEMO_PORT || 5001);

const people = [
  ['Ada Okafor', 'ada', 'super_admin', 'manager', 'Operations'],
  ['Tunde Bakare', 'tunde', 'hr_admin', 'manager', 'People'],
  ['Ngozi Eze', 'ngozi', 'finance', 'manager', 'Finance'],
  ['Emeka Nwosu', 'emeka', null, 'manager', 'Engineering'],
  ['Halima Bello', 'halima', null, 'manager', 'Design'],
  ['Chidi Obi', 'chidi', null, 'staff', 'Engineering'],
  ['Funke Adeyemi', 'funke', null, 'staff', 'Engineering'],
  ['Musa Ibrahim', 'musa', null, 'staff', 'Engineering'],
  ['Kemi Alabi', 'kemi', null, 'staff', 'Design'],
  ['Ifeanyi Okeke', 'ifeanyi', null, 'staff', 'Design'],
  ['Zainab Yusuf', 'zainab', null, 'staff', 'Operations'],
  ['Segun Ojo', 'segun', null, 'staff', 'Operations'],
  ['Amaka Chukwu', 'amaka', null, 'siwes', 'Engineering'],
  ['Bola Adebayo', 'bola', null, 'siwes', 'Design'],
  ['Yemi Lawal', 'yemi', null, 'staff', 'Finance'],
  ['Grace Etim', 'grace', null, 'staff', 'People'],
] as const;

const main = async () => {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  // For local tooling (query-plan checks): print the in-memory database URI
  if (process.env.DEMO_PRINT_URI) console.log(`DEMO_MONGO_URI=${replSet.getUri()}`);

  const [
    { default: app },
    { default: Staff },
    { default: Department },
    { default: Attendance },
  ] = await Promise.all([
    import('../app.js'),
    import('../models/Staff.js'),
    import('../models/Department.js'),
    import('../models/Attendance.js'),
  ]);
  const { default: Leave } = await import('../models/Leave.js');
  const { default: Task } = await import('../models/Task.js');
  const { default: Ticket } = await import('../models/Ticket.js');
  const { default: SalaryHistory } = await import('../models/SalaryHistory.js');
  const { ensureDefaultOrganization } = await import('../models/Organization.js');
  const payrollRuns = await import('../services/payrollRunService.js');
  const { default: PayrollConfig } = await import('../models/PayrollConfig.js');
  const { listConfigs } = await import('../services/payrollConfigService.js');
  const time = await import('../lib/time.js');

  await ensureDefaultOrganization();

  // People
  const staff = new Map<string, InstanceType<typeof Staff>>();
  for (const [name, handle, adminRole, role] of people) {
    staff.set(
      handle,
      await Staff.create({
        name,
        email: `${handle}@startech.demo`,
        password: PASSWORD,
        role,
        adminRole,
        salary:
          role === 'siwes'
            ? 60_000
            : role === 'manager'
              ? 450_000
              : 250_000 + Math.round(Math.random() * 12) * 10_000,
        gender: [
          'ada',
          'ngozi',
          'halima',
          'funke',
          'kemi',
          'zainab',
          'amaka',
          'bola',
          'grace',
        ].includes(handle)
          ? 'female'
          : 'male',
        phone: `080${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        createdAt: new Date('2025-01-06T08:00:00Z'),
      }),
    );
  }

  // Departments: each has one manager as team lead
  const deptNames = [...new Set(people.map((p) => p[4]))];
  for (const deptName of deptNames) {
    const members = people.filter((p) => p[4] === deptName).map((p) => staff.get(p[1])!);
    const lead = members.find((m) => m.role === 'manager');
    if (!lead) continue;
    const dept = await Department.create({
      name: deptName,
      teamLead: lead._id,
      members: members.map((m) => m._id),
    });
    await Staff.updateMany(
      { _id: { $in: members.map((m) => m._id) } },
      { department: dept._id },
    );
  }

  // Core HR [3.1]: job titles, start dates, probation, a reporting line,
  // one filled-in profile and one change request waiting for HR
  const { default: EmploymentEvent } = await import('../models/EmploymentEvent.js');
  const { default: EmployeeProfile } = await import('../models/EmployeeProfile.js');
  const { default: ProfileChangeRequest } =
    await import('../models/ProfileChangeRequest.js');
  const { encryptInput } = await import('../services/profileService.js');
  const titles: Record<string, [string, string]> = {
    ada: ['Head of operations', 'L5'],
    tunde: ['People partner', 'L4'],
    ngozi: ['Finance lead', 'L4'],
    emeka: ['Engineering lead', 'L5'],
    halima: ['Design lead', 'L4'],
    chidi: ['Backend developer', 'L2'],
    funke: ['Frontend developer', 'L3'],
    musa: ['QA engineer', 'L2'],
    kemi: ['Product designer', 'L3'],
    ifeanyi: ['Brand designer', 'L2'],
    zainab: ['Office manager', 'L3'],
    segun: ['Facilities officer', 'L1'],
    amaka: ['Engineering intern', 'Intern'],
    bola: ['Design intern', 'Intern'],
    yemi: ['Accountant', 'L2'],
    grace: ['HR officer', 'L2'],
  };
  const startOf = (handle: string, i: number) =>
    ['amaka', 'bola'].includes(handle)
      ? time.addDays(time.workDateOf(new Date()), -45)
      : new Date(Date.UTC(2021 + (i % 4), (i * 3) % 12, 6));
  let i = 0;
  for (const [handle, person] of staff) {
    const [jobTitle, grade] = titles[handle];
    const intern = ['amaka', 'bola'].includes(handle);
    const startDate = startOf(handle, i++);
    person.set({
      jobTitle,
      grade,
      startDate,
      employmentType: intern ? 'intern' : handle === 'segun' ? 'contract' : 'full_time',
      employmentStage: intern ? 'probation' : 'confirmed',
      probationEndDate: intern ? time.addDays(startDate, 60) : undefined,
      workLocation: 'Lokoja office',
    });
    await person.save();
    await EmploymentEvent.create({
      staff: person._id,
      type: 'hired',
      effectiveDate: startDate,
      changes: [
        { field: 'jobTitle', from: null, to: jobTitle },
        { field: 'salary', from: null, to: person.salary },
      ],
      recordedBy: { name: 'Demo seed' },
    });
  }
  // Ada reports to nobody; the team leads report to her
  for (const lead of ['tunde', 'ngozi', 'emeka', 'halima']) {
    await Staff.updateOne(
      { _id: staff.get(lead)!._id },
      { manager: staff.get('ada')!._id },
    );
  }
  await EmploymentEvent.create({
    staff: staff.get('funke')!._id,
    type: 'promoted',
    effectiveDate: new Date(Date.UTC(2025, 3, 1)),
    changes: [{ field: 'jobTitle', from: 'Junior developer', to: 'Frontend developer' }],
    note: 'Led the dashboard rebuild',
    recordedBy: { name: 'Tunde Bakare' },
  });
  await EmployeeProfile.create({
    staff: staff.get('chidi')!._id,
    ...encryptInput({
      dateOfBirth: new Date('1996-05-14'),
      maritalStatus: 'single',
      nationality: 'Nigerian',
      stateOfOrigin: 'Anambra',
      address: { line: '14 Aminu Kano Crescent', city: 'Abuja', state: 'FCT' },
      emergencyContacts: [
        { name: 'Ngozi Obi', relationship: 'Mother', phone: '08031112222' },
      ],
      bank: { bankName: 'GTBank', accountName: 'Chidi Obi', accountNumber: '0123456789' },
      pension: { pfa: 'Stanbic IBTC Pension', rsaPin: 'PEN100200300400' },
      taxId: '23456789-0001',
    }),
  });
  await ProfileChangeRequest.create({
    staff: staff.get('funke')!._id,
    changes: encryptInput({
      bank: { bankName: 'Kuda', accountNumber: '2034567890' },
    }),
    fields: ['bank'],
    note: 'I moved my salary account',
  });

  // Attendance: last 22 working days + today
  const today = time.workDateOf(new Date());
  const everyone = [...staff.values()];
  for (let back = 30; back >= 0; back -= 1) {
    const day = time.addDays(today, -back);
    if (time.isWeekendWorkDate(day)) continue;
    const isToday = back === 0;
    const nowLagos = time.lagosParts(new Date());
    for (const person of everyone) {
      const roll = Math.random();
      if (isToday && nowLagos.hours * 60 + nowLagos.minutes < 8 * 60 + 40) continue;
      if (roll < 0.06) {
        if (isToday) continue;
        await Attendance.create({
          staff: person._id,
          date: day,
          status: 'absent',
          salaryDeducted: true,
        });
        await SalaryHistory.create({
          staff: person._id,
          date: day,
          amount: 500,
          reason: 'Absent (no clock-in)',
          month: time.monthStartOf(day),
          description: 'Deduction for Absent (no clock-in)',
        });
        continue;
      }
      // Arrivals cluster around 08:50 with a tail into lateness
      const minute = Math.round(
        8 * 60 + 33 + Math.abs(Math.random() + Math.random() - 1) * 55,
      );
      const clockIn = time.lagosTimeOn(day, Math.floor(minute / 60), minute % 60);
      if (isToday && clockIn > new Date()) continue;
      const late = minute >= 9 * 60 + 15;
      const clockOut = isToday
        ? undefined
        : time.lagosTimeOn(day, 17, Math.round(Math.random() * 40));
      await Attendance.create({
        staff: person._id,
        date: day,
        status: late ? 'late' : 'present',
        clockInTime: clockIn,
        clockOutTime: clockOut,
        workedHours: clockOut
          ? Math.round(((clockOut.getTime() - clockIn.getTime()) / 36e5) * 100) / 100
          : 0,
        isLocationValid: true,
      });
      if (late) {
        await SalaryHistory.create({
          staff: person._id,
          date: day,
          amount: 500,
          reason: 'Late arrival',
          month: time.monthStartOf(day),
          description: 'Deduction for Late arrival',
        });
      }
    }
  }

  // Working time [3.2]: a hybrid schedule for Design, this year's holidays,
  // a fix waiting for Emeka, overtime waiting, and a contractor's timesheet
  const { default: WorkSchedule } = await import('../models/WorkSchedule.js');
  const { default: Holiday } = await import('../models/Holiday.js');
  const { default: AttendanceCorrection } =
    await import('../models/AttendanceCorrection.js');
  const { default: Timesheet } = await import('../models/Timesheet.js');
  const { nigerianHolidays } = await import('../services/holidayService.js');
  const hybrid = await WorkSchedule.create({
    name: 'Hybrid',
    clockInOpens: '08:30',
    lateAfter: '09:15',
    clockInCloses: '09:30',
    absentJobAt: '10:00',
    endsAt: '17:00',
    week: ['off', 'office', 'office', 'remote', 'office', 'remote', 'off'],
  });
  await Department.updateOne({ name: 'Design' }, { schedule: hybrid._id });
  const year = today.getUTCFullYear();
  await Holiday.insertMany(nigerianHolidays(year));

  const recentWorkday = (back: number) => {
    let d = time.addDays(today, -back);
    while (time.isWeekendWorkDate(d)) d = time.addDays(d, -1);
    return d;
  };
  const fixDay = recentWorkday(2);
  await Attendance.updateOne(
    { staff: staff.get('musa')!._id, date: fixDay },
    {
      $set: { status: 'absent', salaryDeducted: true },
      $unset: { clockInTime: 1, clockOutTime: 1 },
    },
    { upsert: true },
  );
  await AttendanceCorrection.create({
    staff: staff.get('musa')!._id,
    date: fixDay,
    clockIn: '08:52',
    clockOut: '17:05',
    reason: 'The location check failed at the gate, so I couldn’t clock in.',
  });
  const otDay = recentWorkday(1);
  await Attendance.updateOne(
    { staff: staff.get('chidi')!._id, date: otDay },
    {
      $set: {
        status: 'present',
        clockInTime: time.lagosTimeOn(otDay, 8, 48),
        clockOutTime: time.lagosTimeOn(otDay, 18, 20),
        workedHours: 9.53,
        scheduledEnd: time.lagosTimeOn(otDay, 17, 0),
        overtimeMinutes: 80,
        overtimeStatus: 'pending',
      },
    },
    { upsert: true },
  );
  const lastWeek = time.weekStartOf(time.addDays(today, -7));
  await Timesheet.create({
    staff: staff.get('segun')!._id,
    weekStart: lastWeek,
    entries: [0, 1, 2, 3].map((i) => ({
      date: time.addDays(lastWeek, i),
      hours: [8, 7.5, 8, 6][i],
      note: ['Generator servicing', 'Air conditioning check', 'Office move', 'Inventory'][
        i
      ],
    })),
    totalHours: 29.5,
    status: 'submitted',
    submittedAt: time.addDays(lastWeek, 5),
  });

  // Payroll [3.4]: rules confirmed (demo only; a real company's accountant
  // must check them), a few salary structures, a loan and a bonus; last
  // month paid and locked, this month left as a draft for the walkthrough
  await listConfigs();
  await PayrollConfig.updateOne(
    { version: 1 },
    {
      confirmedAt: new Date(),
      confirmedBy: { name: 'Demo seed' },
      confirmationNote: 'Demo data only. Not checked by an accountant.',
    },
  );
  await Staff.updateOne(
    { _id: staff.get('chidi')!._id },
    {
      pay: {
        basic: 140_000,
        housing: 80_000,
        transport: 40_000,
        allowances: [{ name: 'Data allowance', amount: 10_000, taxable: true }],
        annualRent: 1_200_000,
      },
      salary: 270_000,
    },
  );
  const { default: Loan } = await import('../models/Loan.js');
  const { default: PayItem } = await import('../models/PayItem.js');
  const lastMonth = time.monthKeyOf(time.addDays(time.monthStartOf(today), -1));
  const thisMonth = time.monthKeyOf(today);
  await Loan.create({
    staff: staff.get('yemi')!._id,
    kind: 'advance',
    description: 'School fees',
    principal: 120_000,
    monthlyInstalment: 40_000,
    startMonth: lastMonth,
    balance: 120_000,
    createdBy: { name: 'Ngozi Eze' },
  });
  const last = await payrollRuns.createRun(null, lastMonth);
  await payrollRuns.submitRun(null, last._id);
  await payrollRuns.approveRun(null, last._id);
  await payrollRuns.lockRun(null, last._id, 'Bank Transfer');
  await PayItem.create({
    staff: staff.get('funke')!._id,
    month: thisMonth,
    kind: 'bonus',
    label: 'Dashboard release bonus',
    amount: 50_000,
    taxable: true,
    createdBy: { name: 'Ngozi Eze' },
  });
  await payrollRuns.createRun(null, thisMonth);

  // Leave: some pending, approved, rejected
  const leaveFor = async (
    handle: string,
    type: string,
    fromDays: number,
    len: number,
    status: string,
    reason: string,
    stage: 'manager' | 'hr' | null = null,
  ) => {
    // Real day counts, approval steps and booked days [3.3]
    const { getPolicy } = await import('../services/leavePolicyService.js');
    const { countLeaveDays, lineManagerOf } =
      await import('../services/leaveRequestService.js');
    const { daysByYear, recordUsage } =
      await import('../services/leaveBalanceService.js');
    const policy = await getPolicy(type);
    const person = staff.get(handle)!._id;
    const startDate = time.addDays(today, fromDays);
    const endDate = time.addDays(today, fromDays + len - 1);
    const dates = await countLeaveDays(person, policy, startDate, endDate);
    const manager = await lineManagerOf(person);
    const managerName = manager
      ? [...staff.values()].find((x) => String(x._id) === manager)?.name
      : undefined;
    const leave = await Leave.create({
      staff: person,
      leaveType: type,
      startDate,
      endDate,
      days: dates.length,
      reason,
      status,
      stage: status === 'pending' ? (stage ?? (manager ? 'manager' : 'hr')) : null,
      approvals:
        stage === 'hr' || status === 'approved'
          ? [
              {
                level: 'manager',
                decision: 'approved',
                by: { name: managerName },
                at: new Date(),
              },
            ]
          : status === 'rejected'
            ? [
                {
                  level: 'manager',
                  decision: 'rejected',
                  by: { name: managerName },
                  at: new Date(),
                  note: reason,
                },
              ]
            : [],
      reviewedByEmail: status === 'pending' ? undefined : 'tunde@startech.demo',
      reviewedAt: status === 'pending' ? undefined : new Date(),
    });
    if (status === 'approved') await recordUsage(leave, policy, daysByYear(dates), null);
    return leave;
  };
  await leaveFor('chidi', 'annual leave', 9, 5, 'pending', 'Family trip to Enugu');
  // Halima (Design lead) has approved; it's with HR now
  await leaveFor(
    'kemi',
    'sick leave',
    -2,
    2,
    'pending',
    'Fever, back on my feet now',
    'hr',
  );
  await leaveFor('segun', 'casual leave', 4, 1, 'pending', 'Moving house');
  await leaveFor('funke', 'annual leave', 20, 10, 'approved', 'Wedding');
  await leaveFor(
    'musa',
    'casual leave',
    -12,
    1,
    'rejected',
    'Overlaps with release week',
  );

  // Tasks
  const dept = async (name: string) => (await Department.findOne({ name }))!._id;
  const eng = await dept('Engineering');
  const taskData: Array<[string, string, string, string, number]> = [
    ['Fix payslip PDF layout', 'chidi', 'in-progress', 'Manager', 3],
    ['Migrate attendance export to new API', 'funke', 'pending', 'Manager', 6],
    ['Review SIWES onboarding checklist', 'amaka', 'pending', 'Manager', -1],
    ['Write release notes for v2', 'musa', 'completed', 'Admin', -4],
  ];
  for (const [title, handle, status, by, due] of taskData) {
    await Task.create({
      title,
      description: `${title}. Keep the team lead posted on blockers.`,
      assignedTo: staff.get(handle)!._id,
      assignedBy: by,
      assignedById: by === 'Manager' ? staff.get('emeka')!._id : null,
      department: eng,
      status,
      dueDate: time.addDays(today, due),
    });
  }

  // Performance [3.5]: last quarter's cycle is open with people at each
  // stage; the quarter before is closed. Goals and one improvement plan.
  {
    const perf = await import('../services/performanceService.js');
    const { default: ReviewCycle } = await import('../models/ReviewCycle.js');
    const { default: ReviewTemplate } = await import('../models/ReviewTemplate.js');
    const { default: Appraisal } = await import('../models/Appraisal.js');
    const { default: Goal } = await import('../models/Goal.js');
    const { default: Pip } = await import('../models/Pip.js');
    const [standard] = await perf.listTemplates();
    const with360 = await ReviewTemplate.create({
      ...perf.DEFAULT_TEMPLATE,
      name: 'Quarterly with colleague feedback',
      peerFeedback: true,
    });
    const quarter = (back: number) => {
      const q = Math.floor(today.getUTCMonth() / 3) - back;
      const y = today.getUTCFullYear() + Math.floor(q / 4);
      const qi = ((q % 4) + 4) % 4;
      return {
        name: `Q${qi + 1} ${y} review`,
        start: new Date(Date.UTC(y, qi * 3, 1)),
        end: new Date(Date.UTC(y, qi * 3 + 3, 0)),
      };
    };
    const by = (h: string) => ({ id: staff.get(h)!._id, name: staff.get(h)!.name });
    const ratings = (n: number[]) =>
      perf.DEFAULT_TEMPLATE.competencies.map((c, i) => ({
        key: c.key,
        rating: n[i % n.length],
      }));

    // Open cycle, launched through the service
    const q = quarter(1);
    const open = await ReviewCycle.create({
      name: q.name,
      kind: 'quarterly',
      periodStart: q.start,
      periodEnd: q.end,
      selfDue: time.addDays(today, 5),
      managerDue: time.addDays(today, 14),
      template: with360._id,
      createdBy: by('tunde'),
    });
    await perf.launchCycle(null as never, open._id);
    const appraisal = async (h: string) =>
      (await Appraisal.findOne({ cycle: open._id, staff: staff.get(h)!._id }))!;
    // Funke sent her self-review: with Emeka now; Chidi is asked for feedback
    const funke = await appraisal('funke');
    funke.set({
      stage: 'manager',
      self: {
        ratings: ratings([4, 4, 5]),
        summary: 'Shipped the attendance export and paired with Amaka most weeks.',
        submittedAt: time.addDays(today, -2),
      },
      peers: [{ reviewer: staff.get('chidi')!._id, requestedBy: by('emeka') }],
    });
    await funke.save();
    // Musa and Kemi are in calibration
    for (const [h, lead, overall, r] of [
      ['musa', 'emeka', 4, [4, 3, 4]],
      ['kemi', 'halima', 5, [5, 5, 4]],
      ['ifeanyi', 'halima', 3, [3, 3, 4]],
    ] as const) {
      const a = await appraisal(h);
      a.set({
        stage: 'calibration',
        self: { ratings: ratings([...r]), submittedAt: time.addDays(today, -6) },
        managerReview: {
          ratings: ratings([...r]),
          summary: 'Consistent delivery this quarter.',
          overall,
          by: by(lead),
          submittedAt: time.addDays(today, -3),
        },
        inputs: await perf.inputsFor(staff.get(h)!._id, q.start, q.end),
      });
      await a.save();
    }

    // Closed cycle: Chidi's result waits for him to read it
    const p = quarter(2);
    const closed = await ReviewCycle.create({
      name: p.name,
      kind: 'quarterly',
      periodStart: p.start,
      periodEnd: p.end,
      template: standard._id,
      templateSnapshot: { ...perf.DEFAULT_TEMPLATE },
      status: 'closed',
      launchedAt: p.end,
      closedAt: time.addDays(p.end, 30),
      createdBy: by('tunde'),
    });
    await Appraisal.create({
      cycle: closed._id,
      staff: staff.get('chidi')!._id,
      manager: staff.get('emeka')!._id,
      stage: 'done',
      self: {
        ratings: ratings([4, 4, 3]),
        summary: 'Took on the payroll screens.',
        submittedAt: p.end,
      },
      managerReview: {
        ratings: ratings([4, 3, 4]),
        summary:
          'Strong quarter. Next: own a feature end to end and write the tests first.',
        overall: 4,
        by: by('emeka'),
        submittedAt: p.end,
      },
      inputs: {
        tasks: { total: 9, completed: 8, onTimeRate: 88, overdue: 0 },
        attendance: { present: 55, late: 4, absent: 1, leave: 2, punctualityRate: 93 },
      },
      calibration: { finalRating: 4, by: by('tunde'), at: p.end },
    });

    // Goals
    await Goal.create([
      {
        staff: staff.get('chidi')!._id,
        title: 'Make payslips self-serve',
        keyResults: [
          { title: 'Payslip PDF download', target: 1, current: 1 },
          { title: 'Fewer payslip tickets a month', target: 10, current: 6 },
        ],
        progress: 80,
        dueDate: time.addDays(today, 40),
        createdBy: by('chidi'),
      },
      {
        staff: staff.get('chidi')!._id,
        title: 'Mentor a SIWES student',
        progress: 50,
        dueDate: time.addDays(today, 60),
        createdBy: by('emeka'),
      },
      {
        staff: staff.get('funke')!._id,
        title: 'Move every export to the new API',
        keyResults: [{ title: 'Exports moved', target: 6, current: 4, unit: 'exports' }],
        progress: 67,
        dueDate: time.addDays(today, 20),
        createdBy: by('emeka'),
      },
    ]);

    // An improvement plan Ada runs for Segun
    await Pip.create({
      staff: staff.get('segun')!._id,
      manager: staff.get('ada')!._id,
      reason:
        'Several missed hand-offs to the front desk and late arrivals this quarter.',
      startDate: time.addDays(today, -21),
      endDate: time.addDays(today, 39),
      objectives: [
        {
          title: 'Arrive by 9:00 every working day',
          measure: 'No late marks for 4 weeks',
        },
        {
          title: 'Daily hand-off note to reception',
          measure: 'Sent before 17:00',
          status: 'met',
        },
      ],
      checkIns: [
        {
          date: time.addDays(today, -7),
          note: 'Hand-off notes are going out daily. Two late arrivals last week.',
          by: by('ada'),
        },
      ],
      createdBy: by('ada'),
    });
  }

  // Hiring [3.6]: an open job with candidates at each stage, one request
  // waiting for approval, an accepted offer ready to hire, and one person
  // joining and one leaving.
  {
    const { default: Requisition } = await import('../models/Requisition.js');
    const { default: Candidate } = await import('../models/Candidate.js');
    const { default: Application } = await import('../models/Application.js');
    const { default: Interview } = await import('../models/Interview.js');
    const { default: Offer } = await import('../models/Offer.js');
    const { createChecklist } = await import('../services/checklistService.js');
    const by = (h: string) => ({ id: staff.get(h)!._id, name: staff.get(h)!.name });
    const design = await dept('Design');

    const backend = await Requisition.create({
      title: 'Backend engineer',
      department: eng,
      hiringManager: staff.get('emeka')!._id,
      headcount: 1,
      employmentType: 'full_time',
      salaryMin: 400_000,
      salaryMax: 600_000,
      location: 'Lagos office (hybrid)',
      reason: 'new_role',
      justification: 'Payroll and HR features need a second backend engineer.',
      description:
        'Build and run the services behind StarTech Staff: attendance, leave, payroll and HR. You will work in TypeScript, Node.js and MongoDB, with a small team that ships every week.',
      requirements:
        '3+ years building web APIs\nSolid TypeScript and Node.js\nComfortable with MongoDB or another document store\nCares about tests and clear code',
      status: 'open',
      public: true,
      slug: 'backend-engineer-demo',
      postedAt: time.addDays(today, -12),
      decision: { by: by('ngozi'), at: time.addDays(today, -13), note: 'Within budget.' },
      requestedBy: by('emeka'),
    });
    await Requisition.create({
      title: 'Product designer',
      department: design,
      hiringManager: staff.get('halima')!._id,
      headcount: 1,
      employmentType: 'full_time',
      salaryMin: 350_000,
      salaryMax: 500_000,
      reason: 'replacement',
      justification: 'Replacing Bola when her placement ends.',
      description: 'Design the screens our staff use every day.',
      status: 'pending',
      requestedBy: by('halima'),
    });

    const people: Array<[string, string, string, string]> = [
      ['Amina Yusuf', 'amina.yusuf@example.com', 'offer', 'careers'],
      ['Tobi Adeleke', 'tobi.adeleke@example.com', 'interview', 'referral'],
      ['Femi Johnson', 'femi.johnson@example.com', 'interview', 'careers'],
      ['Ruth Okon', 'ruth.okon@example.com', 'applied', 'careers'],
      ['Kunle Bello', 'kunle.bello@example.com', 'rejected', 'agency'],
    ];
    const apps = new Map<string, InstanceType<typeof Application>>();
    for (const [name, email, stage, source] of people) {
      const c = await Candidate.create({
        name,
        email,
        phone: `081${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        source,
        referredBy: source === 'referral' ? staff.get('funke')!._id : null,
      });
      const path = ['applied', 'screening', 'interview', 'offer'];
      const upTo =
        stage === 'rejected'
          ? ['applied', 'screening', 'rejected']
          : path.slice(0, path.indexOf(stage) + 1);
      apps.set(
        name,
        await Application.create({
          requisition: backend._id,
          candidate: c._id,
          stage,
          coverNote:
            source === 'referral' ? 'Worked with Funke at her last job.' : undefined,
          rejectionReason:
            stage === 'rejected' ? 'Not enough backend experience.' : undefined,
          history: upTo.map((s, i) => ({
            stage: s,
            at: time.addDays(today, -10 + i * 2),
            by: i ? by('tunde') : undefined,
          })),
          notes:
            name === 'Amina Yusuf'
              ? [
                  {
                    text: 'Strong system design answer. Salary expectation ₦550k.',
                    by: by('emeka'),
                    at: time.addDays(today, -4),
                  },
                ]
              : [],
        }),
      );
    }
    const at = (days: number, hour: number) =>
      time.lagosTimeOn(time.addDays(today, days), hour);
    const app = (n: string) => apps.get(n)!;
    // Tomorrow: Emeka and Chidi interview Tobi
    await Interview.create({
      application: app('Tobi Adeleke')._id,
      requisition: backend._id,
      candidate: app('Tobi Adeleke').candidate,
      title: 'Technical interview',
      scheduledAt: at(1, 11),
      mode: 'video',
      location: 'https://meet.example.com/startech-tobi',
      interviewers: [staff.get('emeka')!._id, staff.get('chidi')!._id],
      createdBy: by('tunde'),
    });
    // Yesterday: Emeka has scored Femi, Chidi still owes his scorecard
    await Interview.create({
      application: app('Femi Johnson')._id,
      requisition: backend._id,
      candidate: app('Femi Johnson').candidate,
      title: 'Technical interview',
      scheduledAt: at(-1, 14),
      location: 'Meeting room 2',
      interviewers: [staff.get('emeka')!._id, staff.get('chidi')!._id],
      scorecards: [
        {
          interviewer: staff.get('emeka')!._id,
          ratings: [
            { criterion: 'Skills for the role', rating: 4 },
            { criterion: 'Problem solving', rating: 4 },
            { criterion: 'Communication', rating: 3 },
            { criterion: 'Team fit', rating: 4 },
          ],
          recommendation: 'yes',
          notes: 'Good API design. Quiet at first.',
          submittedAt: at(-1, 16),
        },
      ],
      createdBy: by('tunde'),
    });
    await Interview.create({
      application: app('Amina Yusuf')._id,
      requisition: backend._id,
      candidate: app('Amina Yusuf').candidate,
      title: 'Final interview',
      scheduledAt: at(-6, 10),
      interviewers: [staff.get('emeka')!._id, staff.get('ada')!._id],
      status: 'completed',
      scorecards: ['emeka', 'ada'].map((h) => ({
        interviewer: staff.get(h)!._id,
        ratings: [
          { criterion: 'Skills for the role', rating: 5 },
          { criterion: 'Problem solving', rating: 5 },
          { criterion: 'Communication', rating: 4 },
          { criterion: 'Team fit', rating: 4 },
        ],
        recommendation: 'strong_yes',
        submittedAt: at(-6, 12),
      })),
      createdBy: by('tunde'),
    });
    // Amina accepted: HR can hire her
    await Offer.create({
      application: app('Amina Yusuf')._id,
      requisition: backend._id,
      candidate: app('Amina Yusuf').candidate,
      jobTitle: 'Backend engineer',
      department: eng,
      employmentType: 'full_time',
      salary: 550_000,
      startDate: time.addDays(today, 18),
      probationMonths: 6,
      manager: staff.get('emeka')!._id,
      location: 'Lagos office (hybrid)',
      expiresAt: time.addDays(today, 2),
      status: 'accepted',
      sentAt: time.addDays(today, -3),
      respondedAt: time.addDays(today, -1),
      responseNote: 'Accepted by email.',
      createdBy: by('tunde'),
    });

    // Amaka joined recently (Chidi is her buddy); Yemi is leaving
    await createChecklist(null, {
      kind: 'onboarding',
      staff: staff.get('amaka')!._id,
      date: time.addDays(today, -2),
      buddy: staff.get('chidi')!._id,
    });
    const leaving = await createChecklist(null, {
      kind: 'offboarding',
      staff: staff.get('yemi')!._id,
      date: time.addDays(today, 10),
      reason: 'resignation',
    });
    leaving.items[0].set({ done: true, doneAt: new Date(), doneBy: by('ngozi') });
    await leaving.save();
  }

  // Engagement and communication [3.7]
  {
    const { default: Announcement } = await import('../models/Announcement.js');
    const { default: Feedback } = await import('../models/Feedback.js');
    const { default: InboxItem } = await import('../models/InboxItem.js');
    const {
      default: Survey,
      SurveyParticipation,
      SurveyResponse,
    } = await import('../models/Survey.js');
    const { default: Policy, PolicyAck } = await import('../models/Policy.js');
    const { ensurePolicies } = await import('../services/policyService.js');
    const { default: crypto } = await import('node:crypto');
    const by = (h: string) => ({ id: staff.get(h)!._id, name: staff.get(h)!.name });
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
    const sla = (from: Date, response: number, resolve: number) => ({
      responseDueAt: new Date(from.getTime() + response * 3600_000),
      resolveDueAt: new Date(from.getTime() + resolve * 3600_000),
    });

    // Help desk: one overdue and unassigned, one in progress with an internal note
    const t1 = hoursAgo(80);
    await Ticket.create({
      title: 'Clock-in says I am outside the office',
      category: 'it',
      priority: 'high',
      createdBy: staff.get('ifeanyi')!._id,
      messages: [
        {
          senderRole: 'staff',
          author: by('ifeanyi'),
          message: 'I was at the front desk at 08:40 and it said 1.2 km away.',
        },
      ],
      createdAt: t1,
      ...sla(t1, 4, 24),
    });
    const t2 = hoursAgo(20);
    await Ticket.create({
      title: 'My October payslip is missing overtime',
      category: 'payroll',
      priority: 'normal',
      status: 'in_progress',
      assignee: staff.get('tunde')!._id,
      createdBy: staff.get('musa')!._id,
      firstResponseAt: hoursAgo(18),
      messages: [
        {
          senderRole: 'staff',
          author: by('musa'),
          message: 'I worked 6 extra hours on the release weekend.',
        },
        {
          senderRole: 'admin',
          author: by('tunde'),
          message: 'Thanks Musa, checking with Emeka now.',
        },
        {
          senderRole: 'admin',
          author: by('tunde'),
          internal: true,
          message:
            'Overtime was approved on the 14th but after the run was locked. Add a pay item for November.',
        },
      ],
      createdAt: t2,
      ...sla(t2, 8, 72),
    });
    const t3 = hoursAgo(3);
    await Ticket.create({
      title: 'Suggestion: earlier clock-in on Fridays',
      category: 'idea',
      priority: 'low',
      createdBy: staff.get('zainab')!._id,
      messages: [
        {
          senderRole: 'staff',
          author: by('zainab'),
          message: 'Traffic on Fridays is lighter before 8.',
        },
      ],
      createdAt: t3,
      ...sla(t3, 24, 168),
    });

    // Announcements: one needing confirmation (half have), one team notice
    const everyoneIds = everyone.map((p) => p._id);
    const readers = everyoneIds.filter((_, i) => i % 2 === 0);
    await Announcement.create({
      title: 'New clock-in kiosk at reception',
      body: 'From Monday you can clock in with the kiosk code at reception if your phone’s location is off. Ask Tunde if you need help.\n\nPlease confirm you’ve read this.',
      audience: 'all',
      recipients: everyoneIds,
      reads: readers.map((s) => ({ staff: s, at: hoursAgo(10) })),
      acks: readers.slice(0, 4).map((s) => ({ staff: s, at: hoursAgo(9) })),
      requiresAck: true,
      pinned: true,
      senderKind: 'hr',
      sender: by('tunde'),
      createdAt: hoursAgo(26),
    });
    const engineering = everyone.filter((p) => String(p.department) === String(eng));
    await Announcement.create({
      title: 'Release freeze from Thursday',
      body: 'No merges to main from Thursday 12:00 until the release is out on Monday.',
      audience: 'departments',
      departments: [eng],
      recipients: engineering.map((p) => p._id),
      senderKind: 'team',
      sender: by('emeka'),
      createdAt: hoursAgo(5),
    });
    await Announcement.create({
      title: 'Office closed on Friday',
      body: 'The office is closed this Friday for the public holiday. Clock-in is not required.',
      audience: 'all',
      recipients: everyoneIds,
      reads: everyoneIds.slice(0, 10).map((s) => ({ staff: s, at: hoursAgo(40) })),
      senderKind: 'hr',
      sender: by('tunde'),
      createdAt: hoursAgo(50),
    });

    // Policies: Funke and Chidi have accepted both; everyone else is waiting
    await ensurePolicies();
    for (const p of await Policy.find().lean()) {
      for (const h of ['funke', 'chidi']) {
        await PolicyAck.create({
          policy: p._id,
          version: p.version,
          staff: staff.get(h)!._id,
          at: hoursAgo(30),
        });
      }
    }

    // An open anonymous pulse survey with enough answers to show results
    const survey = await Survey.create({
      title: 'November pulse',
      intro: 'Four quick questions. Anonymous: we only see totals.',
      questions: [
        { key: 'q1', kind: 'scale', text: 'I have what I need to do my job well' },
        { key: 'q2', kind: 'scale', text: 'I feel recognised for good work' },
        {
          key: 'q3',
          kind: 'enps',
          text: 'How likely are you to recommend StarTech One as a place to work?',
        },
        { key: 'q4', kind: 'text', text: 'One thing we should change', required: false },
      ],
      anonymous: true,
      audience: 'all',
      recipients: everyoneIds,
      status: 'open',
      opensAt: hoursAgo(48),
      closesAt: time.addDays(today, 7),
      createdBy: by('tunde'),
    });
    const answerers = ['funke', 'musa', 'kemi', 'zainab', 'yemi', 'grace'];
    const comments = [
      'Faster laptops for designers',
      'More notice before releases',
      '',
      'Monthly team lunch',
      '',
      '',
    ];
    for (const [i, h] of answerers.entries()) {
      await SurveyParticipation.create({
        survey: survey._id,
        staff: staff.get(h)!._id,
        day: today,
      });
      await SurveyResponse.create({
        survey: survey._id,
        // Read from the database: the in-memory map predates department assignment
        department:
          (await Staff.findById(staff.get(h)!._id).select('department').lean())
            ?.department ?? null,
        answers: [
          { key: 'q1', value: [4, 3, 5, 4, 2, 4][i] },
          { key: 'q2', value: [3, 2, 4, 3, 2, 4][i] },
          { key: 'q3', value: [9, 6, 10, 8, 5, 9][i] },
          ...(comments[i] ? [{ key: 'q4', value: comments[i] }] : []),
        ],
      });
    }

    // Anonymous feedback waiting for HR (its code isn't known to anyone)
    await Feedback.create({
      topic: 'concern',
      message:
        'Some of us are being asked to stay late before releases without it being recorded as overtime.',
      codeHash: crypto.randomBytes(32).toString('hex'),
      day: time.addDays(today, -1),
    });

    // Birthdays and anniversaries coming up (dates of birth for a few people)
    for (const [h, inDays, year] of [
      ['kemi', 0, 1998],
      ['musa', 3, 1994],
      ['grace', 9, 2000],
    ] as const) {
      const d = time.addDays(today, inDays);
      await EmployeeProfile.updateOne(
        { staff: staff.get(h)!._id },
        {
          $set: {
            dateOfBirth: new Date(Date.UTC(year, d.getUTCMonth(), d.getUTCDate())),
          },
        },
        { upsert: true },
      );
    }
    const anniversary = time.addDays(today, 2);
    await Staff.updateOne(
      { _id: staff.get('zainab')!._id },
      {
        startDate: new Date(
          Date.UTC(
            anniversary.getUTCFullYear() - 3,
            anniversary.getUTCMonth(),
            anniversary.getUTCDate(),
          ),
        ),
      },
    );

    // Assets [3.8]: engineers have laptops, Yemi (leaving) still holds two
    // items, one laptop is in repair and a phone was lost
    {
      const { default: Asset } = await import('../models/Asset.js');
      const added = (daysAgo: number) => ({
        event: 'added',
        by: by('tunde'),
        at: hoursAgo(daysAgo * 24),
      });
      const held = (h: string, daysAgo: number, confirmed = true) => ({
        status: 'assigned',
        assignedTo: staff.get(h)!._id,
        assignedAt: hoursAgo(daysAgo * 24),
        receivedAt: confirmed ? hoursAgo(daysAgo * 24 - 2) : undefined,
        history: [
          added(daysAgo + 3),
          {
            event: 'assigned',
            staff: staff.get(h)!._id,
            by: by('tunde'),
            at: hoursAgo(daysAgo * 24),
          },
          ...(confirmed
            ? [
                {
                  event: 'received',
                  staff: staff.get(h)!._id,
                  by: by(h),
                  at: hoursAgo(daysAgo * 24 - 2),
                },
              ]
            : []),
        ],
      });
      const items: Array<Record<string, unknown>> = [
        {
          tag: 'STO-LAP-0001',
          name: 'MacBook Air 13" M3',
          category: 'laptop',
          make: 'Apple',
          model: 'MacBook Air',
          serialNumber: 'C02XL0AAJG5H',
          cost: 1_850_000,
          ...held('chidi', 300),
        },
        {
          tag: 'STO-LAP-0002',
          name: 'MacBook Air 13" M3',
          category: 'laptop',
          make: 'Apple',
          model: 'MacBook Air',
          serialNumber: 'C02XL0ABJG5H',
          cost: 1_850_000,
          ...held('funke', 280),
        },
        {
          tag: 'STO-LAP-0003',
          name: 'ThinkPad T14',
          category: 'laptop',
          make: 'Lenovo',
          model: 'T14 Gen 4',
          serialNumber: 'PF4KX9Q2',
          cost: 1_200_000,
          ...held('musa', 260),
        },
        {
          tag: 'STO-LAP-0004',
          name: 'ThinkPad T14',
          category: 'laptop',
          make: 'Lenovo',
          model: 'T14 Gen 4',
          serialNumber: 'PF4KX9Q3',
          cost: 1_200_000,
          ...held('amaka', 2, false),
        },
        {
          tag: 'STO-LAP-0005',
          name: 'Dell Latitude 5440',
          category: 'laptop',
          make: 'Dell',
          serialNumber: '7HQ2LZ3',
          cost: 980_000,
          ...held('yemi', 400),
        },
        {
          tag: 'STO-IDC-0001',
          name: 'Staff ID card',
          category: 'id_card',
          ...held('yemi', 400),
        },
        {
          tag: 'STO-LAP-0006',
          name: 'ThinkPad T14',
          category: 'laptop',
          make: 'Lenovo',
          serialNumber: 'PF4KX9Q4',
          cost: 1_200_000,
          condition: 'damaged',
          status: 'in_repair',
          notes: 'Keyboard replacement at the Ikeja service centre.',
          history: [
            added(200),
            {
              event: 'repair',
              note: 'Keyboard keys failing',
              by: by('tunde'),
              at: hoursAgo(72),
            },
          ],
        },
        {
          tag: 'STO-LAP-0007',
          name: 'MacBook Air 13" M3',
          category: 'laptop',
          make: 'Apple',
          serialNumber: 'C02XL0ACJG5H',
          cost: 1_850_000,
          condition: 'new',
          status: 'in_stock',
          location: 'Store room, Lagos office',
          history: [added(10)],
        },
        {
          tag: 'STO-PHN-0001',
          name: 'Samsung Galaxy A55',
          category: 'phone',
          make: 'Samsung',
          serialNumber: 'R58W90KX1',
          cost: 420_000,
          status: 'lost',
          condition: 'good',
          history: [
            added(150),
            {
              event: 'lost',
              note: 'Reported lost after a site visit',
              by: by('tunde'),
              at: hoursAgo(240),
            },
          ],
        },
        {
          tag: 'STO-MON-0001',
          name: '27" monitor',
          category: 'monitor',
          make: 'Dell',
          cost: 230_000,
          ...held('kemi', 120),
        },
      ];
      for (const item of items) await Asset.create(item);
    }

    // Expenses [3.8]: one of each stage
    {
      const { default: ExpenseClaim } = await import('../models/ExpenseClaim.js');
      const day = (n: number) => time.addDays(today, -n);
      const line = (
        n: number,
        category: string,
        description: string,
        amount: number,
        receipt = true,
      ) => ({
        date: day(n),
        category,
        description,
        amount,
        receipt: receipt
          ? {
              publicId: `demo/receipt-${Math.random().toString(36).slice(2)}`,
              resourceType: 'image',
              format: 'jpg',
              bytes: 48_000,
              originalName: 'receipt.jpg',
            }
          : null,
      });
      const total = (lines: Array<{ amount: number }>) =>
        lines.reduce((s, l) => s + l.amount, 0);
      const make = async (
        h: string,
        title: string,
        lines: ReturnType<typeof line>[],
        extra: object,
      ) =>
        ExpenseClaim.create({
          staff: staff.get(h)!._id,
          title,
          lines,
          total: total(lines),
          ...extra,
        });

      await make(
        'chidi',
        'Abuja client visit',
        [
          line(3, 'travel', 'Flight Lagos to Abuja', 85_000),
          line(3, 'transport', 'Taxi to client office', 4_500, false),
        ],
        { status: 'draft' },
      );
      await make(
        'funke',
        'Conference in Lagos',
        [
          line(6, 'training', 'DevFest Lagos ticket', 25_000),
          line(6, 'transport', 'Bolt rides', 7_800),
        ],
        {
          status: 'pending',
          stage: 'manager',
          manager: staff.get('emeka')!._id,
          submittedAt: hoursAgo(20),
        },
      );
      await make(
        'musa',
        'Release weekend',
        [
          line(9, 'meals', 'Team lunch on release day', 32_000),
          line(8, 'phone_internet', 'Mobile data top-up', 5_000, false),
        ],
        {
          status: 'pending',
          stage: 'finance',
          manager: staff.get('emeka')!._id,
          submittedAt: hoursAgo(70),
          approvals: [
            { level: 'manager', decision: 'approved', by: by('emeka'), at: hoursAgo(50) },
          ],
        },
      );
      const kemiLines = [line(12, 'supplies', 'Sketchbooks and markers', 18_500)];
      const kemi = await make('kemi', 'Design workshop supplies', kemiLines, {
        status: 'approved',
        manager: staff.get('halima')!._id,
        submittedAt: hoursAgo(120),
        payMonth: thisMonth,
        approvals: [
          { level: 'manager', decision: 'approved', by: by('halima'), at: hoursAgo(100) },
          { level: 'finance', decision: 'approved', by: by('ngozi'), at: hoursAgo(80) },
        ],
      });
      const item = await PayItem.create({
        staff: staff.get('kemi')!._id,
        month: thisMonth,
        kind: 'reimbursement',
        label: 'Expenses: Design workshop supplies',
        amount: total(kemiLines),
        taxable: false,
        source: { kind: 'ExpenseClaim', id: kemi._id },
        createdBy: by('ngozi'),
      });
      kemi.payItem = item._id;
      await kemi.save();
      const { default: PayrollRun } = await import('../models/PayrollRun.js');
      const draftRun = await PayrollRun.findOne({ month: thisMonth }).lean();
      if (draftRun) await payrollRuns.calculateRun(draftRun._id);
      await make(
        'zainab',
        'Courier for signed contracts',
        [line(40, 'other', 'DHL to Lokoja office', 12_000)],
        {
          status: 'paid',
          manager: staff.get('ada')!._id,
          submittedAt: hoursAgo(900),
          payMonth: lastMonth,
          paidAt: hoursAgo(300),
          approvals: [
            { level: 'manager', decision: 'approved', by: by('ada'), at: hoursAgo(880) },
            {
              level: 'finance',
              decision: 'approved',
              by: by('ngozi'),
              at: hoursAgo(860),
            },
          ],
        },
      );
    }

    // A few things in Chidi's bell
    await InboxItem.create([
      {
        staff: staff.get('chidi')!._id,
        category: 'approvals',
        title: 'A colleague’s review needs your feedback',
        link: '/staff/reviews',
        createdAt: hoursAgo(2),
      },
      {
        staff: staff.get('chidi')!._id,
        category: 'announcements',
        title: 'New clock-in kiosk at reception',
        link: '/staff/announcements',
        createdAt: hoursAgo(26),
      },
      {
        staff: staff.get('chidi')!._id,
        category: 'pay',
        title: 'Your payslip for last month is ready',
        link: '/staff/payroll',
        createdAt: hoursAgo(72),
        readAt: hoursAgo(70),
      },
    ]);
  }

  // Analytics [3.9]: five more months of attendance history (lighter: no
  // penalties), two people who left earlier, and a weekly HR email.
  {
    const { default: ReportSchedule } = await import('../models/ReportSchedule.js');
    // Deterministic "random" so the demo looks the same each time
    let seed = 7;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const rows = [];
    for (let back = 180; back > 30; back -= 1) {
      const day = time.addDays(today, -back);
      if (time.isWeekendWorkDate(day)) continue;
      for (const person of everyone) {
        if (person.role === 'admin') continue;
        const r = rnd();
        // Attendance slowly improves towards today
        const lateCut = 0.1 + (back / 180) * 0.08;
        const status =
          r < 0.04
            ? 'absent'
            : r < 0.07
              ? 'leave'
              : r < 0.07 + lateCut
                ? 'late'
                : 'present';
        rows.push({ staff: person._id, date: day, status });
      }
    }
    await Attendance.insertMany(rows, { ordered: false }).catch(() => null);

    const left = [
      ['Tola Ade', 'tola', 'Design', 120, 'resignation'],
      ['Kola Bassey', 'kola', 'Operations', 60, 'end_of_contract'],
    ] as const;
    for (const [name, handle, deptName, daysAgo, reason] of left) {
      const p = await Staff.create({
        name,
        email: `${handle}@startech.demo`,
        password: PASSWORD,
        role: 'staff',
        salary: 220_000,
        status: 'terminated',
        startDate: new Date('2024-02-05T00:00:00Z'),
        department: await dept(deptName),
      });
      await EmploymentEvent.create({
        staff: p._id,
        type: 'exited',
        effectiveDate: time.addDays(today, -daysAgo),
        exitReason: reason,
        recordedBy: { name: 'Tunde Bakare' },
      });
    }

    // What the daily job does in production: bring leave ledgers up to date
    // (so "credited" in leave reports isn't empty in the demo)
    const { runLeaveAccrual } = await import('../cronJobs/leaveAccrual.js');
    await runLeaveAccrual();

    // A personal data request waiting for HR [Phase 4]
    const { default: DataRequest } = await import('../models/DataRequest.js');
    await DataRequest.create({
      staff: staff.get('funke')!._id,
      type: 'correction',
      details:
        'My home address changed in October. The new one is 12 Admiralty Way, Lekki.',
      dueAt: time.addDays(today, 27),
    });

    await ReportSchedule.create({
      name: 'Monday HR summary',
      report: 'hr',
      frequency: 'weekly',
      weekday: 1,
      months: 6,
      format: 'pdf',
      recipients: [staff.get('tunde')!._id, staff.get('ada')!._id],
      createdBy: { name: 'Tunde Bakare' },
    });
  }

  // ID cards for everyone, from their final details [ID cards]
  const { issueMissingCards } = await import('../services/idCardService.js');
  await issueMissingCards();

  app.listen(PORT, () => {
    console.log(
      `\n🧪 Demo API on http://localhost:${PORT}/api (in-memory, nothing saved)`,
    );
    console.log(`   Password for every account: ${PASSWORD}`);
    console.log('   super_admin ada@startech.demo · hr_admin tunde@ · finance ngozi@');
    console.log(
      '   team lead emeka@ · staff chidi@ · siwes amaka@  (all @startech.demo)\n',
    );
  });

  const stop = async () => {
    await mongoose.disconnect();
    await replSet.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
