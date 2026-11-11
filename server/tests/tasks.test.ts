import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import Department from '../models/Department.js';
import Task from '../models/Task.js';
import { adminCookie, createStaff, staffCookie } from './helpers.js';

const setupTeam = async () => {
  const lead = await createStaff({ role: 'manager' });
  const member = await createStaff();
  const outsider = await createStaff();
  const dept = await Department.create({
    name: `Dept ${lead._id}`,
    teamLead: lead._id,
    members: [lead._id, member._id],
  });
  await lead.updateOne({ department: dept._id });
  await member.updateOne({ department: dept._id });
  return { lead, member, outsider, dept };
};

describe('team lead tasks [BUG-07][BUG-19]', () => {
  it('assigns within the department and records who assigned it', async () => {
    const { lead, member } = await setupTeam();
    const res = await request(app)
      .post('/api/manager/assign-task')
      .set('Cookie', staffCookie(lead))
      .send({ title: 'Do it', assignedTo: String(member._id) });
    expect(res.status).toBe(201);
    expect(String(res.body.task.assignedById)).toBe(String(lead._id));
  });

  it('refuses to assign outside the department', async () => {
    const { lead, outsider } = await setupTeam();
    const res = await request(app)
      .post('/api/manager/assign-task')
      .set('Cookie', staffCookie(lead))
      .send({ title: 'x', assignedTo: String(outsider._id) });
    expect(res.status).toBe(403);
  });

  it('lets the lead edit department tasks, but only whitelisted fields', async () => {
    const { lead, member, dept } = await setupTeam();
    const task = await Task.create({
      title: 'old',
      assignedTo: member._id,
      assignedBy: 'Manager', // legacy row: no assignedById
      department: dept._id,
    });

    const res = await request(app)
      .put(`/api/manager/update-task/${task._id}`)
      .set('Cookie', staffCookie(lead))
      .send({
        title: 'new',
        status: 'in-progress',
        department: '000000000000000000000000',
      });
    expect(res.status).toBe(200);

    const saved = await Task.findById(task._id);
    expect(saved.title).toBe('new');
    expect(saved.status).toBe('in-progress');
    expect(String(saved.department)).toBe(String(dept._id));
  });

  it("blocks a lead from editing another department's task", async () => {
    const { lead } = await setupTeam();
    const other = await setupTeam();
    const task = await Task.create({
      title: 't',
      assignedTo: other.member._id,
      assignedBy: 'Manager',
      department: other.dept._id,
    });
    const res = await request(app)
      .put(`/api/manager/update-task/${task._id}`)
      .set('Cookie', staffCookie(lead))
      .send({ title: 'hijack' });
    expect(res.status).toBe(403);
  });

  it('shows the assigner name to the assignee', async () => {
    const { lead, member } = await setupTeam();
    await request(app)
      .post('/api/manager/assign-task')
      .set('Cookie', staffCookie(lead))
      .send({ title: 'Do it', assignedTo: String(member._id) });

    const res = await request(app)
      .get('/api/tasks/my-tasks')
      .set('Cookie', staffCookie(member));
    expect(res.body.tasks[0].assignedBy).toBe('Manager');
    expect(res.body.tasks[0].assignedByName).toBe(lead.name);
  });
});

describe('team attendance (team lead)', () => {
  it("returns only the lead's own department, with today's status", async () => {
    const { lead, member } = await setupTeam();
    const other = await setupTeam();
    const res = await request(app)
      .get('/api/manager/team-attendance')
      .set('Cookie', staffCookie(lead));
    expect(res.status).toBe(200);
    const ids = res.body.members.map((m) => String(m._id));
    expect(ids).toContain(String(member._id));
    expect(ids).not.toContain(String(other.member._id));
    expect(res.body.members[0].status).toBe('none');
  });

  it('is refused to non-leads', async () => {
    const { member } = await setupTeam();
    const res = await request(app)
      .get('/api/manager/team-attendance')
      .set('Cookie', staffCookie(member));
    expect(res.status).toBe(403);
  });
});

describe('admin tasks [BUG-18][SEC-10]', () => {
  it('returns 400 when the assignee has no department', async () => {
    const s = await createStaff();
    const res = await request(app)
      .post('/api/tasks/assign')
      .set('Cookie', adminCookie())
      .send({ title: 'x', assignedTo: String(s._id) });
    expect(res.status).toBe(400);
  });

  it('validates input', async () => {
    const res = await request(app)
      .post('/api/tasks/assign')
      .set('Cookie', adminCookie())
      .send({ title: '', assignedTo: 'nope' });
    expect(res.status).toBe(400);
  });

  it('ignores non-whitelisted fields on update', async () => {
    const { member, dept } = await setupTeam();
    const task = await Task.create({
      title: 't',
      assignedTo: member._id,
      assignedBy: 'Admin',
      department: dept._id,
    });
    await request(app)
      .put(`/api/tasks/${task._id}`)
      .set('Cookie', adminCookie())
      .send({ status: 'completed', assignedBy: 'Manager', comments: [] })
      .expect(200);
    const saved = await Task.findById(task._id);
    expect(saved.status).toBe('completed');
    expect(saved.assignedBy).toBe('Admin');
  });

  it('the dead /tasks/teamlead routes are gone [BUG-08]', async () => {
    const { lead } = await setupTeam();
    const res = await request(app)
      .get('/api/tasks/teamlead/all')
      .set('Cookie', staffCookie(lead));
    expect(res.status).toBe(404);
  });
});
