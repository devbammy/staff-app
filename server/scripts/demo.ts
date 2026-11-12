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
  const { default: Notification } = await import('../models/Notification.js');
  const { default: SalaryHistory } = await import('../models/SalaryHistory.js');
  const { ensureDefaultOrganization } = await import('../models/Organization.js');
  const { generatePayrollForMonth } = await import('../services/payrollService.js');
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

  // Payroll for last month (paid) so pay screens have history
  const lastMonth = time.monthKeyOf(time.addDays(time.monthStartOf(today), -1));
  for (const person of everyone) {
    if (person.role === 'admin') continue;
    const { payroll } = await generatePayrollForMonth(person._id, lastMonth);
    payroll.status = 'paid';
    payroll.paidAt = time.addDays(time.monthStartOf(today), 1);
    payroll.paymentMethod = 'Bank Transfer';
    await payroll.save();
  }

  // Leave: some pending, approved, rejected
  const leaveFor = async (
    handle: string,
    type: string,
    fromDays: number,
    len: number,
    status: string,
    reason: string,
  ) =>
    Leave.create({
      staff: staff.get(handle)!._id,
      leaveType: type,
      startDate: time.addDays(today, fromDays),
      endDate: time.addDays(today, fromDays + len - 1),
      reason,
      status,
      reviewedByEmail: status === 'pending' ? undefined : 'tunde@startech.demo',
      reviewedAt: status === 'pending' ? undefined : new Date(),
    });
  await leaveFor('chidi', 'annual leave', 9, 5, 'pending', 'Family trip to Enugu');
  await leaveFor('kemi', 'sick leave', -2, 2, 'pending', 'Fever, doctor’s note attached');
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

  // Tickets and an announcement
  await Ticket.create({
    title: 'Clock-in says I am outside the office',
    category: 'technical',
    createdBy: staff.get('ifeanyi')!._id,
    messages: [
      {
        senderRole: 'staff',
        message: 'I was at the front desk at 08:40 and it said 1.2 km away.',
      },
    ],
  });
  await Ticket.create({
    title: 'Suggestion: earlier clock-in on Fridays',
    category: 'idea',
    createdBy: staff.get('zainab')!._id,
    messages: [
      { senderRole: 'staff', message: 'Traffic on Fridays is lighter before 8.' },
    ],
  });
  await Notification.create({
    title: 'Office closed on Friday',
    message:
      'The office is closed this Friday for the public holiday. Clock-in is not required.',
    recipients: everyone.map((p) => p._id),
    senderRole: 'Admin',
  });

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
