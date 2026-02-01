import Department from '../models/Department.js';
import Staff from '../models/Staff.js';

/**
 * Admin: Create department and assign team lead
 */
export const createDepartment = async (req, res) => {
  try {
    const { name, teamLeadId, memberIds = [] } = req.body;

    if (!name || !teamLeadId) {
      return res.status(400).json({
        success: false,
        message: 'Department name and team lead are required',
      });
    }

    const teamLead = await Staff.findById(teamLeadId);
    if (!teamLead || teamLead.role !== 'manager') {
      return res.status(400).json({
        success: false,
        message: 'Team lead must be a valid staff with manager role',
      });
    }

    const department = await Department.create({
      name,
      teamLead: teamLeadId,
      members: memberIds,
    });

    // Sync staff.department
    await Staff.updateMany(
      { _id: { $in: memberIds } },
      { department: department._id }
    );

    await Staff.findByIdAndUpdate(teamLeadId, {
      department: department._id,
    });

    res.status(201).json({
      success: true,
      message: 'Department created successfully',
      data: department,
    });
  } catch (error) {
    console.error('❌ Create department error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Admin: Update team lead
 */
export const updateTeamLead = async (req, res) => {
  try {
    const { id } = req.params;
    const { teamLeadId } = req.body;

    const teamLead = await Staff.findById(teamLeadId);
    if (!teamLead || teamLead.role !== 'manager') {
      return res.status(400).json({
        success: false,
        message: 'Team lead must be a manager',
      });
    }

    const department = await Department.findByIdAndUpdate(
      id,
      { teamLead: teamLeadId },
      { new: true }
    );

    if (!department) {
      return res.status(404).json({
        success: false,
        message: 'Department not found',
      });
    }

    await Staff.findByIdAndUpdate(teamLeadId, {
      department: department._id,
    });

    res.status(200).json({
      success: true,
      message: 'Team lead updated',
      data: department,
    });
  } catch (error) {
    console.error('❌ Update team lead error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Admin: Update department members
 */
export const updateDepartmentMembers = async (req, res) => {
  try {
    const { id } = req.params;
    const { memberIds } = req.body;

    const department = await Department.findByIdAndUpdate(
      id,
      { members: memberIds },
      { new: true }
    );

    if (!department) {
      return res.status(404).json({
        success: false,
        message: 'Department not found',
      });
    }

    await Staff.updateMany(
      { _id: { $in: memberIds } },
      { department: department._id }
    );

    res.status(200).json({
      success: true,
      message: 'Department members updated',
      data: department,
    });
  } catch (error) {
    console.error('❌ Update department members error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Admin: Get all departments
 */
export const getDepartments = async (req, res) => {
  try {
    const departments = await Department.find()
      .populate('teamLead', 'name email')
      .populate('members', 'name email role');

    res.status(200).json({
      success: true,
      count: departments.length,
      data: departments,
    });
  } catch (error) {
    console.error('❌ Get departments error:', error.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
