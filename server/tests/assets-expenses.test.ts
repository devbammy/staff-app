import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/storage.js', () => ({
  uploadPrivateFile: vi.fn(async () => ({
    publicId: 'expense-receipts/r1',
    resourceType: 'image',
    format: 'jpg',
    bytes: 1024,
  })),
  signedDownloadUrl: vi.fn(() => 'https://files.test/receipt?sig=1'),
}));

const { default: app } = await import('../app.js');
const { default: Department } = await import('../models/Department.js');
const { default: Staff } = await import('../models/Staff.js');
const { default: Asset } = await import('../models/Asset.js');
const { default: Checklist } = await import('../models/Checklist.js');
const { default: ExpenseClaim } = await import('../models/ExpenseClaim.js');
const { default: PayItem } = await import('../models/PayItem.js');
const { default: Payroll } = await import('../models/Payroll.js');
const { default: AuditLog } = await import('../models/AuditLog.js');
const { default: InboxItem } = await import('../models/InboxItem.js');
const { adminCookie, createStaff, staffCookie } = await import('./helpers.js');

afterEach(() => vi.useRealTimers());

const as = (who: { _id: unknown } | 'admin') => {
  const cookie = () => (who === 'admin' ? adminCookie() : staffCookie(who));
  return {
    get: (url: string) => request(app).get(url).set('Cookie', cookie()),
    post: (url: string, body: object = {}) =>
      request(app).post(url).set('Cookie', cookie()).send(body),
    put: (url: string, body: object = {}) =>
      request(app).put(url).set('Cookie', cookie()).send(body),
    del: (url: string) => request(app).delete(url).set('Cookie', cookie()),
    line: (url: string, fields: Record<string, string>, withReceipt = true) => {
      let r = request(app).post(url).set('Cookie', cookie());
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return withReceipt
        ? r.attach('receipt', Buffer.from('receipt'), {
            filename: 'r.jpg',
            contentType: 'image/jpeg',
          })
        : r;
    },
  };
};
const admin = as('admin');

const team = async () => {
  const lead = await createStaff({ role: 'manager' });
  const member = await createStaff();
  const hr = await createStaff({ adminRole: 'hr_admin' });
  const finance = await createStaff({ adminRole: 'finance' });
  const dept = await Department.create({
    name: 'Ops',
    teamLead: lead._id,
    members: [lead._id, member._id],
  });
  await Staff.updateMany(
    { _id: { $in: [lead._id, member._id] } },
    { department: dept._id },
  );
  return { lead, member, hr, finance };
};

describe('asset register [3.8]', () => {
  it('adds with an automatic tag, assigns, confirms receipt, returns; staff can’t manage', async () => {
    const { member, hr } = await team();
    expect(
      (await as(member).post('/api/assets', { name: 'MacBook', category: 'laptop' }))
        .status,
    ).toBe(403);
    const a1 = await as(hr).post('/api/assets', {
      name: 'MacBook Air M3',
      category: 'laptop',
      serialNumber: 'C02X1',
      cost: 1850000,
    });
    expect(a1.status).toBe(201);
    expect(a1.body.asset.tag).toBe('STO-LAP-0001');
    const a2 = await as(hr).post('/api/assets', { name: 'ThinkPad', category: 'laptop' });
    expect(a2.body.asset.tag).toBe('STO-LAP-0002');
    expect(
      (
        await as(hr).post('/api/assets', {
          name: 'Dup',
          category: 'laptop',
          tag: 'sto-lap-0001',
        })
      ).status,
    ).toBe(400);
    const aid = a1.body.asset._id;

    expect(
      (await as(hr).post(`/api/assets/${aid}/assign`, { staff: String(member._id) }))
        .status,
    ).toBe(200);
    // Can't assign twice
    expect(
      (await as(hr).post(`/api/assets/${aid}/assign`, { staff: String(hr._id) })).status,
    ).toBe(400);
    expect(
      await InboxItem.countDocuments({ staff: member._id, title: /assigned to you/ }),
    ).toBe(1);

    const mine = await as(member).get('/api/assets/mine');
    expect(mine.body.assets).toHaveLength(1);
    expect((await as(hr).post(`/api/assets/${aid}/received`)).status).toBe(404); // not theirs
    await as(member).post(`/api/assets/${aid}/received`);
    expect((await Asset.findById(aid).lean())!.receivedAt).toBeTruthy();

    const back = await as(hr).post(`/api/assets/${aid}/return`, {
      condition: 'fair',
      note: 'Scratched lid',
    });
    expect(back.body.asset).toMatchObject({
      status: 'in_stock',
      condition: 'fair',
      assignedTo: null,
    });
    const history = (await Asset.findById(aid).lean())!.history.map((h) => h.event);
    expect(history).toEqual(['added', 'assigned', 'received', 'returned']);

    // Lost, then retired; retired can't change again
    await as(hr).post(`/api/assets/${aid}/status`, {
      to: 'lost',
      note: 'Left in a taxi',
    });
    await as(hr).post(`/api/assets/${aid}/status`, { to: 'retired' });
    expect(
      (await as(hr).post(`/api/assets/${aid}/status`, { to: 'in_stock' })).status,
    ).toBe(400);
    const actions = (await AuditLog.find({ 'entity.type': 'Asset' }).lean()).map(
      (l) => l.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'asset.create',
        'asset.assign',
        'asset.received',
        'asset.return',
        'asset.lost',
        'asset.retired',
      ]),
    );

    const csv = await as(hr).get('/api/assets/export');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('STO-LAP-0001');
  });

  it('returning a leaver’s last item ticks their offboarding equipment item', async () => {
    const { member, hr } = await team();
    const list = await Checklist.create({
      kind: 'offboarding',
      staff: member._id,
      date: new Date(),
      items: [
        { title: 'Return laptop, ID card and other equipment', owner: 'it' },
        { title: 'Exit interview', owner: 'hr' },
      ],
    });
    const ids = [];
    for (const name of ['Laptop', 'ID card']) {
      const a = await as(hr).post('/api/assets', {
        name,
        category: name === 'Laptop' ? 'laptop' : 'id_card',
      });
      await as(hr).post(`/api/assets/${a.body.asset._id}/assign`, {
        staff: String(member._id),
      });
      ids.push(a.body.asset._id);
    }
    await as(hr).post(`/api/assets/${ids[0]}/return`, { condition: 'good' });
    expect((await Checklist.findById(list._id).lean())!.items[0].done).toBe(false);
    await as(hr).post(`/api/assets/${ids[1]}/return`, { condition: 'good' });
    expect((await Checklist.findById(list._id).lean())!.items[0].done).toBe(true);
  });
});

describe('expense claims [3.8]', () => {
  const today = () => new Date().toISOString().slice(0, 10);

  it('needs receipts over the limit and refuses old or future expenses', async () => {
    const { member } = await team();
    const claim = (await as(member).post('/api/expenses', { title: 'Client visit' })).body
      .claim;
    const url = `/api/expenses/${claim._id}/lines`;
    const base = { date: today(), category: 'transport', description: 'Uber to client' };
    // ₦3,000 without a receipt is fine (default limit ₦5,000)
    expect((await as(member).line(url, { ...base, amount: '3000' }, false)).status).toBe(
      200,
    );
    // ₦12,000 needs one
    expect((await as(member).line(url, { ...base, amount: '12000' }, false)).status).toBe(
      400,
    );
    const ok = await as(member).line(url, { ...base, amount: '12000.50' });
    expect(ok.body.claim.total).toBe(15000.5);
    expect(ok.body.claim.lines[1].receipt).toEqual({
      originalName: 'r.jpg',
      bytes: 1024,
    });
    expect(
      (await as(member).line(url, { ...base, date: '2001-01-01', amount: '100' }, false))
        .status,
    ).toBe(400);
    expect(
      (await as(member).line(url, { ...base, date: '2999-01-01', amount: '100' }, false))
        .status,
    ).toBe(400);
    // Someone else can't see it
    const other = await createStaff();
    expect((await as(other).get(`/api/expenses/${claim._id}`)).status).toBe(404);
  });

  it('manager then finance approve; the reimbursement lands in payroll untaxed; locking marks it paid', async () => {
    const { lead, member, finance } = await team();
    const claim = (await as(member).post('/api/expenses', { title: 'Lagos trip' })).body
      .claim;
    await as(member).line(`/api/expenses/${claim._id}/lines`, {
      date: today(),
      category: 'travel',
      description: 'Flight',
      amount: '45000',
    });
    await as(member).post(`/api/expenses/${claim._id}/submit`);
    // Can't add lines after sending
    expect(
      (
        await as(member).line(
          `/api/expenses/${claim._id}/lines`,
          { date: today(), category: 'meals', description: 'x', amount: '10' },
          false,
        )
      ).status,
    ).toBe(400);
    expect(
      await InboxItem.countDocuments({ staff: lead._id, category: 'approvals' }),
    ).toBe(1);

    // Not the finance stage yet; the person can't approve their own
    expect(
      (
        await as(member).post(`/api/expenses/${claim._id}/decision`, {
          decision: 'approved',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await as(lead).post(`/api/expenses/${claim._id}/decision`, {
          decision: 'rejected',
        })
      ).status,
    ).toBe(400); // needs a reason
    await as(lead).post(`/api/expenses/${claim._id}/decision`, { decision: 'approved' });
    let saved = await ExpenseClaim.findById(claim._id).lean();
    expect(saved).toMatchObject({ status: 'pending', stage: 'finance' });
    // The lead can't approve the finance stage
    expect(
      (
        await as(lead).post(`/api/expenses/${claim._id}/decision`, {
          decision: 'approved',
        })
      ).status,
    ).toBe(403);

    // Finance approves into March 2030 (draft run exists → recalculated)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-10T10:00:00+01:00'));
    await admin.post('/api/payroll/runs', { month: '2030-03' });
    const decided = await as(finance).post(`/api/expenses/${claim._id}/decision`, {
      decision: 'approved',
      payMonth: '2030-03',
    });
    expect(decided.status).toBe(200);
    saved = await ExpenseClaim.findById(claim._id).lean();
    expect(saved).toMatchObject({ status: 'approved', payMonth: '2030-03' });
    const item = await PayItem.findById(saved!.payItem).lean();
    expect(item).toMatchObject({
      kind: 'reimbursement',
      amount: 45000,
      taxable: false,
      month: '2030-03',
    });
    const slip = await Payroll.findOne({ staff: member._id, month: '2030-03' }).lean();
    const line = (
      slip!.earnings as Array<{ label: string; amount: number; taxable: boolean }>
    ).find((l) => l.label.startsWith('Expenses'));
    expect(line).toMatchObject({ amount: 45000, taxable: false });

    // The pay item can't be deleted from the payroll screen
    expect((await admin.del(`/api/payroll/items/${item!._id}`)).status).toBe(400);

    // Mark the payslip paid (as locking a run does) and run the hook
    await Payroll.updateMany({ month: '2030-03' }, { status: 'paid', locked: true });
    const { markPaidForMonth } = await import('../services/expenseService.js');
    expect(await markPaidForMonth('2030-03')).toBe(1);
    expect(await markPaidForMonth('2030-03')).toBe(0); // idempotent
    expect((await ExpenseClaim.findById(claim._id).lean())!.status).toBe('paid');

    const actions = (await AuditLog.find({ 'entity.type': 'ExpenseClaim' }).lean()).map(
      (l) => l.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'expense.submit',
        'expense.manager_approve',
        'expense.approve',
        'expense.paid',
      ]),
    );
  });

  it('won’t pay into an approved payroll month, and the person can cancel a pending claim', async () => {
    const { member, finance } = await team();
    const make = async () => {
      const c = (await as(member).post('/api/expenses', { title: 'Taxi' })).body.claim;
      await as(member).line(
        `/api/expenses/${c._id}/lines`,
        { date: today(), category: 'transport', description: 'Taxi', amount: '2000' },
        false,
      );
      await as(member).post(`/api/expenses/${c._id}/submit`);
      return c._id as string;
    };
    const c1 = await make();
    const { default: PayrollRun } = await import('../models/PayrollRun.js');
    await PayrollRun.create({
      month: '2030-01',
      status: 'approved',
      configVersion: 1,
      config: {},
    });
    const res = await as(finance).post(`/api/expenses/${c1}/decision`, {
      decision: 'approved',
      payMonth: '2030-01',
    });
    expect(res.status).toBe(400);
    // Nothing was written: no pay item, still waiting for finance
    expect(await PayItem.countDocuments({ 'source.id': c1 })).toBe(0);
    expect((await ExpenseClaim.findById(c1).lean())!.status).toBe('pending');

    const c2 = await make();
    expect((await as(member).post(`/api/expenses/${c2}/cancel`)).status).toBe(200);
    expect((await ExpenseClaim.findById(c2).lean())!.status).toBe('cancelled');
    expect(
      (await as(finance).post(`/api/expenses/${c2}/decision`, { decision: 'approved' }))
        .status,
    ).toBe(400);
  });
});
