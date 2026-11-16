import fs from 'fs';
import type { Request, RequestHandler } from 'express';
import Staff from '../models/Staff.js';
import Department from '../models/Department.js';
import EmployeeProfile from '../models/EmployeeProfile.js';
import EmployeeDocument from '../models/EmployeeDocument.js';
import ProfileChangeRequest from '../models/ProfileChangeRequest.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { addDays, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { signedDownloadUrl, uploadPrivateFile } from '../lib/storage.js';
import { hasPermission } from '../lib/permissions.js';
import { recordAudit, recordAuditSafe } from '../services/auditService.js';
import {
  applyStoredChanges,
  auditView,
  encryptInput,
  findOrNewProfile,
  maskStored,
  presentProfile,
} from '../services/profileService.js';
import {
  applyEmploymentEvent,
  listEmploymentEvents,
} from '../services/employmentService.js';
import { exportPeople, importPeople } from '../services/importService.js';
import type { ProfileInput } from '../validation/peopleSchemas.js';

const ACTIVE = { status: { $ne: 'terminated' }, role: { $ne: 'admin' } } as const;

const staffOr404 = async (id: string) => {
  const staff = await Staff.findById(id).select('name status');
  if (!staff) throw new AppError('Staff not found', 404);
  return staff;
};

const reviewer = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });

// ---------- profile ----------

// GET /people/me/profile: the signed-in person's own details, unmasked
export const getMyProfile: RequestHandler = async (req, res) => {
  try {
    const profile = await EmployeeProfile.findOne({ staff: req.staff!.id });
    const me = await Staff.findById(req.staff!.id)
      .select(
        'name email phone role jobTitle grade employmentType startDate probationEndDate employmentStage workLocation department manager staffNumber photo',
      )
      .populate('department', 'name')
      .populate('manager', 'name jobTitle');
    res.json({ success: true, employment: me, profile: presentProfile(profile, true) });
  } catch (error) {
    respondWithError(res, error, 'Get my profile');
  }
};

// GET /people/:id/profile[?reveal=1]. Revealing identifiers needs
// staff:sensitive and is audited.
export const getProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await staffOr404(String(req.params.id));
    const reveal = req.query.reveal === '1' || req.query.reveal === 'true';
    if (reveal && !hasPermission(req.admin?.adminRole, 'staff:sensitive')) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to view bank and statutory numbers',
      });
    }
    const profile = await EmployeeProfile.findOne({ staff: staff._id });
    const body = presentProfile(profile, reveal);
    if (reveal && body.hasSensitive) {
      await recordAudit(req, {
        action: 'profile.reveal',
        entity: { type: 'Staff', id: staff._id, label: staff.name },
      });
    }
    res.json({ success: true, profile: body });
  } catch (error) {
    respondWithError(res, error, 'Get profile');
  }
};

// PUT /people/:id/profile: HR edits directly (audited, identifiers masked)
export const updateProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await staffOr404(String(req.params.id));
    const input = req.body as ProfileInput;
    const stored = encryptInput(input);
    const profile = await withTransaction(async (session) => {
      const doc = await findOrNewProfile(staff._id, session);
      const before = doc.isNew ? null : auditView(doc);
      const fields = applyStoredChanges(doc, stored);
      await doc.save({ session });
      await recordAudit(
        req,
        {
          action: 'profile.update',
          entity: { type: 'Staff', id: staff._id, label: staff.name },
          before: before ?? {},
          after: auditView(doc),
          meta: { fields },
        },
        { session },
      );
      return doc;
    });
    res.json({
      success: true,
      message: 'Details saved',
      profile: presentProfile(profile, false),
    });
  } catch (error) {
    respondWithError(res, error, 'Update profile');
  }
};

// ---------- employment history ----------

export const getEvents: RequestHandler = async (req, res) => {
  try {
    await staffOr404(String(req.params.id));
    res.json({
      success: true,
      events: await listEmploymentEvents(String(req.params.id)),
    });
  } catch (error) {
    respondWithError(res, error, 'List employment events');
  }
};

export const getMyEvents: RequestHandler = async (req, res) => {
  try {
    // HR notes (e.g. a suspension reason) and who recorded it stay with HR
    const events = (await listEmploymentEvents(req.staff!.id)).map(
      ({ note: _note, recordedBy: _by, ...rest }) => rest,
    );
    res.json({ success: true, events });
  } catch (error) {
    respondWithError(res, error, 'List my employment events');
  }
};

export const createEvent: RequestHandler = async (req, res) => {
  try {
    const event = await applyEmploymentEvent(req, String(req.params.id), req.body);
    res.status(201).json({ success: true, message: 'Change recorded', event });
  } catch (error) {
    respondWithError(res, error, 'Record employment event');
  }
};

// ---------- self-service change requests ----------

const presentRequest = (r: { toObject(): { changes?: Record<string, unknown> } }) => {
  const o = r.toObject();
  return { ...o, changes: maskStored(o.changes ?? {}) };
};

export const createChangeRequest: RequestHandler = async (req, res) => {
  try {
    const { note, ...input } = req.body as ProfileInput & { note?: string | null };
    const pending = await ProfileChangeRequest.exists({
      staff: req.staff!.id,
      status: 'pending',
    });
    if (pending) {
      throw new AppError(
        'You already have a change waiting for HR. Cancel it or wait for a decision first.',
        409,
      );
    }
    const changes = encryptInput(input);
    const request = await ProfileChangeRequest.create({
      staff: req.staff!.id,
      changes,
      fields: Object.keys(changes),
      note: note ?? undefined,
    });
    await recordAudit(req, {
      action: 'profile.change_request',
      entity: { type: 'ProfileChangeRequest', id: request._id, label: req.staff!.name },
      after: { fields: request.fields },
    });
    res.status(201).json({
      success: true,
      message: 'Sent to HR for approval',
      request: presentRequest(request),
    });
  } catch (error) {
    respondWithError(res, error, 'Create change request');
  }
};

export const listMyChangeRequests: RequestHandler = async (req, res) => {
  try {
    const requests = await ProfileChangeRequest.find({ staff: req.staff!.id })
      .sort({ createdAt: -1 })
      .limit(20);
    res.json({ success: true, requests: requests.map(presentRequest) });
  } catch (error) {
    respondWithError(res, error, 'List my change requests');
  }
};

export const cancelMyChangeRequest: RequestHandler = async (req, res) => {
  try {
    const request = await ProfileChangeRequest.findOneAndUpdate(
      { _id: req.params.requestId, staff: req.staff!.id, status: 'pending' },
      { status: 'cancelled' },
      { new: true },
    );
    if (!request) throw new AppError('No pending request to cancel', 404);
    await recordAudit(req, {
      action: 'profile.change_cancel',
      entity: { type: 'ProfileChangeRequest', id: request._id, label: req.staff!.name },
      before: { status: 'pending' },
      after: { status: 'cancelled' },
    });
    res.json({ success: true, message: 'Request cancelled' });
  } catch (error) {
    respondWithError(res, error, 'Cancel change request');
  }
};

export const listChangeRequests: RequestHandler = async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    const filter = status === 'all' ? {} : { status };
    const requests = await ProfileChangeRequest.find(filter)
      .sort({ createdAt: status === 'pending' ? 1 : -1 })
      .limit(100)
      .populate('staff', 'name email');
    res.json({ success: true, requests: requests.map(presentRequest) });
  } catch (error) {
    respondWithError(res, error, 'List change requests');
  }
};

const decide =
  (decision: 'approved' | 'rejected'): RequestHandler =>
  async (req, res) => {
    try {
      const result = await withTransaction(async (session) => {
        const request = await ProfileChangeRequest.findOne({
          _id: req.params.requestId,
          status: 'pending',
        })
          .session(session)
          .populate<{ staff: { _id: string; name: string } }>('staff', 'name');
        if (!request)
          throw new AppError('This request was already decided or cancelled', 404);

        if (decision === 'approved') {
          const profile = await findOrNewProfile(request.staff._id, session);
          const before = profile.isNew ? {} : auditView(profile);
          applyStoredChanges(profile, request.changes as Record<string, unknown>);
          await profile.save({ session });
          await recordAudit(
            req,
            {
              action: 'profile.update',
              entity: { type: 'Staff', id: request.staff._id, label: request.staff.name },
              before,
              after: auditView(profile),
              meta: { fields: request.fields, changeRequest: String(request._id) },
            },
            { session },
          );
        }

        request.status = decision;
        request.set('reviewedBy', reviewer(req));
        request.reviewedAt = new Date();
        request.reviewNote = req.body?.note ?? undefined;
        await request.save({ session });
        await recordAudit(
          req,
          {
            action: `profile.change_${decision === 'approved' ? 'approve' : 'reject'}`,
            entity: {
              type: 'ProfileChangeRequest',
              id: request._id,
              label: request.staff.name,
            },
            before: { status: 'pending' },
            after: { status: decision, reviewNote: request.reviewNote },
          },
          { session },
        );
        return request;
      });
      res.json({
        success: true,
        message:
          decision === 'approved' ? 'Change approved and applied' : 'Change rejected',
        request: presentRequest(result),
      });
    } catch (error) {
      respondWithError(res, error, `Change request ${decision}`);
    }
  };

export const approveChangeRequest = decide('approved');
export const rejectChangeRequest = decide('rejected');

// ---------- directory and org chart ----------

// GET /people/directory: everyone active, with their effective manager
// (explicit manager, else their department's team lead). Any signed-in person.
export const getDirectory: RequestHandler = async (_req, res) => {
  try {
    const [people, departments] = await Promise.all([
      Staff.find(ACTIVE)
        .select('name email jobTitle role department manager workLocation photo.version')
        .sort({ name: 1 })
        .lean(),
      Department.find().select('name teamLead').lean(),
    ]);
    const deptById = new Map(departments.map((d) => [String(d._id), d]));
    const ids = new Set(people.map((p) => String(p._id)));
    const directory = people.map((p) => {
      const dept = p.department ? deptById.get(String(p.department)) : undefined;
      const lead = dept?.teamLead ? String(dept.teamLead) : null;
      const explicit = p.manager ? String(p.manager) : null;
      const managerId =
        explicit && ids.has(explicit)
          ? explicit
          : lead && lead !== String(p._id) && ids.has(lead)
            ? lead
            : null;
      return {
        _id: String(p._id),
        name: p.name,
        email: p.email,
        jobTitle: p.jobTitle ?? null,
        role: p.role,
        workLocation: p.workLocation ?? null,
        photoVersion: p.photo?.version ?? null,
        department: dept ? { _id: String(dept._id), name: dept.name } : null,
        managerId,
        managerSource:
          explicit && managerId === explicit
            ? 'explicit'
            : managerId
              ? 'team_lead'
              : null,
      };
    });
    res.json({ success: true, people: directory });
  } catch (error) {
    respondWithError(res, error, 'Directory');
  }
};

// GET /people/alerts?days=30: probation ends, expiring documents, pending
// change requests (each only with the permission to act on it)
export const getAlerts: RequestHandler = async (req, res) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 180);
    const horizon = addDays(workDateOf(new Date()), days);
    const role = req.admin?.adminRole;
    const [probation, documents, changeRequests] = await Promise.all([
      Staff.find({
        ...ACTIVE,
        employmentStage: 'probation',
        probationEndDate: { $lte: horizon },
      })
        .select('name probationEndDate jobTitle')
        .sort({ probationEndDate: 1 })
        .lean(),
      hasPermission(role, 'documents:manage')
        ? EmployeeDocument.find({
            archivedAt: null,
            expiresAt: { $ne: null, $lte: horizon },
          })
            .select('title category expiresAt staff')
            .populate('staff', 'name')
            .sort({ expiresAt: 1 })
            .lean()
        : Promise.resolve(null),
      hasPermission(role, 'staff:manage')
        ? ProfileChangeRequest.countDocuments({ status: 'pending' })
        : Promise.resolve(null),
    ]);
    res.json({ success: true, days, probation, documents, changeRequests });
  } catch (error) {
    respondWithError(res, error, 'People alerts');
  }
};

// ---------- document vault ----------

const removeTemp = (req: Request) => {
  if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
};

const presentDocument = (d: InstanceType<typeof EmployeeDocument>) => {
  const { publicId: _p, resourceType: _r, ...rest } = d.toObject();
  return rest;
};

export const uploadDocument: RequestHandler = async (req, res) => {
  try {
    const staff = await staffOr404(String(req.params.id));
    if (!req.file) throw new AppError('Choose a file to upload');
    const stored = await uploadPrivateFile(req.file.path, 'employee-documents');
    const doc = await EmployeeDocument.create({
      staff: staff._id,
      ...req.body,
      publicId: stored.publicId,
      resourceType: stored.resourceType,
      format: stored.format,
      bytes: stored.bytes ?? req.file.size,
      mimeType: req.file.mimetype,
      originalName: req.file.originalname,
      uploadedBy: reviewer(req),
    });
    await recordAudit(req, {
      action: 'document.upload',
      entity: {
        type: 'EmployeeDocument',
        id: doc._id,
        label: `${staff.name}: ${doc.title}`,
      },
      after: {
        category: doc.category,
        title: doc.title,
        expiresAt: doc.expiresAt,
        visibleToEmployee: doc.visibleToEmployee,
      },
    });
    res
      .status(201)
      .json({ success: true, message: 'Document added', document: presentDocument(doc) });
  } catch (error) {
    respondWithError(res, error, 'Upload document');
  } finally {
    removeTemp(req);
  }
};

export const listDocuments: RequestHandler = async (req, res) => {
  try {
    await staffOr404(String(req.params.id));
    const archived = req.query.archived === '1';
    const docs = await EmployeeDocument.find({
      staff: req.params.id,
      archivedAt: archived ? { $ne: null } : null,
    }).sort({ createdAt: -1 });
    res.json({ success: true, documents: docs.map(presentDocument) });
  } catch (error) {
    respondWithError(res, error, 'List documents');
  }
};

export const listMyDocuments: RequestHandler = async (req, res) => {
  try {
    const docs = await EmployeeDocument.find({
      staff: req.staff!.id,
      archivedAt: null,
      visibleToEmployee: true,
    }).sort({ createdAt: -1 });
    res.json({ success: true, documents: docs.map(presentDocument) });
  } catch (error) {
    respondWithError(res, error, 'List my documents');
  }
};

export const updateDocument: RequestHandler = async (req, res) => {
  try {
    const doc = await EmployeeDocument.findById(req.params.docId).populate<{
      staff: { name: string };
    }>('staff', 'name');
    if (!doc) throw new AppError('Document not found', 404);
    const before = {
      category: doc.category,
      title: doc.title,
      expiresAt: doc.expiresAt,
      visibleToEmployee: doc.visibleToEmployee,
    };
    doc.set(req.body);
    await doc.save();
    await recordAudit(req, {
      action: 'document.update',
      entity: {
        type: 'EmployeeDocument',
        id: doc._id,
        label: `${doc.staff?.name}: ${doc.title}`,
      },
      before,
      after: {
        category: doc.category,
        title: doc.title,
        expiresAt: doc.expiresAt,
        visibleToEmployee: doc.visibleToEmployee,
      },
    });
    res.json({ success: true, message: 'Document updated' });
  } catch (error) {
    respondWithError(res, error, 'Update document');
  }
};

export const archiveDocument: RequestHandler = async (req, res) => {
  try {
    const doc = await EmployeeDocument.findOneAndUpdate(
      { _id: req.params.docId, archivedAt: null },
      { archivedAt: new Date() },
      { new: true },
    ).populate<{ staff: { name: string } }>('staff', 'name');
    if (!doc) throw new AppError('Document not found or already archived', 404);
    await recordAudit(req, {
      action: 'document.archive',
      entity: {
        type: 'EmployeeDocument',
        id: doc._id,
        label: `${doc.staff?.name}: ${doc.title}`,
      },
      before: { archivedAt: null },
      after: { archivedAt: doc.archivedAt },
    });
    res.json({ success: true, message: 'Document archived' });
  } catch (error) {
    respondWithError(res, error, 'Archive document');
  }
};

// GET /people/documents/:docId/download → { url } valid for 5 minutes.
// HR (documents:manage), or the owner when it's shared with them.
export const downloadDocument: RequestHandler = async (req, res) => {
  try {
    const doc = await EmployeeDocument.findById(req.params.docId);
    const isHr = hasPermission(req.staff!.adminRole, 'documents:manage');
    const isOwnShared =
      doc &&
      String(doc.staff) === req.staff!.id &&
      doc.visibleToEmployee &&
      !doc.archivedAt;
    if (!doc || (!isHr && !isOwnShared)) throw new AppError('Document not found', 404);
    await recordAuditSafe(req, {
      action: 'document.download',
      entity: { type: 'EmployeeDocument', id: doc._id, label: doc.title },
    });
    res.json({ success: true, url: signedDownloadUrl(doc), expiresInSeconds: 300 });
  } catch (error) {
    respondWithError(res, error, 'Download document');
  }
};

// ---------- import and export ----------

export const exportPeopleHandler: RequestHandler = async (req, res) => {
  try {
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const includeSalary = hasPermission(req.admin?.adminRole, 'payroll:read');
    const { buffer, filename, contentType } = await exportPeople(format, includeSalary);
    await recordAuditSafe(req, {
      action: 'staff.export',
      entity: { type: 'Staff', label: filename },
      meta: { format, includeSalary },
    });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    respondWithError(res, error, 'Export people');
  }
};

export const importPeopleHandler: RequestHandler = async (req, res) => {
  try {
    if (!req.file) throw new AppError('Choose a .csv or .xlsx file');
    const result = await importPeople(req, req.file, req.body);
    res.status(result.applied ? 201 : 200).json({ success: true, ...result });
  } catch (error) {
    respondWithError(res, error, 'Import people');
  }
};
