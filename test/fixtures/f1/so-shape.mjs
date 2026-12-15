// Checks a gx:ServiceOffering VC payload against so-shape.json (F1; reused by P9's tests).
// Returns a list of problems; [] means the payload has the shape.
import fs from 'node:fs';

export const SO_SHAPE = JSON.parse(fs.readFileSync(new URL('./so-shape.json', import.meta.url), 'utf8'));

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function checkValue(spec, value, at, fill, problems) {
  if (spec === 'string') {
    if (typeof value !== 'string' || !value.trim()) problems.push(`${at} must be a non-empty string`);
    return;
  }
  if (typeof spec === 'string') {
    const pattern = fill(spec);
    if (pattern.startsWith('^')) {
      if (typeof value !== 'string' || !new RegExp(pattern).test(value)) problems.push(`${at} must match ${pattern} (got ${JSON.stringify(value)})`);
    } else if (value !== pattern) {
      problems.push(`${at} must be ${JSON.stringify(pattern)} (got ${JSON.stringify(value)})`);
    }
    return;
  }
  if (spec.array) {
    if (!Array.isArray(value)) {
      problems.push(`${at} must be an array`);
      return;
    }
    if (value.length < (spec.minItems ?? 0)) problems.push(`${at} needs at least ${spec.minItems} item(s)`);
    value.forEach((v, i) => checkValue(spec.item, v, `${at}[${i}]`, fill, problems));
    return;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`${at} must be an object`);
    return;
  }
  for (const [k, v] of Object.entries(spec)) checkValue(v, value[k], `${at}.${k}`, fill, problems);
}

export function checkServiceOfferingShape(vc, shape = SO_SHAPE) {
  const problems = [];
  const m = new RegExp(shape.id).exec(vc?.id || '');
  if (!m) return [`id ${vc?.id} does not match ${shape.id}`];
  const { domain, org, sub } = m.groups;
  const fill = (s) => s.replaceAll('{domain}', s.startsWith('^') ? escape(domain) : domain)
    .replaceAll('{org}', org).replaceAll('{sub}', sub).replaceAll('{id}', vc.id);
  const ctx = [].concat(vc['@context'] ?? []);
  for (const c of shape.context) if (!ctx.includes(c)) problems.push(`@context lacks ${c}`);
  if (JSON.stringify(vc.type) !== JSON.stringify(shape.type)) problems.push(`type must be ${JSON.stringify(shape.type)}`);
  if (vc.issuer !== fill(shape.issuer)) problems.push(`issuer must be ${fill(shape.issuer)}`);
  for (const d of shape.dates) if (!Number.isFinite(Date.parse(vc[d]))) problems.push(`${d} must be a date`);
  for (const f of shape.forbidden) if (f in vc) problems.push(`${f} must not be present (the JWS is the proof)`);
  const cs = vc.credentialSubject || {};
  const s = shape.credentialSubject;
  if (cs.id !== fill(s.id)) problems.push(`credentialSubject.id must be ${fill(s.id)}`);
  if (cs.type !== s.type) problems.push(`credentialSubject.type must be ${s.type}`);
  for (const [k, spec] of Object.entries(s.required)) checkValue(spec, cs[k], `credentialSubject.${k}`, fill, problems);
  for (const [k, spec] of Object.entries(s.optional)) if (k in cs) checkValue(spec, cs[k], `credentialSubject.${k}`, fill, problems);
  for (const k of Object.keys(cs)) if (!s.allowedKeys.includes(k)) problems.push(`credentialSubject.${k} is not in the shape`);
  return problems;
}
