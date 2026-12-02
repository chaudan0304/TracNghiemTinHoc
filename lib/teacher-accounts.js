import { randomUUID } from 'node:crypto';
import { ADMIN_USERNAME, clearTeacherSession, hashTeacherPassword, normalizeUsername, recordTeacherPasswordAttempt, verifyTeacherPassword } from './teacher-auth.js';
import { json } from './server.js';
import { DEFAULT_SCHOOL_ID, ensureSchools, findSchoolsByIds, validSchoolId } from './schools.js';
import { classGrade, schoolSupportsGrade } from './education.js';

export async function updateTeacherProfile(request, response, sql, identity) {
  const { body } = request;
  const { displayName, subject, currentPassword, newPassword } = body;
  const changingPassword = currentPassword !== undefined || newPassword !== undefined;
  if (Object.keys(body).some(key => !['action', 'displayName', 'subject', 'currentPassword', 'newPassword'].includes(key)) ||
      typeof displayName !== 'string' || displayName.trim().length > 100 || /[\x00-\x1f]/.test(displayName) ||
      typeof subject !== 'string' || !subject.trim() || subject.trim().length > 120 || /[\x00-\x1f]/.test(subject)) {
    return json(response, 400, { error: 'INVALID_PROFILE' });
  }
  let hash = null;
  let clientKey;
  if (changingPassword) {
    if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128 ||
        !newPassword.trim() || typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128) {
      return json(response, 400, { error: 'INVALID_ACCOUNT_PASSWORD' });
    }
    const attempt = await recordTeacherPasswordAttempt(sql, request, ':password-change:' + identity.username);
    if (attempt.blocked) return json(response, 429, { error: 'TOO_MANY_ATTEMPTS' });
    clientKey = attempt.clientKey;
    const [account] = await sql`SELECT password_hash FROM teacher_accounts
      WHERE username = ${identity.username} AND session_version = ${identity.sessionVersion} AND active`;
    if (!account || !await verifyTeacherPassword(currentPassword, account.password_hash)) {
      return json(response, 403, { error: 'INVALID_CURRENT_PASSWORD' });
    }
    hash = await hashTeacherPassword(newPassword);
    await sql`DELETE FROM teacher_login_limits WHERE client_key = ${clientKey}`;
  }
  const [updated] = await sql`UPDATE teacher_accounts
    SET display_name = ${displayName.trim() || null}, subject = ${subject.trim()},
      password_hash = COALESCE(${hash}, password_hash), session_version = COALESCE(${changingPassword ? randomUUID() : null}::uuid, session_version)
    WHERE username = ${identity.username} AND session_version = ${identity.sessionVersion} AND active
    RETURNING display_name, subject`;
  if (!updated) return json(response, 401, { error: 'UNAUTHORIZED' });
  if (changingPassword) return clearTeacherSession(response, { ok: true, passwordChanged: true });
  return json(response, 200, { displayName: updated.display_name || identity.username, subject: updated.subject });
}

export async function ensureTeacherAccounts(sql) {
  await ensureSchools(sql);
  await sql`CREATE TABLE IF NOT EXISTS teacher_accounts (
    username text PRIMARY KEY,
    subject text NOT NULL,
    classes jsonb NOT NULL,
    password_hash text NOT NULL,
    session_version uuid NOT NULL,
    active boolean NOT NULL DEFAULT true,
    can_edit_students boolean NOT NULL DEFAULT false,
    display_name text
  )`;
  await sql`ALTER TABLE teacher_accounts
    ADD COLUMN IF NOT EXISTS can_edit_students boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS display_name text,
    ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'quynh-loc' REFERENCES quiz_schools(id),
    ADD COLUMN IF NOT EXISTS additional_school_ids text[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS additional_school_classes jsonb NOT NULL DEFAULT '{}'::jsonb`;
}

function validClassList(classes) {
  return Array.isArray(classes) && classes.length <= 80 &&
    classes.every(value => typeof value === 'string' && value.trim() && value.trim().length <= 30 && !/[\x00-\x1f]/.test(value));
}

function normalizeClassList(classes) {
  return [...new Set(classes.map(value => value.trim().toUpperCase()))];
}

function classesMatchSchool(school, classes) {
  return classes.every(name => schoolSupportsGrade(school, classGrade(name)));
}

export async function updateTeachingClasses(request, response, sql, identity) {
  const { schoolId, classes } = request.body;
  if (!validSchoolId(schoolId)) return json(response, 400, { error: 'INVALID_SCHOOL' });
  if (Object.keys(request.body).some(key => !['action', 'schoolId', 'classes'].includes(key)) || !validClassList(classes)) {
    return json(response, 400, { error: 'INVALID_TEACHING_CLASSES' });
  }
  if (!identity.publicationSchoolIds.includes(schoolId)) return json(response, 403, { error: 'FORBIDDEN' });
  const normalized = normalizeClassList(classes);
  const [school] = await findSchoolsByIds(sql, [schoolId]);
  if (!classesMatchSchool(school, normalized.filter(name => !identity.classesBySchool[schoolId]?.includes(name)))) {
    return json(response, 400, { error: 'INVALID_CLASS_LEVEL' });
  }
  const classList = JSON.stringify(normalized);
  const [updated] = schoolId === identity.schoolId
    ? await sql`UPDATE teacher_accounts SET classes = ${classList}::jsonb
        WHERE username = ${identity.username} AND session_version = ${identity.sessionVersion} AND active
          AND COALESCE(to_jsonb(teacher_accounts)->>'school_id', ${DEFAULT_SCHOOL_ID}) = ${schoolId}
        RETURNING username`
    : await sql`UPDATE teacher_accounts
        SET additional_school_classes = CASE WHEN ${normalized.length === 0}
          THEN additional_school_classes - ${schoolId}::text
          ELSE jsonb_set(additional_school_classes, ARRAY[${schoolId}::text], ${classList}::jsonb) END
        WHERE username = ${identity.username} AND session_version = ${identity.sessionVersion} AND active
          AND school_id <> ${schoolId} AND ${schoolId} = ANY(additional_school_ids)
        RETURNING username`;
  if (!updated) return json(response, 401, { error: 'UNAUTHORIZED' });
  return json(response, 200, { schoolId, classes: normalized });
}

export async function handleTeacherAccounts(request, response, sql) {
  await ensureTeacherAccounts(sql);
  if (request.method === 'GET') {
    const accounts = await sql`SELECT username, subject, classes, active, can_edit_students AS "canEditStudents",
      display_name AS "displayName", school_id AS "schoolId", additional_school_ids AS "additionalSchoolIds",
      additional_school_classes AS "additionalSchoolClasses"
      FROM teacher_accounts ORDER BY username`;
    return json(response, 200, { accounts });
  }

  const { action, password, classes, active, canEditStudents, displayName } = request.body;
  const trimmedName = typeof displayName === 'string' ? displayName.trim() : '';
  const username = normalizeUsername(request.body.username);
  const subject = typeof request.body.subject === 'string' ? request.body.subject.trim() : '';
  const creating = action === 'create-account';
  const { schoolId, additionalSchoolIds, additionalSchoolClasses } = request.body;
  if ((schoolId !== undefined && !validSchoolId(schoolId)) ||
      (additionalSchoolIds !== undefined && (!Array.isArray(additionalSchoolIds) || !additionalSchoolIds.every(validSchoolId)))) return json(response, 400, { error: 'INVALID_SCHOOL' });
  if (!username || username === ADMIN_USERNAME || !subject || subject.length > 120 || /[\x00-\x1f]/.test(subject) ||
      !validClassList(classes) ||
      (!creating && typeof active !== 'boolean') ||
      (canEditStudents !== undefined && typeof canEditStudents !== 'boolean') ||
      (displayName !== undefined && (typeof displayName !== 'string' || trimmedName.length > 100 || /[\x00-\x1f]/.test(trimmedName)))) {
    return json(response, 400, { error: 'INVALID_TEACHER_ACCOUNT' });
  }
  if ((creating || password !== undefined) &&
      (typeof password !== 'string' || password.length < 12 || password.length > 128 || !password.trim())) {
    return json(response, 400, { error: 'INVALID_ACCOUNT_PASSWORD' });
  }

  const classList = JSON.stringify(normalizeClassList(classes));
  const primary = schoolId || (creating ? DEFAULT_SCHOOL_ID : null);
  const additional = additionalSchoolIds === undefined ? null : [...new Set(additionalSchoolIds)].filter(id => id !== primary);
  let classMap = null;
  if (additionalSchoolClasses !== undefined) {
    if (!additional || !additionalSchoolClasses || typeof additionalSchoolClasses !== 'object' || Array.isArray(additionalSchoolClasses)) {
      return json(response, 400, { error: 'INVALID_TEACHER_ACCOUNT' });
    }
    const schoolClasses = Object.entries(additionalSchoolClasses);
    if (schoolClasses.some(([id, list]) => !additional.includes(id) || !validClassList(list))) {
      return json(response, 400, { error: 'INVALID_TEACHER_ACCOUNT' });
    }
    classMap = JSON.stringify(Object.fromEntries(schoolClasses.map(([id, list]) => [id, normalizeClassList(list)])));
  }
  const hash = password === undefined ? null : await hashTeacherPassword(password);
  const version = randomUUID();
  const schoolIds = [...new Set([primary, ...(additional || [])].filter(Boolean))];
  const schools = await findSchoolsByIds(sql, schoolIds);
  if (schools.length !== schoolIds.length) return json(response, 400, { error: 'SCHOOL_NOT_FOUND' });
  for (const school of schools) {
    const schoolClasses = school.id === primary ? classes : additionalSchoolClasses?.[school.id] || [];
    if (creating && !classesMatchSchool(school, schoolClasses)) {
      return json(response, 400, { error: 'INVALID_CLASS_LEVEL' });
    }
  }
  if (creating) {
    const [account] = await sql`INSERT INTO teacher_accounts (username, subject, classes, password_hash, session_version, can_edit_students, display_name, school_id, additional_school_ids, additional_school_classes)
      VALUES (${username}, ${subject}, ${classList}::jsonb, ${hash}, ${version}, ${canEditStudents ?? false}, ${trimmedName || null}, ${schoolId || DEFAULT_SCHOOL_ID}, ${additional || []}::text[], ${classMap || '{}'}::jsonb)
      ON CONFLICT (username) DO NOTHING RETURNING username`;
    if (!account) return json(response, 409, { error: 'TEACHER_ACCOUNT_EXISTS' });
    return json(response, 201, { ok: true });
  }
  const [account] = await sql`UPDATE teacher_accounts
    SET subject = ${subject}, classes = ${classList}::jsonb, active = ${active},
      password_hash = COALESCE(${hash}, password_hash), session_version = ${version},
      can_edit_students = COALESCE(${canEditStudents ?? null}, can_edit_students),
      school_id = COALESCE(${schoolId ?? null}, school_id),
      additional_school_ids = array_remove(COALESCE(${additional}::text[], additional_school_ids), COALESCE(${schoolId ?? null}, school_id)),
      additional_school_classes = COALESCE((
        SELECT jsonb_object_agg(key, value)
        FROM jsonb_each(COALESCE(${classMap}::jsonb, additional_school_classes))
        WHERE key = ANY(COALESCE(${additional}::text[], additional_school_ids)) AND key <> COALESCE(${schoolId ?? null}, school_id)
      ), '{}'::jsonb),
      display_name = CASE WHEN ${displayName !== undefined} THEN ${trimmedName || null} ELSE display_name END
    WHERE username = ${username} RETURNING username`;
  if (!account) return json(response, 404, { error: 'TEACHER_ACCOUNT_NOT_FOUND' });
  return json(response, 200, { ok: true });
}
