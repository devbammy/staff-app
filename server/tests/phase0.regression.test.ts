import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Leave from '../models/Leave.js';
import Payroll from '../models/Payroll.js';
import Ticket from '../models/Ticket.js';
import Attendance from '../models/Attendance.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

describe('SEC-03 leave apply uses the session identity', () => {
  it('files leave for the caller even when another staff id is in the body', async () => {
    const alice = await createStaff();
    const bob = await createStaff();

    const res = await request(app)
      .post('/api/leave/apply')
      .set('Cookie', staffCookie(alice))
      .send({
        staff: String(bob._id),
        staffId: String(bob._id),
        leaveType: 'casual leave',
        startDate: '2030-01-07',
        endDate: '2030-01-08',
        reason: 'x',
      });

    expect(res.status).toBe(201);
    const leaves = await Leave.find();
    expect(leaves).toHaveLength(1);
    expect(leaves[0].staff.toString()).toBe(alice._id.toString());
  });

  it('rejects invalid dates', async () => {
    const alice = await createStaff();
    const res = await request(app)
      .post('/api/leave/apply')
      .set('Cookie', staffCookie(alice))
      .send({ leaveType: 'casual leave', startDate: 'nope', endDate: '' });
    expect(res.status).toBe(400);
  });
});

describe('SEC-04 payroll reads are scoped to the caller', () => {
  it('returns own payroll on /me and has no route to read someone else', async () => {
    const alice = await createStaff();
    const bob = await createStaff();
    await Payroll.create({
      staff: bob._id,
      month: '2030-01',
      baseSalary: 1,
      netSalary: 1,
    });

    const me = await request(app)
      .get('/api/payroll/me')
      .set('Cookie', staffCookie(alice));
    expect(me.status).toBe(200);
    expect(me.body.payrolls).toHaveLength(0);

    const other = await request(app)
      .get(`/api/payroll/${bob._id}`)
      .set('Cookie', staffCookie(alice));
    expect(other.status).toBe(404);
  });
});

describe('SEC-05 / BUG-06 tickets', () => {
  const makeTicket = (owner) =>
    Ticket.create({
      title: 't',
      createdBy: owner._id,
      messages: [{ senderRole: 'staff', message: 'hi' }],
    });

  // Rebuilt in [3.7]: someone else's ticket is simply not found
  it("blocks staff from reading, replying to or closing someone else's ticket", async () => {
    const alice = await createStaff();
    const bob = await createStaff();
    const ticket = await makeTicket(bob);
    const as = (r) => r.set('Cookie', staffCookie(alice));
    expect((await as(request(app).get(`/api/tickets/${ticket._id}`))).status).toBe(404);
    expect(
      (
        await as(request(app).post(`/api/tickets/${ticket._id}/messages`)).send({
          message: 'x',
        })
      ).status,
    ).toBe(404);
    expect((await as(request(app).post(`/api/tickets/${ticket._id}/close`))).status).toBe(
      404,
    );
  });

  it('ignores a client-supplied senderRole', async () => {
    const bob = await createStaff();
    const ticket = await makeTicket(bob);
    await request(app)
      .post(`/api/tickets/${ticket._id}/messages`)
      .set('Cookie', staffCookie(bob))
      .send({ message: 'x', senderRole: 'admin', internal: true })
      .expect(200);

    const saved = await Ticket.findById(ticket._id);
    expect(saved.messages.at(-1).senderRole).toBe('staff');
    expect(saved.messages.at(-1).internal).toBe(false);
  });

  it('lets an agent resolve a ticket (audited); staff cannot use the agent route', async () => {
    const bob = await createStaff();
    const ticket = await makeTicket(bob);
    await request(app)
      .patch(`/api/tickets/${ticket._id}`)
      .set('Cookie', adminCookie())
      .send({ status: 'resolved' })
      .expect(200);
    expect((await Ticket.findById(ticket._id)).status).toBe('resolved');

    const denied = await request(app)
      .patch(`/api/tickets/${ticket._id}`)
      .set('Cookie', staffCookie(bob))
      .send({ status: 'closed' });
    expect(denied.status).toBe(403);
  });

  it('lets an agent reply', async () => {
    const bob = await createStaff();
    const ticket = await makeTicket(bob);
    await request(app)
      .post(`/api/tickets/${ticket._id}/messages`)
      .set('Cookie', adminCookie())
      .send({ message: 'on it' })
      .expect(200);

    const saved = await Ticket.findById(ticket._id);
    expect(saved.messages.at(-1).senderRole).toBe('admin');
  });
});

describe('BUG-03 / BUG-11 attendance schema', () => {
  it("accepts 'leave' status and keeps location + salaryDeducted", async () => {
    const alice = await createStaff();
    const rec = await Attendance.create({
      staff: alice._id,
      date: new Date(Date.UTC(2030, 0, 7)),
      status: 'leave',
      salaryDeducted: true,
      location: { lat: 1, lng: 2, accuracy: 3 },
      isLocationValid: true,
    });
    const saved = await Attendance.findById(rec._id).lean();
    expect(saved.status).toBe('leave');
    expect(saved.salaryDeducted).toBe(true);
    expect(saved.location).toEqual({ lat: 1, lng: 2, accuracy: 3 });
  });
});
