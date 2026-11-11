import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import Staff, { toPublicStaff } from '../models/Staff.js';

// Get staff profile
export const getStaffProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff!.id)
      .select('-password')
      .populate('department', 'name');
    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    res.status(200).json({ success: true, staff });
  } catch (error) {
    respondWithError(res, error, 'Get profile');
  }
};

// Update staff profile
export const updateStaffProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff!.id);

    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    // Body whitelisted by updateProfileSchema: name, phone, password change.
    // Department is admin-managed and can't be self-assigned. [SEC-11]
    const { name, phone, currentPassword, newPassword } = req.body;

    if (name !== undefined) staff.name = name;
    if (phone !== undefined) staff.phone = phone;

    if (newPassword) {
      if (!(await staff.matchPassword(currentPassword))) {
        return res
          .status(400)
          .json({ success: false, message: 'Current password is incorrect' });
      }
      staff.password = newPassword; // hashed by the pre-save hook
    }

    await staff.save();
    // Return clean data
    const updatedData = toPublicStaff(staff);

    res.status(200).json({
      success: true,
      message: 'Profile updated',
      staff: updatedData,
    });
  } catch (error) {
    respondWithError(res, error, 'Update profile');
  }
};
