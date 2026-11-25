import { normalizeIncidentRole } from './incident_roles.ts';

Deno.test('normalizes the Spanish technician role label', () => {
  if (normalizeIncidentRole('Técnico') !== 'TECNICO') {
    throw new Error('Técnico must be normalized to TECNICO.');
  }
});

Deno.test('normalizes role codes with whitespace and mixed casing', () => {
  if (normalizeIncidentRole('  tecnico ') !== 'TECNICO') {
    throw new Error('Role codes must be normalized before validation.');
  }
});
