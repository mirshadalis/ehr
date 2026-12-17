import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canAccess,
  homeFor,
  isDemoRole,
  matchPortalRoute,
} from '../lib/ehr/route-access.ts';
import {
  MAX_CLINICAL_FILE_BYTES,
  validateClinicalFile,
  validateClinicalFileBytes,
} from '../lib/ehr/file-validation.ts';
import {
  buildLogsCsv,
  filterAndProjectLogs,
  normalizeTag,
} from '../lib/ehr/activity-logs.ts';

test('portal route matching and RBAC access rules enforce strict role boundaries', () => {
  assert.equal(matchPortalRoute('/'), null);
  assert.equal(matchPortalRoute('/login'), null);
  assert.equal(matchPortalRoute('/status'), null);
  assert.equal(matchPortalRoute('/api/health'), null);
  assert.equal(matchPortalRoute('/doctor/analytics'), '/doctor');
  assert.equal(matchPortalRoute('/patient/0x1234'), '/patient');
  assert.equal(matchPortalRoute('/records/abc'), '/records');

  // PATIENT
  assert.equal(canAccess('PATIENT', '/dashboard'), true);
  assert.equal(canAccess('PATIENT', '/records'), true);
  assert.equal(canAccess('PATIENT', '/access'), true);
  assert.equal(canAccess('PATIENT', '/vitals'), true);
  assert.equal(canAccess('PATIENT', '/doctors'), true);
  assert.equal(canAccess('PATIENT', '/appointments'), true);
  assert.equal(canAccess('PATIENT', '/profile'), true);
  assert.equal(canAccess('PATIENT', '/logs'), true);
  assert.equal(canAccess('PATIENT', '/doctor'), false);
  assert.equal(canAccess('PATIENT', '/doctor/analytics'), false);
  assert.equal(canAccess('PATIENT', '/patient'), false);
  assert.equal(canAccess('PATIENT', '/admin'), false);
  assert.equal(canAccess('PATIENT', '/roles'), false);
  assert.equal(canAccess('PATIENT', '/status'), true);

  // DOCTOR
  assert.equal(canAccess('DOCTOR', '/dashboard'), true);
  assert.equal(canAccess('DOCTOR', '/appointments'), true);
  assert.equal(canAccess('DOCTOR', '/doctor'), true);
  assert.equal(canAccess('DOCTOR', '/doctor/analytics'), true);
  assert.equal(canAccess('DOCTOR', '/patient'), true);
  assert.equal(canAccess('DOCTOR', '/profile'), true);
  assert.equal(canAccess('DOCTOR', '/logs'), true);
  assert.equal(canAccess('DOCTOR', '/records'), false);
  assert.equal(canAccess('DOCTOR', '/access'), false);
  assert.equal(canAccess('DOCTOR', '/vitals'), false);
  assert.equal(canAccess('DOCTOR', '/doctors'), false);
  assert.equal(canAccess('DOCTOR', '/admin'), false);
  assert.equal(canAccess('DOCTOR', '/roles'), false);
  assert.equal(canAccess('DOCTOR', '/status'), true);

  // ADMIN
  assert.equal(canAccess('ADMIN', '/admin'), true);
  assert.equal(canAccess('ADMIN', '/roles'), true);
  assert.equal(canAccess('ADMIN', '/appointments'), true);
  assert.equal(canAccess('ADMIN', '/status'), true);
  assert.equal(canAccess('ADMIN', '/profile'), true);
  assert.equal(canAccess('ADMIN', '/logs'), true);
  assert.equal(canAccess('ADMIN', '/dashboard'), false);
  assert.equal(canAccess('ADMIN', '/records'), false);
  assert.equal(canAccess('ADMIN', '/doctor'), false);

  // PENDING
  assert.equal(canAccess('PENDING', '/dashboard'), true);
  assert.equal(canAccess('PENDING', '/profile'), true);
  assert.equal(canAccess('PENDING', '/logs'), true);
  assert.equal(canAccess('PENDING', '/records'), false);
  assert.equal(canAccess('PENDING', '/doctor'), false);
  assert.equal(canAccess('PENDING', '/admin'), false);
  assert.equal(canAccess('PENDING', '/roles'), false);
  assert.equal(canAccess('PENDING', '/appointments'), false);

  // Home + demo role guards
  assert.equal(homeFor('ADMIN'), '/admin');
  assert.equal(homeFor('PATIENT'), '/dashboard');
  assert.equal(homeFor('DOCTOR'), '/dashboard');
  assert.equal(homeFor('PENDING'), '/dashboard');

  assert.equal(isDemoRole('PATIENT'), true);
  assert.equal(isDemoRole('DOCTOR'), true);
  assert.equal(isDemoRole('ADMIN'), true);
  assert.equal(isDemoRole('PENDING'), false);
  assert.equal(isDemoRole(''), false);
  assert.equal(isDemoRole(undefined), false);
  assert.equal(isDemoRole(null), false);
});

test('clinical file validation accepts safe documents and rejects disguised payloads', async () => {
  const validPdf = new File(['%PDF-1.4 sample lab report'], 'labs.pdf', { type: 'application/pdf' });
  const validJson = new File(['{"sample":true}'], 'vitals.json', { type: 'application/json' });
  const validDicom = new File([new Uint8Array([0, 0, 0, 0, 68, 73, 67, 77])], 'scan.dcm', {
    type: 'application/octet-stream',
  });
  const validCsv = new File(['date,steps\n2026-01-01,8000\n'], 'metrics.csv', {
    type: 'application/vnd.ms-excel',
  });

  assert.deepEqual(await validateClinicalFileBytes(validPdf), { valid: true });
  assert.deepEqual(await validateClinicalFileBytes(validJson), { valid: true });
  assert.deepEqual(await validateClinicalFileBytes(validDicom), { valid: true });
  assert.deepEqual(await validateClinicalFileBytes(validCsv), { valid: true });

  // Blocked extensions and unknown formats
  for (const name of ['payload.exe', 'page.html', 'vector.svg', 'script.js', 'bundle.zip', 'notes.docx']) {
    const f = new File(['hello'], name, { type: 'application/octet-stream' });
    assert.equal(validateClinicalFile(f).valid, false, `expected ${name} to be rejected`);
  }

  // Mismatched MIME
  const excelPdf = new File(['%PDF-1.4'], 'bad.pdf', { type: 'application/vnd.ms-excel' });
  assert.equal(validateClinicalFile(excelPdf).valid, false);
  const htmlTxt = new File(['hello'], 'bad.txt', { type: 'text/html' });
  assert.equal(validateClinicalFile(htmlTxt).valid, false);

  // Empty and oversized files
  const emptyFile = new File([], 'empty.txt', { type: 'text/plain' });
  assert.equal(validateClinicalFile(emptyFile).valid, false);

  const oversized = new File([new Uint8Array(MAX_CLINICAL_FILE_BYTES + 1)], 'huge.pdf', {
    type: 'application/pdf',
  });
  assert.equal(validateClinicalFile(oversized).valid, false);

  // Disguised magic bytes & active markup under allowed extensions
  const mzPdf = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], 'disguised.pdf', {
    type: 'application/pdf',
  });
  assert.equal((await validateClinicalFileBytes(mzPdf)).valid, false);

  const elfDicom = new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46])], 'disguised.dcm', {
    type: 'application/octet-stream',
  });
  assert.equal((await validateClinicalFileBytes(elfDicom)).valid, false);

  const zipTxt = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'disguised.txt', {
    type: 'text/plain',
  });
  assert.equal((await validateClinicalFileBytes(zipTxt)).valid, false);

  const shebangTxt = new File(['#!/bin/sh\necho hi'], 'disguised.txt', { type: 'text/plain' });
  assert.equal((await validateClinicalFileBytes(shebangTxt)).valid, false);

  const htmlDisguised = new File(['  <!DOCTYPE html><script>alert(1)</script>'], 'notes.txt', {
    type: 'text/plain',
  });
  assert.equal((await validateClinicalFileBytes(htmlDisguised)).valid, false);

  const svgXml = new File(['<?xml version="1.0"?><svg onload="alert(1)"/>'], 'chart.xml', {
    type: 'application/xml',
  });
  assert.equal((await validateClinicalFileBytes(svgXml)).valid, false);
});

test('activity logs enforce role scoping, ADMIN PHI redaction, and CSV formula neutralization', () => {
  const patientA = '0x1111111111111111111111111111111111111111';
  const patientB = '0x4444444444444444444444444444444444444444';
  const doctorA = '0x2222222222222222222222222222222222222222';
  const doctorB = '0x5555555555555555555555555555555555555555';
  const admin = '0x3333333333333333333333333333333333333333';

  const entries = [
    {
      id: 'log-1',
      timestamp: '2026-12-16T10:00:00.000Z',
      roleScope: 'PATIENT',
      category: 'records',
      severity: 'success',
      action: 'RecordAnchored',
      title: 'Uploaded MRI for Alice Secret',
      adminRedactedTitle: 'Encrypted clinical record anchored',
      detail: '=HYPERLINK("http://evil.example","Alice Secret MRI")',
      adminRedactedDetail: 'PHI redacted — ciphertext anchored on Base Sepolia.',
      actorWallet: patientA,
      actorLabel: 'Alice Secret',
      tags: ['audit-ready'],
    },
    {
      id: 'log-2',
      timestamp: '2026-12-16T10:05:00.000Z',
      roleScope: 'PATIENT',
      category: 'access',
      severity: 'info',
      action: 'AccessGranted',
      title: 'Granted access to Dr. Vasquez',
      adminRedactedTitle: 'Patient access grant emitted',
      detail: '+CMD|calc',
      adminRedactedDetail: 'On-chain access grant updated.',
      actorWallet: patientA,
      actorLabel: 'Alice Secret',
      targetWallet: doctorA,
      targetLabel: 'Dr. Vasquez',
      tags: [],
    },
    {
      id: 'log-3',
      timestamp: '2026-12-16T10:10:00.000Z',
      roleScope: 'DOCTOR',
      category: 'records',
      severity: 'info',
      action: 'RecordAdded',
      title: 'Added consultation note for Alice Secret',
      adminRedactedTitle: 'Doctor record anchored',
      detail: 'Normal vitals noted.',
      adminRedactedDetail: 'Doctor anchored encrypted note.',
      actorWallet: doctorA,
      actorLabel: 'Dr. Vasquez',
      targetWallet: patientA,
      targetLabel: 'Alice Secret',
      tags: ['reviewed'],
    },
    {
      id: 'log-4',
      timestamp: '2026-12-16T10:15:00.000Z',
      roleScope: 'PATIENT',
      category: 'records',
      severity: 'info',
      action: 'RecordAnchored',
      title: 'Uploaded labs for Bob Other',
      adminRedactedTitle: 'Encrypted clinical record anchored',
      detail: 'Bob private labs',
      adminRedactedDetail: 'PHI redacted.',
      actorWallet: patientB,
      actorLabel: 'Bob Other',
      tags: [],
    },
    {
      id: 'log-5',
      timestamp: '2026-12-16T10:20:00.000Z',
      roleScope: 'ADMIN',
      category: 'governance',
      severity: 'warning',
      action: 'DoctorVerified',
      title: 'Verified Dr. Vasquez',
      adminRedactedTitle: 'Doctor verified',
      detail: '@SUM(1,2) governance event',
      adminRedactedDetail: 'Doctor verified on EHRRegistry.',
      actorWallet: admin,
      actorLabel: 'Registry Admin',
      targetWallet: doctorA,
      targetLabel: 'Dr. Vasquez',
      tags: ['compliance'],
    },
  ];

  // PATIENT A sees own events + doctor events targeting patientA, never patientB or admin
  const patientView = filterAndProjectLogs(entries, 'PATIENT', patientA, { 'log-1': ['flagged'] });
  assert.deepEqual(
    patientView.map((l) => l.id),
    ['log-1', 'log-2', 'log-3'],
  );
  assert.equal(patientView[0].phiRedacted, false);
  assert.deepEqual(patientView[0].tags, ['flagged']);

  // DOCTOR A sees own events + patient access/appointment grants targeting doctorA, never patient records or admin
  const doctorView = filterAndProjectLogs(entries, 'DOCTOR', doctorA);
  assert.deepEqual(
    doctorView.map((l) => l.id),
    ['log-2', 'log-3'],
  );
  assert.equal(filterAndProjectLogs(entries, 'DOCTOR', doctorB).length, 0);

  // ADMIN sees every entry with strict PHI redaction (no patient names anywhere)
  const adminView = filterAndProjectLogs(entries, 'ADMIN', admin);
  assert.equal(adminView.length, 5);
  assert.ok(adminView.every((l) => l.phiRedacted === true));
  const serializedAdmin = JSON.stringify(adminView);
  assert.equal(serializedAdmin.includes('Alice Secret'), false);
  assert.equal(serializedAdmin.includes('Bob Other'), false);
  assert.ok(adminView[0].actorDisplay.startsWith('Patient (0x1111'));
  assert.ok(adminView[2].targetDisplay?.startsWith('Patient (0x1111'));

  // PENDING sees only own wallet events
  assert.deepEqual(
    filterAndProjectLogs(entries, 'PENDING', patientB).map((l) => l.id),
    ['log-4'],
  );

  // CSV formula injection neutralization (CWE-1236)
  const csv = buildLogsCsv(patientView);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil.example"",""Alice Secret MRI"")"`));
  assert.ok(csv.includes(`'+CMD|calc`));

  // Tag normalization
  assert.equal(normalizeTag('  Urgent!! Case #1  '), 'urgent-case-1');
  assert.equal(normalizeTag('a'.repeat(40)).length, 28);
});
