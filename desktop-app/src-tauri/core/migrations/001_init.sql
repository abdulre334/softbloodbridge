-- SoftBloodBridge database, version 1. Times are UTC text (2026-01-31T08:00:00.000Z), so they sort and compare correctly.

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT,
  user_id TEXT,
  user_email TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  details JSON,
  ip TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);

CREATE TABLE blood_banks (
  organization_id TEXT PRIMARY KEY NOT NULL,
  license_no TEXT,
  opening_hours TEXT,
  accepts_walk_ins BOOLEAN DEFAULT true NOT NULL CHECK (accepts_walk_ins IN (0, 1)),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE blood_components (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  default_shelf_life_days INTEGER NOT NULL
);

CREATE TABLE blood_groups (
  code TEXT PRIMARY KEY NOT NULL,
  abo TEXT NOT NULL,
  rh TEXT NOT NULL
);

CREATE TABLE blood_requests (
  id TEXT PRIMARY KEY NOT NULL,
  request_no TEXT NOT NULL,
  requester_org_id TEXT,
  fulfiller_org_id TEXT,
  patient_id TEXT,
  patient_reference TEXT NOT NULL,
  hospital_name TEXT NOT NULL,
  department_id TEXT,
  priority TEXT NOT NULL,
  required_by TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  location TEXT,
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  notes TEXT,
  status TEXT DEFAULT 'PENDING' NOT NULL,
  verification_status TEXT DEFAULT 'UNVERIFIED' NOT NULL,
  verified_by TEXT,
  public_visible BOOLEAN DEFAULT false NOT NULL CHECK (public_visible IN (0, 1)),
  created_by TEXT NOT NULL,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  UNIQUE(request_no),
  CHECK (priority in ('ROUTINE','URGENT','EMERGENCY')),
  CHECK (status in ('PENDING','UNDER_REVIEW','APPROVED','PARTIALLY_FULFILLED','FULFILLED','REJECTED','CANCELLED')),
  CHECK (verification_status in ('UNVERIFIED','VERIFIED','REJECTED')),
  CHECK (not public_visible or verification_status = 'VERIFIED'),
  FOREIGN KEY (requester_org_id) REFERENCES organizations(id),
  FOREIGN KEY (fulfiller_org_id) REFERENCES organizations(id),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by) REFERENCES users(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE blood_units (
  id TEXT PRIMARY KEY NOT NULL,
  unit_no TEXT NOT NULL,
  donation_id TEXT NOT NULL,
  parent_unit_id TEXT,
  origin_organization_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  blood_group TEXT NOT NULL,
  component TEXT NOT NULL,
  volume_ml INTEGER NOT NULL,
  collected_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT DEFAULT 'QUARANTINED' NOT NULL,
  storage_location TEXT,
  department_id TEXT,
  released_by TEXT,
  released_at TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  UNIQUE(unit_no),
  CHECK (status in ('QUARANTINED','AVAILABLE','RESERVED','IN_TRANSIT','ISSUED','DISCARDED','EXPIRED','PROCESSED')),
  CHECK (status not in ('AVAILABLE','RESERVED','IN_TRANSIT','ISSUED') or released_at is not null),
  CHECK (expires_at > collected_at),
  CHECK (volume_ml > 0),
  FOREIGN KEY (donation_id) REFERENCES donations(id),
  FOREIGN KEY (origin_organization_id) REFERENCES organizations(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (blood_group) REFERENCES blood_groups(code),
  FOREIGN KEY (component) REFERENCES blood_components(code),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (released_by) REFERENCES users(id),
  FOREIGN KEY (parent_unit_id) REFERENCES blood_units(id)
);

CREATE TABLE contact_messages (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  handled_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);

CREATE TABLE departments (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  active BOOLEAN DEFAULT true NOT NULL CHECK (active IN (0, 1)),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE donations (
  id TEXT PRIMARY KEY NOT NULL,
  donation_no TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  donor_id TEXT,
  external_source TEXT,
  screening_id TEXT,
  blood_group TEXT NOT NULL,
  collected_at TEXT NOT NULL,
  volume_ml INTEGER NOT NULL,
  testing_status TEXT DEFAULT 'PENDING' NOT NULL,
  lab_organization_id TEXT,
  collected_by TEXT,
  notes TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  UNIQUE(donation_no),
  CHECK (testing_status in ('PENDING','IN_PROGRESS','PASSED','FAILED')),
  CHECK (donor_id is not null or external_source is not null),
  CHECK (volume_ml between 50 and 1000),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (donor_id) REFERENCES donors(id),
  FOREIGN KEY (screening_id) REFERENCES donor_screenings(id),
  FOREIGN KEY (blood_group) REFERENCES blood_groups(code),
  FOREIGN KEY (lab_organization_id) REFERENCES organizations(id),
  FOREIGN KEY (collected_by) REFERENCES users(id)
);

CREATE TABLE donor_consents (
  donor_id TEXT NOT NULL,
  type TEXT NOT NULL,
  granted BOOLEAN NOT NULL CHECK (granted IN (0, 1)),
  recorded_by TEXT,
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  PRIMARY KEY(donor_id,type),
  FOREIGN KEY (donor_id) REFERENCES donors(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE donor_contact_requests (
  id TEXT PRIMARY KEY NOT NULL,
  donor_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT DEFAULT 'PENDING' NOT NULL,
  responded_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (status in ('PENDING','ACCEPTED','DECLINED')),
  FOREIGN KEY (donor_id) REFERENCES donors(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (requested_by) REFERENCES users(id)
);

CREATE TABLE donor_organizations (
  donor_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  PRIMARY KEY(donor_id,organization_id),
  FOREIGN KEY (donor_id) REFERENCES donors(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE donor_screenings (
  id TEXT PRIMARY KEY NOT NULL,
  donor_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  decision TEXT NOT NULL,
  hemoglobin REAL,
  weight_kg REAL,
  systolic INTEGER,
  diastolic INTEGER,
  pulse INTEGER,
  temperature_c REAL,
  deferred_until TEXT,
  notes TEXT,
  reviewed_by TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (decision in ('CLEARED','DEFERRED')),
  FOREIGN KEY (donor_id) REFERENCES donors(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id)
);

CREATE TABLE donors (
  id TEXT PRIMARY KEY NOT NULL,
  donor_no TEXT NOT NULL,
  user_id TEXT,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  address TEXT,
  area TEXT,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  date_of_birth TEXT,
  sex TEXT,
  blood_group TEXT,
  group_confirmed BOOLEAN DEFAULT false NOT NULL CHECK (group_confirmed IN (0, 1)),
  availability TEXT DEFAULT 'AVAILABLE' NOT NULL,
  verification_status TEXT DEFAULT 'UNVERIFIED' NOT NULL,
  verified_by_org_id TEXT,
  eligibility_status TEXT DEFAULT 'NOT_REVIEWED' NOT NULL,
  deferred_until TEXT,
  last_donation_at TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  UNIQUE(donor_no),
  UNIQUE(user_id),
  CHECK (availability in ('AVAILABLE','UNAVAILABLE')),
  CHECK (verification_status in ('UNVERIFIED','VERIFIED','REJECTED')),
  CHECK (eligibility_status in ('NOT_REVIEWED','CLEARED','DEFERRED')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (blood_group) REFERENCES blood_groups(code),
  FOREIGN KEY (verified_by_org_id) REFERENCES organizations(id)
);

CREATE TABLE files (
  id TEXT PRIMARY KEY NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);

CREATE TABLE hospitals (
  organization_id TEXT PRIMARY KEY NOT NULL,
  bed_count INTEGER,
  emergency_department BOOLEAN DEFAULT false NOT NULL CHECK (emergency_department IN (0, 1)),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE inventory_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  request_id TEXT,
  transfer_id TEXT,
  performed_by TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  FOREIGN KEY (unit_id) REFERENCES blood_units(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (performed_by) REFERENCES users(id)
);

CREATE TABLE lab_tests (
  id TEXT PRIMARY KEY NOT NULL,
  donation_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  test_type TEXT NOT NULL,
  status TEXT DEFAULT 'ASSIGNED' NOT NULL,
  result TEXT,
  method TEXT,
  notes TEXT,
  assigned_to TEXT,
  performed_by TEXT,
  performed_at TEXT,
  verified_by TEXT,
  verified_at TEXT,
  superseded BOOLEAN DEFAULT false NOT NULL CHECK (superseded IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (status in ('ASSIGNED','RESULTED','VERIFIED')),
  CHECK ((status = 'ASSIGNED') = (result is null)),
  FOREIGN KEY (donation_id) REFERENCES donations(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (assigned_to) REFERENCES users(id),
  FOREIGN KEY (performed_by) REFERENCES users(id),
  FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  urgent BOOLEAN DEFAULT false NOT NULL CHECK (urgent IN (0, 1)),
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE one_time_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  user_id TEXT,
  email TEXT NOT NULL,
  organization_id TEXT,
  role_code TEXT,
  department_id TEXT,
  created_by TEXT,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (purpose in ('RESET','VERIFY','INVITE')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (role_code) REFERENCES roles(code),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE organization_settings (
  organization_id TEXT PRIMARY KEY NOT NULL,
  timezone TEXT DEFAULT 'UTC' NOT NULL,
  date_format TEXT DEFAULT 'd MMM yyyy' NOT NULL,
  language TEXT DEFAULT 'en' NOT NULL,
  volume_unit TEXT DEFAULT 'mL' NOT NULL,
  temperature_unit TEXT DEFAULT 'C' NOT NULL,
  hemoglobin_unit TEXT DEFAULT 'g/dL' NOT NULL,
  low_stock_threshold INTEGER DEFAULT 5 NOT NULL,
  expiry_warning_days INTEGER DEFAULT 7 NOT NULL,
  reservation_hours INTEGER DEFAULT 48 NOT NULL,
  donation_interval_days INTEGER DEFAULT 90 NOT NULL,
  require_second_verifier BOOLEAN DEFAULT true NOT NULL CHECK (require_second_verifier IN (0, 1)),
  require_crossmatch BOOLEAN DEFAULT true NOT NULL CHECK (require_crossmatch IN (0, 1)),
  required_tests JSON DEFAULT '["ABO_RH","HIV","HBSAG","HCV","SYPHILIS"]' NOT NULL,
  shelf_life_days JSON DEFAULT '{"WHOLE_BLOOD":35,"RED_CELLS":42,"PLASMA":365,"PLATELETS":5}' NOT NULL,
  CHECK (low_stock_threshold >= 0 and expiry_warning_days > 0 and reservation_hours > 0 and donation_interval_days >= 0),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE organizations (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  registration_no TEXT,
  status TEXT DEFAULT 'PENDING' NOT NULL,
  description TEXT,
  logo_file_id TEXT,
  address TEXT,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  phone TEXT,
  email TEXT,
  website TEXT,
  public_listing BOOLEAN DEFAULT true NOT NULL CHECK (public_listing IN (0, 1)),
  public_stock BOOLEAN DEFAULT true NOT NULL CHECK (public_stock IN (0, 1)),
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (type in ('HOSPITAL','BLOOD_BANK','LABORATORY','NGO')),
  CHECK (status in ('PENDING','ACTIVE','SUSPENDED')),
  FOREIGN KEY (logo_file_id) REFERENCES files(id) ON DELETE SET NULL
);

CREATE TABLE patients (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  full_name TEXT NOT NULL,
  date_of_birth TEXT,
  sex TEXT,
  blood_group TEXT,
  phone TEXT,
  notes TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (blood_group) REFERENCES blood_groups(code)
);

CREATE TABLE permissions (
  code TEXT PRIMARY KEY NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE request_items (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,
  blood_group TEXT NOT NULL,
  component TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  fulfilled_quantity INTEGER DEFAULT 0 NOT NULL,
  CHECK (quantity > 0 and fulfilled_quantity between 0 and quantity),
  FOREIGN KEY (request_id) REFERENCES blood_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (blood_group) REFERENCES blood_groups(code),
  FOREIGN KEY (component) REFERENCES blood_components(code)
);

CREATE TABLE request_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  changed_by TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  FOREIGN KEY (request_id) REFERENCES blood_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES users(id)
);

CREATE TABLE reservations (
  id TEXT PRIMARY KEY NOT NULL,
  unit_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_item_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  status TEXT DEFAULT 'ACTIVE' NOT NULL,
  crossmatch_result TEXT,
  crossmatch_reference TEXT,
  crossmatch_by TEXT,
  crossmatch_at TEXT,
  authorized_by TEXT,
  issued_to TEXT,
  reserved_by TEXT,
  expires_at TEXT NOT NULL,
  closed_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (status in ('ACTIVE','RELEASED','ISSUED')),
  FOREIGN KEY (unit_id) REFERENCES blood_units(id),
  FOREIGN KEY (request_id) REFERENCES blood_requests(id),
  FOREIGN KEY (request_item_id) REFERENCES request_items(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (crossmatch_by) REFERENCES users(id),
  FOREIGN KEY (reserved_by) REFERENCES users(id)
);

CREATE TABLE role_permissions (
  role_code TEXT NOT NULL,
  permission_code TEXT NOT NULL,
  PRIMARY KEY(role_code,permission_code),
  FOREIGN KEY (role_code) REFERENCES roles(code) ON DELETE CASCADE,
  FOREIGN KEY (permission_code) REFERENCES permissions(code) ON DELETE CASCADE
);

CREATE TABLE roles (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  last_seen_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE staff (
  user_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  department_id TEXT,
  job_title TEXT,
  professional_license TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
);

CREATE TABLE system_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value JSON NOT NULL
);

CREATE TABLE transfer_items (
  transfer_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  accepted BOOLEAN CHECK (accepted IN (0, 1)),
  note TEXT,
  PRIMARY KEY(transfer_id,unit_id),
  FOREIGN KEY (transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,
  FOREIGN KEY (unit_id) REFERENCES blood_units(id)
);

CREATE TABLE transfers (
  id TEXT PRIMARY KEY NOT NULL,
  transfer_no TEXT NOT NULL,
  from_org_id TEXT NOT NULL,
  to_org_id TEXT NOT NULL,
  request_id TEXT,
  status TEXT DEFAULT 'DISPATCHED' NOT NULL,
  courier TEXT,
  dispatch_temperature_c REAL,
  receive_temperature_c REAL,
  notes TEXT,
  dispatched_by TEXT NOT NULL,
  dispatched_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  received_by TEXT,
  received_at TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  UNIQUE(transfer_no),
  CHECK (status in ('DISPATCHED','RECEIVED','CANCELLED')),
  CHECK (from_org_id <> to_org_id),
  FOREIGN KEY (from_org_id) REFERENCES organizations(id),
  FOREIGN KEY (to_org_id) REFERENCES organizations(id),
  FOREIGN KEY (request_id) REFERENCES blood_requests(id),
  FOREIGN KEY (dispatched_by) REFERENCES users(id),
  FOREIGN KEY (received_by) REFERENCES users(id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role_code TEXT NOT NULL,
  organization_id TEXT,
  status TEXT DEFAULT 'ACTIVE' NOT NULL,
  language TEXT,
  verified_at TEXT,
  email_notifications BOOLEAN DEFAULT true NOT NULL CHECK (email_notifications IN (0, 1)),
  failed_logins INTEGER DEFAULT 0 NOT NULL,
  locked_until TEXT,
  last_login_at TEXT,
  is_demo BOOLEAN DEFAULT false NOT NULL CHECK (is_demo IN (0, 1)),
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CHECK (status in ('ACTIVE','SUSPENDED')),
  CHECK ((role_code in ('SUPER_ADMIN','DONOR','PATIENT')) = (organization_id is null)),
  FOREIGN KEY (role_code) REFERENCES roles(code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE INDEX audit_org_idx ON audit_logs (organization_id,created_at);

CREATE INDEX audit_created_idx ON audit_logs (created_at);

CREATE INDEX request_requester_idx ON blood_requests (requester_org_id,status);

CREATE INDEX request_fulfiller_idx ON blood_requests (fulfiller_org_id,status);

CREATE INDEX request_created_idx ON blood_requests (created_at);

CREATE INDEX request_creator_idx ON blood_requests (created_by);

CREATE INDEX unit_stock_idx ON blood_units (organization_id,status,blood_group,component,expires_at);

CREATE INDEX unit_donation_idx ON blood_units (donation_id);

CREATE INDEX unit_expiry_idx ON blood_units (expires_at) WHERE status in ('QUARANTINED','AVAILABLE','RESERVED');

CREATE UNIQUE INDEX department_name_uq ON departments (organization_id,lower(name));

CREATE INDEX donation_org_date_idx ON donations (organization_id,collected_at);

CREATE INDEX donation_donor_idx ON donations (donor_id);

CREATE INDEX donation_lab_idx ON donations (lab_organization_id,testing_status);

CREATE UNIQUE INDEX contact_pending_uq ON donor_contact_requests (donor_id,organization_id) WHERE status = 'PENDING';

CREATE INDEX donor_org_idx ON donor_organizations (organization_id);

CREATE INDEX screening_donor_idx ON donor_screenings (donor_id,created_at);

CREATE INDEX donor_search_idx ON donors (blood_group,country,city,availability);

CREATE INDEX donor_name_idx ON donors (lower(full_name));

CREATE INDEX inv_tx_unit_idx ON inventory_transactions (unit_id,id);

CREATE INDEX inv_tx_org_idx ON inventory_transactions (organization_id,created_at);

CREATE UNIQUE INDEX lab_current_uq ON lab_tests (donation_id,test_type) WHERE not superseded;

CREATE INDEX lab_org_status_idx ON lab_tests (organization_id,status);

CREATE INDEX notification_user_idx ON notifications (user_id,created_at);

CREATE INDEX notification_unread_idx ON notifications (user_id) WHERE read_at is null;

CREATE UNIQUE INDEX notification_dedupe_uq ON notifications (user_id,dedupe_key);

CREATE INDEX token_org_idx ON one_time_tokens (organization_id);

CREATE INDEX org_type_status_idx ON organizations (type,status);

CREATE INDEX org_place_idx ON organizations (country,city);

CREATE UNIQUE INDEX patient_ref_uq ON patients (organization_id,reference);

CREATE INDEX item_request_idx ON request_items (request_id);

CREATE INDEX request_history_idx ON request_status_history (request_id,id);

CREATE UNIQUE INDEX reservation_active_uq ON reservations (unit_id) WHERE status = 'ACTIVE';

CREATE INDEX reservation_request_idx ON reservations (request_id,status);

CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE INDEX staff_org_idx ON staff (organization_id);

CREATE INDEX transfer_item_unit_idx ON transfer_items (unit_id);

CREATE INDEX transfer_from_idx ON transfers (from_org_id,status);

CREATE INDEX transfer_to_idx ON transfers (to_org_id,status);

CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE INDEX users_org_idx ON users (organization_id);

CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
INSERT INTO counters (name) VALUES ('donor'), ('donation'), ('unit'), ('request'), ('transfer');

-- History can only be added to, even by the application itself.

CREATE TRIGGER inventory_transactions_no_update BEFORE UPDATE ON inventory_transactions BEGIN SELECT RAISE(ABORT, 'inventory_transactions is append-only'); END;

CREATE TRIGGER inventory_transactions_no_delete BEFORE DELETE ON inventory_transactions BEGIN SELECT RAISE(ABORT, 'inventory_transactions is append-only'); END;

CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;

CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
