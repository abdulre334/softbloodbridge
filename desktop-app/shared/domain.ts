/** Domain vocabulary shared by the API and the web client. */

export const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const COMPONENTS = ['WHOLE_BLOOD', 'RED_CELLS', 'PLASMA', 'PLATELETS'] as const;
export type Component = (typeof COMPONENTS)[number];

/** Default shelf life in days. Each organization can override these in its settings. */
export const DEFAULT_SHELF_LIFE: Record<Component, number> = {
  WHOLE_BLOOD: 35,
  RED_CELLS: 42,
  PLASMA: 365,
  PLATELETS: 5,
};

export const UNIT_STATUSES = [
  'QUARANTINED', 'AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'ISSUED', 'DISCARDED', 'EXPIRED', 'PROCESSED',
] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const TESTING_STATUSES = ['PENDING', 'IN_PROGRESS', 'PASSED', 'FAILED'] as const;

export const TEST_TYPES = ['ABO_RH', 'HIV', 'HBSAG', 'HCV', 'SYPHILIS', 'MALARIA'] as const;
export type TestType = (typeof TEST_TYPES)[number];

export const REQUEST_STATUSES = [
  'PENDING', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'REJECTED', 'CANCELLED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PRIORITIES = ['ROUTINE', 'URGENT', 'EMERGENCY'] as const;

export const ORG_TYPES = ['HOSPITAL', 'BLOOD_BANK', 'LABORATORY', 'NGO'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

export const CONSENT_TYPES = [
  'DATA_PROCESSING', 'SEARCH_LISTING', 'SHARE_PHONE', 'SHARE_EMAIL', 'DONATION_REMINDERS',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const AVAILABILITY = ['AVAILABLE', 'UNAVAILABLE'] as const;

export const DATE_FORMATS = ['d MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'] as const;
export const LANGUAGES = { en: 'English', ur: 'اردو', es: 'Español' } as const;

export const ROLES = {
  SUPER_ADMIN: 'Super administrator',
  HOSPITAL_ADMIN: 'Hospital administrator',
  BLOOD_BANK_ADMIN: 'Blood bank administrator',
  ORG_ADMIN: 'Organization administrator',
  BLOOD_BANK_MANAGER: 'Blood bank manager',
  DOCTOR: 'Doctor',
  MEDICAL_STAFF: 'Medical staff',
  LAB_TECHNICIAN: 'Laboratory technician',
  RECEPTIONIST: 'Receptionist',
  DONOR: 'Registered blood donor',
  PATIENT: 'Patient',
} as const;
export type RoleCode = keyof typeof ROLES;

/** Roles that belong to an organization (everyone except the platform admin, donors and patients). */
export const STAFF_ROLES: RoleCode[] = [
  'HOSPITAL_ADMIN', 'BLOOD_BANK_ADMIN', 'ORG_ADMIN', 'BLOOD_BANK_MANAGER',
  'DOCTOR', 'MEDICAL_STAFF', 'LAB_TECHNICIAN', 'RECEPTIONIST',
];

export const ADMIN_ROLE_FOR_ORG: Record<OrgType, RoleCode> = {
  HOSPITAL: 'HOSPITAL_ADMIN',
  BLOOD_BANK: 'BLOOD_BANK_ADMIN',
  LABORATORY: 'ORG_ADMIN',
  NGO: 'ORG_ADMIN',
};

/** Which staff roles each organization type can hand out. */
export function rolesForOrgType(type: OrgType): RoleCode[] {
  const common: RoleCode[] = ['MEDICAL_STAFF', 'LAB_TECHNICIAN', 'RECEPTIONIST'];
  if (type === 'HOSPITAL') return ['HOSPITAL_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', ...common];
  if (type === 'BLOOD_BANK') return ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', ...common];
  if (type === 'LABORATORY') return ['ORG_ADMIN', 'LAB_TECHNICIAN', 'RECEPTIONIST'];
  return ['ORG_ADMIN', 'MEDICAL_STAFF', 'RECEPTIONIST'];
}

export const PERMISSIONS = {
  'platform.organizations': 'Approve, suspend and manage organizations',
  'platform.users': 'Manage every user account',
  'platform.settings': 'Change platform settings',
  'platform.security': 'View platform audit log and edit role permissions',
  'platform.stats': 'View system-wide statistics',
  'platform.messages': 'Read messages sent through the contact page',
  'org.profile': 'Edit the organization profile, departments and settings',
  'org.staff': 'Invite and manage staff',
  'org.audit': 'View the organization audit log',
  'donors.view': 'View the organization’s donors',
  'donors.manage': 'Register and edit donors',
  'donors.review': 'Record screening and eligibility decisions',
  'donors.search': 'Search donors who agreed to be listed',
  'donations.record': 'Record blood collections',
  'inventory.view': 'View blood units and stock',
  'inventory.manage': 'Separate, move, quarantine and discard units',
  'inventory.release': 'Authorize clinical release of tested units',
  'inventory.issue': 'Record crossmatch and issue units',
  'lab.view': 'View laboratory records',
  'lab.record': 'Record laboratory results',
  'lab.verify': 'Verify laboratory results',
  'requests.view': 'View blood requests',
  'requests.create': 'Create blood requests',
  'requests.review': 'Review, approve and reject requests',
  'requests.allocate': 'Reserve units against requests',
  'transfers.view': 'View transfers',
  'transfers.manage': 'Dispatch and receive transfers',
  'patients.view': 'View patient records',
  'patients.manage': 'Create and edit patient records',
  'reports.view': 'View and export reports',
} as const;
export type Permission = keyof typeof PERMISSIONS;

const ORG_ADMIN_BASE: Permission[] = [
  'org.profile', 'org.staff', 'org.audit', 'donors.view', 'donors.manage', 'donors.search',
  'requests.view', 'requests.create', 'reports.view',
];

/** Defaults written to the database on first migration. A super administrator can change them later. */
export const DEFAULT_ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  SUPER_ADMIN: [
    'platform.organizations', 'platform.users', 'platform.settings', 'platform.security',
    'platform.stats', 'platform.messages',
  ],
  HOSPITAL_ADMIN: [
    ...ORG_ADMIN_BASE, 'inventory.view', 'inventory.manage', 'inventory.issue', 'requests.review',
    'requests.allocate', 'transfers.view', 'transfers.manage', 'patients.view', 'patients.manage', 'lab.view',
  ],
  BLOOD_BANK_ADMIN: [
    ...ORG_ADMIN_BASE, 'donations.record', 'inventory.view', 'inventory.manage', 'inventory.release',
    'inventory.issue', 'requests.review', 'requests.allocate', 'transfers.view', 'transfers.manage', 'lab.view',
  ],
  ORG_ADMIN: [...ORG_ADMIN_BASE, 'lab.view'],
  BLOOD_BANK_MANAGER: [
    'donors.view', 'donors.manage', 'donors.review', 'donors.search', 'donations.record', 'inventory.view',
    'inventory.manage', 'inventory.release', 'inventory.issue', 'lab.view', 'requests.view', 'requests.create',
    'requests.review', 'requests.allocate', 'transfers.view', 'transfers.manage', 'reports.view',
  ],
  DOCTOR: [
    'donors.view', 'donors.review', 'donors.search', 'inventory.view', 'inventory.release', 'inventory.issue',
    'lab.view', 'requests.view', 'requests.create', 'requests.review', 'patients.view', 'patients.manage',
    'transfers.view', 'reports.view',
  ],
  MEDICAL_STAFF: [
    'donors.view', 'donors.manage', 'donors.review', 'donors.search', 'donations.record', 'inventory.view',
    'inventory.issue', 'requests.view', 'requests.create', 'patients.view', 'transfers.view',
  ],
  LAB_TECHNICIAN: ['lab.view', 'lab.record', 'lab.verify', 'inventory.view'],
  RECEPTIONIST: ['donors.view', 'donors.manage', 'requests.view', 'requests.create', 'patients.view', 'patients.manage'],
  DONOR: [],
  PATIENT: [],
};

/**
 * ABO/Rh compatibility used only to SUGGEST units. It never approves a transfusion:
 * crossmatching and qualified medical review are always required.
 */
const RED_CELL_DONORS: Record<BloodGroup, BloodGroup[]> = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};
const PLASMA_DONOR_ABO: Record<string, string[]> = {
  O: ['O', 'A', 'B', 'AB'],
  A: ['A', 'AB'],
  B: ['B', 'AB'],
  AB: ['AB'],
};
export const aboOf = (g: BloodGroup) => g.replace(/[+-]/, '');
export const rhOf = (g: BloodGroup) => (g.endsWith('+') ? 'POSITIVE' : 'NEGATIVE');

/** Blood groups to consider for a recipient, identical group first. */
export function suggestedGroups(recipient: BloodGroup, component: Component): BloodGroup[] {
  // Whole blood carries both red cells and plasma, so only the same ABO group is suggested.
  const list =
    component === 'WHOLE_BLOOD'
      ? RED_CELL_DONORS[recipient].filter((g) => aboOf(g) === aboOf(recipient))
      : component === 'RED_CELLS'
        ? RED_CELL_DONORS[recipient]
        : BLOOD_GROUPS.filter((g) => PLASMA_DONOR_ABO[aboOf(recipient)]!.includes(aboOf(g)));
  return [recipient, ...list.filter((g) => g !== recipient)];
}

const ISO_COUNTRIES =
  'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW HK MO PR XK';
export const COUNTRY_CODES = ISO_COUNTRIES.split(' ');

const LABEL_OVERRIDES: Record<string, string> = {
  RED_CELLS: 'Red blood cells',
  ABO_RH: 'ABO/Rh typing',
  HIV: 'HIV',
  HBSAG: 'Hepatitis B (HBsAg)',
  HCV: 'Hepatitis C (HCV)',
  SEARCH_LISTING: 'Appear in donor search',
  SHARE_PHONE: 'Share phone number with verified organizations',
  SHARE_EMAIL: 'Share email with verified organizations',
  DONATION_REMINDERS: 'Receive donation reminders',
  DATA_PROCESSING: 'Store and process my donor record',
  LABORATORY: 'Diagnostic laboratory',
  NGO: 'NGO',
  ...ROLES,
};
/** Turns an enum value such as UNDER_REVIEW into "Under review". */
export function label(value: string | null | undefined): string {
  if (!value) return '';
  return LABEL_OVERRIDES[value] ?? (value.charAt(0) + value.slice(1).toLowerCase()).replaceAll('_', ' ');
}
