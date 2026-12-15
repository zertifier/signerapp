import React from 'react';
import { HelpCircle } from 'lucide-react';
import ModalShell from './ModalShell';

// Josep's "Credential Details" modal (b4290ec DidCredentialsView getCredentialInfo + infoModalCred):
// what each credential is for, what it contains and who signs it. Copy kept; corrected only where
// it was false for this app: the rules the compliance credential states (gx:rulesVersion), signer DIDs taken from the credential
// itself (no placeholder domain, no fixed notary or Clearing House DID), and the presentation
// no longer claims to prove anything about private keys. Presentational (P3a).
//
// Props
//   idKey: 'lp'|'tc'|'notary'|'vp'|'compliance'
//   didWeb                       the set's did:web (own credentials)
//   issuerDid                    the issuer of this credential, if known (notary, compliance engine)
//   rulesVersion, engineVersion  the compliance credential's gx:rulesVersion / gx:engineVersion, if known
//   onClose()
export default function CredentialInfoModal({ idKey, didWeb, issuerDid, rulesVersion = null, engineVersion = null, onClose }) {
  const info = credentialInfo(idKey, { didWeb, issuerDid, rulesVersion, engineVersion });
  if (!info) return null;
  return (
    <ModalShell
      title="Credential Details"
      icon={<HelpCircle size={20} style={{ color: 'hsl(var(--color-primary))' }} />}
      onClose={onClose}
      footer={<button type="button" onClick={onClose} className="btn-secondary" style={{ padding: '0.5rem 1.25rem' }}>Close</button>}
    >
      <div style={styles.infoRow}>
        <strong style={styles.infoLabel}>Credential Name:</strong>
        <span style={styles.infoValue}>{info.name}</span>
      </div>
      <div style={styles.infoRow}>
        <strong style={styles.infoLabel}>What is it for?</strong>
        <p style={styles.infoDescription}>{info.purpose}</p>
      </div>
      <div style={styles.infoRow}>
        <strong style={styles.infoLabel}>What does it contain?</strong>
        <ul style={styles.infoList}>
          {info.contents.map((c, i) => <li key={i} style={styles.infoListItem}>{c}</li>)}
        </ul>
      </div>
      <div style={styles.infoRow}>
        <strong style={styles.infoLabel}>Who signs it?</strong>
        <div style={styles.signerBox}>
          <span style={{ fontWeight: '700', color: '#f43f5e', fontSize: '0.85rem' }}>{info.signerTitle}</span>
          <code style={styles.signerDid}>{info.signerDid}</code>
        </div>
      </div>
    </ModalShell>
  );
}

/** 'CD4.0.0' → 'Gaia-X Compliance Document CD4.0.0'; the rules a compliance credential states it applied. */
function rulesText(rulesVersion) {
  if (!rulesVersion) return 'the Gaia-X compliance rules version the credential states (gx:rulesVersion)';
  return /^CD/i.test(rulesVersion) ? `the Gaia-X Compliance Document ${rulesVersion}` : `the Gaia-X compliance rules ${rulesVersion}`;
}

function credentialInfo(idKey, { didWeb, issuerDid, rulesVersion, engineVersion }) {
  const own = didWeb || 'did:web:<your domain>:.well-known:danube:<org>:<folder> (load your certificate)';
  const registry = {
    compliance: {
      name: 'Gaia-X Compliance Verifiable Credential (GXDCH)',
      purpose: `It is the compliance credential of Gaia-X. It shows any member of the network that a Gaia-X compliance engine${engineVersion ? ` (version ${engineVersion})` : ''}, reached through a Gaia-X Digital Clearing House (a Danube v3 Compliance Dispatcher or a GXDCH v2 engine), checked your credentials against ${rulesText(rulesVersion)}.`,
      contents: [
        'Decentralized identifier (DID) of your company.',
        'The credentials it covers (their ids) and the integrity digest of each one.',
        'The compliance rules and engine versions applied (gx:rulesVersion, gx:engineVersion).',
        'Validity period (validFrom / validUntil).',
        "The compliance engine's signature, verifiable with its public did.json."
      ],
      signerTitle: 'The Gaia-X compliance engine that checked it (a GXDCH v2 engine, or the accredited engine a Danube v3 dispatcher forwarded to):',
      signerDid: issuerDid || 'the compliance engine that answers your submission (its did:web)'
    },
    lp: {
      name: 'LegalPerson Verifiable Credential (gx:LegalPerson)',
      purpose: 'It is the legal identity credential of the organization. It identifies you as a real and officially constituted legal entity within the federated network of Gaia-X.',
      contents: [
        'Legal Name or official corporate name of the company.',
        'Legal address and identifier of the country of incorporation (ISO 3166).',
        "Country of the company's operational headquarters.",
        'Link to the registration number credential (legalRegistrationNumber.jwt).'
      ],
      signerTitle: "Your own organization, with your certificate's key (self-signed identity):",
      signerDid: own
    },
    tc: {
      name: 'Issuer Verifiable Credential (Gaia-X Terms & Conditions)',
      purpose: 'States that your organization has read, understood and accepted the terms and conditions of the Gaia-X framework.',
      contents: [
        'Explicit acceptance of the Gaia-X Terms and Conditions.',
        'SHA-256 hash of the official text of the terms (gaiaxTermsAndConditions).',
        'Validity period of the statement (validFrom / validUntil).'
      ],
      signerTitle: "Your own organization, with your certificate's key (terms acceptance):",
      signerDid: own
    },
    notary: {
      name: 'LegalRegistrationNumber Verifiable Credential (gx:LegalRegistrationNumber)',
      purpose: "Certifies that your company's registration number or VAT ID was checked by a Gaia-X Registration Notary against the official registry for that kind of number (e.g. the European Commission VIES for VAT IDs).",
      contents: [
        'Legal registration identifier (e.g. your verified VAT ID / CIF / NIF).',
        'Type of identifier (VAT ID, EORI, LEI code, etc.).',
        'The registry evidence the notary recorded.',
        "Link to the participant's credential set (its id in your set's /.well-known/danube/<org>/<folder>/ folder)."
      ],
      signerTitle: 'The Gaia-X Registration Notary:',
      signerDid: issuerDid || 'the notary selected when the set is signed (its did:web)'
    },
    vp: {
      name: 'Signed Verifiable Presentation (VP)',
      purpose: 'It is a signed envelope that groups your three basic credentials (LegalPerson, Terms, Notary) so that a verifier such as a Clearing House receives them together, signed by the same certificate key as your credentials.',
      contents: [
        'LegalPerson VC (Legal identity of the company).',
        'Terms and Conditions VC (Acceptance of rules).',
        'LegalRegistrationNumber VC (registration number checked by the Notary).',
        "The participant's signature over the whole presentation."
      ],
      signerTitle: "Your own organization, with your certificate's key (presentation signature):",
      signerDid: own
    }
  };
  return registry[idKey] || null;
}

const styles = {
  infoRow: { display: 'flex', flexDirection: 'column', gap: '0.35rem' },
  infoLabel: { fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', fontWeight: '600' },
  infoValue: { fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))', fontWeight: '700' },
  infoDescription: { fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 },
  infoList: { margin: 0, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' },
  infoListItem: { fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4' },
  signerBox: {
    display: 'flex', flexDirection: 'column', gap: '0.25rem', backgroundColor: 'var(--bg-mono)', padding: '0.75rem', borderRadius: '8px',
    border: '1px solid var(--border-color)'
  },
  signerDid: { fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: '#06b6d4', wordBreak: 'break-all' }
};
