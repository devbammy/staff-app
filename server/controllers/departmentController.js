import Department from '../models/Department.js';
import * as departments from '../services/departmentService.js';
import { DepartmentRuleError } from '../services/departmentService.js';

const handleError = (res, error, label) => {
  if (error instanceof DepartmentRuleError) {
    return res
      .status(error.status)
      .json({ success: false, message: error.message });
  }
  if (error.code === 11000) {
    return res
      .status(400)
      .json({ success: false, message: 'A department with that name already exists' });
  }
  console.error(`❌ ${label}:`, error.message);
  return res.status(500).json({ success: false, message: 'Server error' });
};

/** Admin: Create department and assign team lead (body: createDepartmentSchema) */
export const createDepartment = async (req, res) => {
  try {
    const department = await departments.createDepartment(req.body);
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
export const updateTeamLead = async (req, res) => {
  try {
    const department = await departments.changeTeamLead(
      req.params.id,
      req.body.teamLeadId,
    );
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
export const updateDepartmentMembers = async (req, res) => {
  try {
    const department = await departments.replaceMembers(
      req.params.id,
      req.body.memberIds,
    );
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
export const getDepartments = async (req, res) => {
  try {
    const list = await Department.find()
      .populate('teamLead', 'name email')
      .populate('members', 'name email role');

    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (error) {
    handleError(res, error, 'Get departments error');
  }
};
