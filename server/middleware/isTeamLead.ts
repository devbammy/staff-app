import type { RequestHandler } from 'express';

// Must run after isStaff
const isTeamLead: RequestHandler = (req, res, next) => {
  if (req.staff?.role !== 'manager') {
    return res.status(403).json({
      success: false,
      message: 'Access denied - Team lead only',
    });
  }
  next();
};

export default isTeamLead;
