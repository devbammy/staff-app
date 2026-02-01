const isTeamLead = (req, res, next) => {
  if (req.staff.role !== 'manager') {
    return res.status(403).json({
      success: false,
      message: 'Access denied - Team lead only',
    });
  }
  next();
};

export default isTeamLead;
