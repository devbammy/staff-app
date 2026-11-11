import type { RequestHandler } from 'express';
// middleware/isStaff.js
import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import { env } from '../config/env.js';

const isStaff: RequestHandler = async (req, res, next) => {
  try {
    let token;

    // Check cookie first
    if (req.cookies?.staffToken) {
      token = req.cookies.staffToken;
    }
    // Fallback: Authorization header
    else if (req.headers.authorization?.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized - Please log in as staff',
      });
    }

    const decoded = jwt.verify(token, env.jwtSecret) as { id: string };

    const staff = await Staff.findById(decoded.id).select(
      'role status name department',
    );
    if (!staff || staff.status === 'terminated') {
      return res.status(401).json({
        success: false,
        message: 'Session is no longer valid. Please log in again.',
      });
    }

    // Authorize against the *current* DB role, not the role baked into the
    // token, so promotions/demotions apply immediately. [SEC-14]
    req.staff = {
      id: staff._id.toString(),
      role: staff.role,
      name: staff.name,
      department: staff.department ?? null,
    };

    next();
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Staff Auth Error:', error.message);
    }
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired staff session',
    });
  }
};

export default isStaff;
