import type { RequestHandler, Response } from 'express';
import { respondWithError } from '../lib/errors.js';
import Department from '../models/Department.js';
import * as departments from '../services/departmentService.js';
import { recordAudit } from '../services/auditService.js';

const snapshot = (d: { teamLead?: unknown; members?: unknown[] } | null) => ({
  teamLead: d?.teamLead ? String(d.teamLead) : null,
  members: (d?.members ?? []).map(String).sort(),
});

const handleError = (res: Response, error: unknown, label: string) =>
  respondWithError(res, error, label, 'A department with that name already exists');

/** Admin: Create department and assign team lead (body: createDepartmentSchema) */
export const createDepartment: RequestHandler = async (req, res) => {
  try {
    const department = await departments.createDepartment(req.body);
    await recordAudit(req, {
      action: 'department.create',
      entity: { type: 'Department', id: department?._id, label: department?.name },
      after: { name: department?.name, ...snapshot(department) },
    });
    res.status(201).json({
      success: true,
      message: 'Department created successfully',
      data: department,
    });
  } catch (error) {
    handleError(res, error, 'Create department error');
  }
};

/** Admin: Update team lead (body: { teamLeadId }) */
export const updateTeamLead: RequestHandler = async (req, res) => {
  try {
    const before = snapshot(await Department.findById(String(req.params.id)).lean());
    const department = await departments.changeTeamLead(
      String(req.params.id),
      req.body.teamLeadId,
    );
    await recordAudit(req, {
      action: 'department.team_lead',
      entity: { type: 'Department', id: department?._id, label: department?.name },
      before,
      after: snapshot(department),
    });
    res.status(200).json({
      success: true,
      message: 'Team lead updated',
      data: department,
    });
  } catch (error) {
    handleError(res, error, 'Update team lead error');
  }
};

/** Admin: Replace department members (body: { memberIds }) */
export const updateDepartmentMembers: RequestHandler = async (req, res) => {
  try {
    const before = snapshot(await Department.findById(String(req.params.id)).lean());
    const department = await departments.replaceMembers(
      String(req.params.id),
      req.body.memberIds,
    );
    await recordAudit(req, {
      action: 'department.members',
      entity: { type: 'Department', id: department?._id, label: department?.name },
      before,
      after: snapshot(department),
    });
    res.status(200).json({
      success: true,
      message: 'Department members updated',
      data: department,
    });
  } catch (error) {
    handleError(res, error, 'Update department members error');
  }
};

/** Admin: Get all departments */
export const getDepartments: RequestHandler = async (req, res) => {
  try {
    const list = await Department.find()
      .populate('teamLead', 'name email')
      .populate('members', 'name email role');

    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (error) {
    handleError(res, error, 'Get departments error');
  }
};
