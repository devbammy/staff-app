import express from 'express';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { documentUpload } from '../config/multer.js';
import * as c from '../controllers/assetExpenseController.js';
import {
  assetSchema,
  assetStatusSchema,
  assignSchema,
  claimDecisionSchema,
  claimSchema,
  lineSchema,
  returnSchema,
} from '../validation/assetExpenseSchemas.js';

/** Assets and expenses [3.8]. */

// ---------- /api/assets ----------
export const assetRoutes = express.Router();
const am = authorize('assets:manage');
assetRoutes.get('/mine', isStaff, c.myAssets);
assetRoutes.post('/:id/received', isStaff, c.confirmReceived);
assetRoutes.get('/staff/:staffId', isStaff, c.assetsOf);
assetRoutes.get('/', am, c.listAssets);
assetRoutes.get('/export', am, c.exportAssets);
assetRoutes.get('/next-tag', am, c.nextTag);
assetRoutes.post('/', am, validate(assetSchema), c.createAsset);
assetRoutes.get('/:id', am, c.getAsset);
assetRoutes.put('/:id', am, validate(assetSchema), c.updateAsset);
assetRoutes.post('/:id/assign', am, validate(assignSchema), c.assignAsset);
assetRoutes.post('/:id/return', am, validate(returnSchema), c.returnAsset);
assetRoutes.post('/:id/status', am, validate(assetStatusSchema), c.assetStatus);

// ---------- /api/expenses ----------
// The person, their line manager (approves first) and finance (payroll:manage)
export const expenseRoutes = express.Router();
expenseRoutes.get('/mine', isStaff, c.myClaims);
expenseRoutes.get('/team', isStaff, c.teamClaims);
expenseRoutes.get('/', authorize('payroll:read'), c.allClaims);
expenseRoutes.post('/', isStaff, validate(claimSchema), c.createClaim);
expenseRoutes.get('/:id', isStaff, c.getClaim);
expenseRoutes.put('/:id', isStaff, validate(claimSchema), c.renameClaim);
expenseRoutes.post(
  '/:id/lines',
  isStaff,
  documentUpload.single('receipt'),
  validate(lineSchema),
  c.addLine,
);
expenseRoutes.delete('/:id/lines/:lineId', isStaff, c.removeLine);
expenseRoutes.get('/:id/lines/:lineId/receipt', isStaff, c.receipt);
expenseRoutes.post('/:id/submit', isStaff, c.submitClaim);
expenseRoutes.post('/:id/cancel', isStaff, c.cancelClaim);
expenseRoutes.post(
  '/:id/decision',
  isStaff,
  validate(claimDecisionSchema),
  c.decideClaim,
);
