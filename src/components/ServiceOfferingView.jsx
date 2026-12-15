import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Briefcase, Trash2, Edit3, Download, Code, Sparkles,
  CheckCircle2, AlertTriangle, FileSignature, Save, X, Server, Upload, Eye, BookOpen, ShoppingBag,
  Clock, ShieldCheck, Layers, ExternalLink, Copy, FileJson, Info
} from 'lucide-react';
import { celebrate } from '../services/confetti';
import { generateZipBlob, sha256Hex } from '../services/crypto';
import PublishModal from './common/PublishModal';
import ProofPanel from './serviceoffering/ProofPanel';
import ComplianceModal from './serviceoffering/ComplianceModal';
import ListingCheck, { ListingStatus } from './serviceoffering/ListingCheck';
import { newDraft as emptyDraft } from '../context/slices/serviceOffering';

// Josep's Service Offering Catalog (b4290ec:signerapp/src/components/ServiceOfferingView.jsx),
// restored in place and made real (P9; D18, D19, D20, J26 of docs/RESTORE-SPEC.md):
// - his form, table, inspector, ODRL designer and DCAT catalog, no longer hidden behind his
//   prototype toggle; the ODRL designer can be seeded from the EMPOWER-X templates (/policies/*);
// - "Sign" produces a Danube 2.5.0 gx:ServiceOffering VC-JWT and its VP with the certificate's key
//   (I2), with the SHA-256 of a terms and conditions file the user picks, computed here;
// - the data-space approval gate reads the on-chain registry (N-SO1) once it is configured;
// - "Submit to Clearing House" sends the offering's VP through HEAD's relay after a consent (N-SO3);
// - the files go to the set's folder /.well-known/danube/<org>/<sub>/ (OD2) with the set: ZIP download, or PublishModal when the server
//   allows publishing (his FTP modal, D20);
// - the Ocean Enterprise modal is a publishing sheet for the portal plus a real listing check
//   (D19, N-SO2): nothing is published from here and nothing is shown as listed without a DDO.
// State and actions live in the service offering slice (src/context/slices/serviceOffering.js).

const downloadBlob = (blob, filename) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
};
const downloadJson = (value, filename, type = 'application/ld+json') => downloadBlob(new Blob([`${JSON.stringify(value, null, 2)}\n`], { type }), filename);

const NO_SO = Object.freeze({
  serviceOfferings: [], spaceStatus: () => 'unchecked', spaceCheck: () => ({ status: 'unchecked', reason: null }),
  newDraft: emptyDraft, vcIdOf: () => null, slugFor: () => ''
});
// Options of his selects; a value from a template or an import that is not among them is listed too,
// so the form never shows another value than the one that is signed.
const OPERATORS = ['eq', 'lt', 'gt', 'neq', 'isAnyOf'];
const PROHIBITIONS = ['none', 'sell', 'distribute', 'modify', 'reproduce'];

export default function ServiceOfferingView() {
  const app = useApp();
  const so = app.slices?.so ?? NO_SO;
  const config = app.slices?.config;
  const {
    didWeb,
    x509Cert,
    activeSigningKey,
    isCredentialsSigned,
    clearingHouses = [],
    selectedCH,
    walletAddress
  } = app;
  const serviceOfferings = app.serviceOfferings ?? so.serviceOfferings ?? [];
  const signServiceOffering = app.signServiceOffering ?? so.signServiceOffering;
  const submitServiceOfferingCompliance = app.submitServiceOfferingCompliance ?? so.submitServiceOfferingCompliance;
  const saveServiceOffering = app.saveServiceOffering ?? so.saveServiceOffering;
  const { spaceStatus, registryConfigured } = so;
  const publishEnabled = config?.features?.publish === true;
  const oceanPortalUrl = config?.oceanPortalUrl ?? null;
  const portalHost = (() => {
    try {
      return oceanPortalUrl ? new URL(oceanPortalUrl).host : null;
    } catch {
      return null;
    }
  })();

  // Until AppContext hands the persistence slice to this slice (.cr/P9.md), attach it while mounted.
  const persistSlice = app.slices?.persist;
  const attachPersistence = so.attachPersistence;
  const persistenceWired = so.persistenceWired;
  useEffect(() => {
    if (!persistenceWired && attachPersistence && persistSlice) attachPersistence({ persist: persistSlice, walletAddress });
  }, [persistenceWired, attachPersistence, persistSlice, walletAddress]);

  // His isSpaceApproved (b4:40-47), now the on-chain registry (J26): unchecked before it is
  // configured; an approval that could not be read blocks too (fail closed), with its own message.
  const isSpaceApproved = (spaceId) => ['approved', 'unchecked'].includes(spaceStatus(spaceId || 'empower-x'));
  const spaceCheck = (spaceId) => (so.spaceCheck ? so.spaceCheck(spaceId || 'empower-x') : { status: spaceStatus(spaceId || 'empower-x'), reason: null });
  // His `rsaKeys && didWeb`: the certificate and its private key (vault or this tab).
  const canSign = Boolean(x509Cert && activeSigningKey && didWeb);

  // Form State
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState(() => so.newDraft());
  const [templateChoice, setTemplateChoice] = useState('');
  const [templateState, setTemplateState] = useState({ loading: false, note: null, error: null });
  const [tcHashing, setTcHashing] = useState(false);

  const [activeTab, setActiveTab] = useState('odrl'); // 'odrl' | 'vc' | 'proof'
  const [sigFormat, setSigFormat] = useState('hex'); // 'hex' | 'base64'
  const [selectedSlug, setSelectedSlug] = useState(null);
  const [isInspectionOpen, setIsInspectionOpen] = useState(false);
  const [alertModal, setAlertModal] = useState(null); // { title: '', message: '' }
  const [signingSlug, setSigningSlug] = useState(null);

  const [showCatalogPreview, setShowCatalogPreview] = useState(false);
  const [catalogPreviewTab, setCatalogPreviewTab] = useState('json'); // 'json' | 'terms'
  // His FTP modal is now the shared PublishModal (D20).
  const [publishFiles, setPublishFiles] = useState(null);
  const [complianceSlug, setComplianceSlug] = useState(null);

  // Ocean Marketplace States (D19: publishing sheet + listing check)
  const [showMarketplaceModal, setShowMarketplaceModal] = useState(false);
  const [marketplaceSlug, setMarketplaceSlug] = useState(null);
  const [marketplacePricingModel, setMarketplacePricingModel] = useState('fixed'); // 'fixed' | 'free'
  const [marketplacePrice, setMarketplacePrice] = useState('10.0');
  const [datatokenName, setDatatokenName] = useState('');
  const [datatokenSymbol, setDatatokenSymbol] = useState('');
  const [listingDidInput, setListingDidInput] = useState('');
  const [listingState, setListingState] = useState({ checking: false, error: null });
  const [sheetNotice, setSheetNotice] = useState(null);

  // The offering shown in the inspector (his auto-select of the first one, b4:114-119).
  const selectedOffering = serviceOfferings.find(o => o.slug === selectedSlug) || serviceOfferings[0] || null;
  const selectedMarketplaceOffering = serviceOfferings.find(o => o.slug === marketplaceSlug) || null;
  const shownTab = activeTab === 'proof' && !selectedOffering?.signed ? 'odrl' : activeTab;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const governanceMessageNotApproved = (space, action) => `Your identity is not approved in the ${action === 'sign' ? 'data space associated with this service' : 'selected data space'} (${space === 'regenag-x' ? 'REGENAG-X' : 'EMPOWER-X'}). You must request adhesion to the data space and be approved by its Governance Authority (on-chain registry) before you can ${action === 'sign' ? 'sign' : 'create or upload service offerings'}.`;
  const governanceTitle = (space) => (spaceCheck(space).status === 'unknown' ? 'Approval Not Read' : 'Governance Error');
  const governanceMessage = (space, action) => (spaceCheck(space).status === 'unknown'
    ? `Your approval in the ${space === 'regenag-x' ? 'REGENAG-X' : 'EMPOWER-X'} data space could not be read from the data-space registry (${spaceCheck(space).reason || 'no answer'}). Saving and signing wait until it is read: try again in a moment.`
    : governanceMessageNotApproved(space, action));

  const resetForm = () => {
    setIsEditing(false);
    setEditingId(null);
    setFormData(so.newDraft());
    setTemplateChoice('');
    setTemplateState({ loading: false, note: null, error: null });
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!(formData.name || '').trim() || !(formData.description || '').trim()) {
      setAlertModal({
        title: 'Incomplete Fields',
        message: 'Please complete the name and description of the service offering.'
      });
      return;
    }

    const selectedSpace = formData.dataSpaceId || 'empower-x';
    if (!isSpaceApproved(selectedSpace)) {
      setAlertModal({ title: governanceTitle(selectedSpace), message: governanceMessage(selectedSpace, 'save') });
      return;
    }

    try {
      saveServiceOffering(formData, isEditing ? { editingSlug: editingId } : {});
    } catch (err) {
      setAlertModal({ title: err.name === 'GovernanceError' ? 'Governance Error' : 'Not Saved', message: err.message });
      return;
    }
    // Reset Form with fresh ids for the next entry
    resetForm();
  };

  const handleEditClick = (offering) => {
    setIsEditing(true);
    setEditingId(offering.slug);
    const draft = so.newDraft();
    const next = {};
    for (const k of Object.keys(draft)) next[k] = offering[k] ?? draft[k];
    setFormData({ ...next, slug: offering.slug });
  };

  const handleCancelEdit = () => resetForm();

  // EMPOWER-X ODRL templates from /policies/* seed his designer (O3).
  const handleSeedTemplate = async (name) => {
    setTemplateChoice(name);
    if (!name) return;
    setTemplateState({ loading: true, note: null, error: null });
    try {
      const { fields, note } = await so.seedPolicyTemplate(name);
      setFormData(prev => ({ ...prev, ...fields }));
      setTemplateState({ loading: false, note, error: null });
    } catch (err) {
      setTemplateState({ loading: false, note: null, error: err.message });
    }
  };

  // The terms and conditions file is hashed here (SHA-256 of its bytes); only the hash is kept.
  const handleTcFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTcHashing(true);
    try {
      const hash = await sha256Hex(new Uint8Array(await file.arrayBuffer()));
      setFormData(prev => ({ ...prev, tcHash: hash, tcFileName: file.name }));
    } catch (err) {
      setAlertModal({ title: 'Terms File Not Read', message: err.message });
    } finally {
      setTcHashing(false);
    }
  };

  const handleSign = async (slug) => {
    if (!canSign) {
      setAlertModal({
        title: 'Signature Not Available',
        message: 'You must load your X.509 certificate and its private key (CERTIFICATE section) and sign your credential set (CREDENTIALS section) before you can sign.'
      });
      return;
    }

    const offering = serviceOfferings.find(o => o.slug === slug);
    const targetSpace = offering?.dataSpaceId || 'empower-x';
    if (!isSpaceApproved(targetSpace)) {
      setAlertModal({ title: governanceTitle(targetSpace), message: governanceMessage(targetSpace, 'sign') });
      return;
    }

    setSigningSlug(slug);
    try {
      await signServiceOffering(slug);
      celebrate({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.7 }
      });
    } catch (err) {
      setAlertModal({ title: err.name === 'GovernanceError' ? 'Governance Error' : 'Not Signed', message: err.message });
    } finally {
      setSigningSlug(null);
    }
  };

  const fileStem = (offering) => `serviceOffering-${offering.slug}`;

  // Signed: the VC-JWT as published (serviceOffering-<slug>.jwt). Draft: the payload that would be signed.
  const handleDownload = (offering) => {
    if (offering.signed && offering.vcJwt) {
      downloadBlob(new Blob([offering.vcJwt], { type: 'application/jwt' }), `${fileStem(offering)}.jwt`);
      return;
    }
    // Marked as an unsigned draft, with "MISSING: …" for every value it lacks (§1.1 rule 4).
    downloadJson(so.draftDownloadOf(offering), `${fileStem(offering)}-draft.jsonld`);
  };

  const handleDownloadJsonLd = (offering) => {
    if (offering.signedCredential) downloadJson(offering.signedCredential, `${fileStem(offering)}.jsonld`);
  };

  // The set's files with every signed offering's (credentialSetFiles extraFiles, D18).
  const wellKnownFilesOrAlert = () => {
    try {
      return so.wellKnownFiles();
    } catch (err) {
      setAlertModal({ title: 'Cannot Export the Files', message: `${err.message} Sign or load your credential set on the CREDENTIALS page first.` });
      return null;
    }
  };

  const handleDownloadZip = () => {
    const files = wellKnownFilesOrAlert();
    if (!files) return;
    const domain = so.location?.domain || 'set';
    downloadBlob(generateZipBlob(files), `gaiax_credentials_${domain.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`);
  };

  const handlePublish = () => {
    const files = wellKnownFilesOrAlert();
    if (files) setPublishFiles(files);
  };

  const approvedOfferings = serviceOfferings.filter(off => isSpaceApproved(off.dataSpaceId || 'empower-x'));
  const generateDcatCatalog = () => so.dcatCatalog({ include: (off) => isSpaceApproved(off.dataSpaceId || 'empower-x') });

  const handleSaveCatalogToFtp = async () => {
    if (approvedOfferings.length === 0) {
      setAlertModal({
        title: 'Sense Ofertes Aprovades',
        message: 'No tens ofertes de servei aprovades per la governança per exportar al catàleg.'
      });
      return;
    }

    setShowCatalogPreview(true);
  };

  const handleMarketplaceClick = (offering) => {
    setMarketplaceSlug(offering.slug);
    setMarketplacePricingModel(offering.marketplacePricingModel || 'fixed');
    setMarketplacePrice(offering.marketplacePrice || '10.0');

    const sanitizedName = offering.name.toUpperCase().replace(/[^A-Z0-9]/g, '-');
    setDatatokenName(offering.datatokenName || `${sanitizedName}-TOKEN`);
    setDatatokenSymbol(offering.datatokenSymbol || `${offering.name.split(' ').map(w => w[0]).join('').toUpperCase()}DT`);

    setListingDidInput(offering.listingDid || '');
    setListingState({ checking: false, error: null });
    setSheetNotice(null);
    setShowMarketplaceModal(true);
  };

  const sheetFields = () => ({
    datatokenName,
    datatokenSymbol,
    marketplacePricingModel,
    marketplacePrice: marketplacePricingModel === 'free' ? '0.0' : marketplacePrice
  });
  const currentSheet = () => {
    const f = sheetFields();
    return so.publishingSheetOf(selectedMarketplaceOffering, {
      datatokenName: f.datatokenName, datatokenSymbol: f.datatokenSymbol, pricingModel: f.marketplacePricingModel, price: f.marketplacePrice
    });
  };

  const handleDownloadSheet = () => {
    if (!selectedMarketplaceOffering) return;
    so.updateServiceOffering(selectedMarketplaceOffering.slug, sheetFields());
    downloadJson(currentSheet(), 'metadata.json', 'application/json');
  };

  const handleCopySheet = async () => {
    if (!selectedMarketplaceOffering) return;
    so.updateServiceOffering(selectedMarketplaceOffering.slug, sheetFields());
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentSheet(), null, 2));
      setSheetNotice('Publishing sheet copied.');
    } catch {
      setSheetNotice('Copy failed: use Download metadata.json.');
    }
  };

  const handleCheckListing = async () => {
    if (!selectedMarketplaceOffering) return;
    setListingState({ checking: true, error: null });
    try {
      await so.checkServiceOfferingListing(selectedMarketplaceOffering.slug, listingDidInput);
      setListingState({ checking: false, error: null });
    } catch (err) {
      setListingState({ checking: false, error: err.message });
    }
  };

  const handleExportJson = () => {
    downloadBlob(new Blob([so.exportServiceOfferings()], { type: 'application/json' }), `service-offerings${so.location ? `-${so.location.domain}` : ''}.json`);
  };

  const handleImportJson = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { imported, dropped } = await so.importServiceOfferings(await file.text());
      setAlertModal({
        title: 'Service Offerings Imported',
        tone: 'info',
        message: `${imported} imported.${dropped.length ? ` Not imported: ${dropped.map(d => `${d.name} (${d.reason})`).join('; ')}.` : ''}`
      });
    } catch (err) {
      setAlertModal({ title: 'Import Failed', message: err.message });
    }
  };

  const draftVc = isInspectionOpen && selectedOffering && !selectedOffering.signed ? so.draftVcOf(selectedOffering) : null;
  const identifierValue = so.vcIdOf(isEditing ? editingId : so.slugFor(formData.name))
    || `https://<your domain>/.well-known/danube/<org>/<folder>/serviceOffering-${(isEditing ? editingId : so.slugFor(formData.name)) || '<name>'}.jwt`;

  return (
    <div style={styles.container}>
      {/* Header with status Badge */}
      <div style={styles.header}>
        <div style={styles.headerIcon}>
          <Briefcase size={28} style={{ color: 'hsl(var(--color-primary))' }} />
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h1 className="max-sm:!text-[1.35rem]" style={{ fontSize: '1.75rem', fontWeight: '800', margin: 0 }}>Service Offering Catalog</h1>
            <span className="max-lg:!text-xs" style={{
              fontSize: '0.72rem',
              fontWeight: '800',
              padding: '0.2rem 0.65rem',
              borderRadius: '999px',
              background: 'rgba(245, 158, 11, 0.15)',
              color: '#d97706',
              border: '1px solid rgba(245, 158, 11, 0.3)',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Gaia-X ontology 2.5.0
            </span>
          </div>
          <p style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '0.9rem', marginTop: '0.35rem' }}>
            Publishing, sovereign data governance (ODRL/REGO), and federated monetization of Services and Datasets described with the Gaia-X ontology 2.5.0 (gx:ServiceOffering).
          </p>
        </div>
      </div>

      {/* Vision & "Què volem fer" Section */}
      <div className="glass-panel max-sm:!p-4" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <Clock size={20} style={{ color: '#d97706' }} />
          <h2 className="max-sm:!text-base" style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
            What does this feature do? (Vision & Goals for Service Offering)
          </h2>
        </div>

        <p style={{ fontSize: '0.88rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.6', margin: 0 }}>
          Within the <strong>Gaia-X</strong> ecosystem, the <strong>Service Offering</strong> is the module where any accredited organization (with its EV SSL certificate and <code>did:web</code> identity) publishes its digital assets catalog: <strong>APIs, industrial datasets, algorithm services, or infrastructure</strong>. The objective is not to upload raw data files directly, but to publish <strong>verifiable Self-Descriptions</strong> that enable sovereign, interoperable data sharing:
        </p>

        {/* 4 Feature Pillars Grid */}
        <div className="max-sm:!grid-cols-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginTop: '0.25rem' }}>
          {/* Pillar 1 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--color-primary))' }}>
              <Layers size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>1. Gaia-X Self-Descriptions</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Generation of W3C Verifiable Credentials (<strong>gx:ServiceOffering</strong>, Gaia-X ontology 2.5.0, signed as VC-JWT) describing the service, its technical connection endpoint and the standard it follows, its terms and conditions (by hash) and the provider&apos;s jurisdiction.
            </p>
          </div>

          {/* Pillar 2 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#10b981' }}>
              <ShieldCheck size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>2. Sovereign Policies (ODRL/REGO)</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Definition of machine-readable usage contracts in <strong>ODRL</strong> (starting from the EMPOWER-X policy templates), which the EMPOWER-X rulebook requires provider nodes to enforce with <strong>REGO</strong> (Open Policy Agent) rules (the Data Provider page tests whether a node does): <em>Permissions</em> (use, aggregate), <em>Prohibitions</em> (sell or redistribute to third parties), and <em>Duties</em> (mandatory deletion within 30 days or anonymization).
            </p>
          </div>

          {/* Pillar 3 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#8b5cf6' }}>
              <FileSignature size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>3. Digitally Verifiable Signature</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Cryptographic sealing of the service credential using the private key of the organization&apos;s certificate (NIST P-256 / P-384 or RSA) as its public <code>did:web</code> identifier, and submission to a Gaia-X Clearing House for compliance.
            </p>
          </div>

          {/* Pillar 4 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#06b6d4' }}>
              <ShoppingBag size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>4. Federated Catalogs & Web3</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Export to standard <strong>DCAT-AP</strong> catalogs (<code>catalog.jsonld</code>) and a publishing sheet for the Ocean Enterprise marketplace portal, which creates the Data NFT and Datatoken; the listing is then checked here against the asset&apos;s DDO.
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SERVICE OFFERING WORKSPACE                                        */}
      {/* ================================================================= */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', animation: 'fadeIn 0.3s ease' }}>
        {/* Warnings & Notices */}
        {!canSign && (
          <div style={styles.warningCard}>
            <AlertTriangle size={20} style={{ color: 'hsl(var(--color-warning))', flexShrink: 0 }} />
            <div>
              <strong style={{ color: 'hsl(var(--color-text-primary))', display: 'block', marginBottom: '0.25rem' }}>Signature Unavailable</strong>
              <span style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))' }}>
                To sign your Service Offerings, you must first load your X.509 certificate and its private key in the
                <strong> CERTIFICATE</strong> section to establish your <code>did:web</code> identifier, and sign your credential set in <strong>CREDENTIALS</strong>.
              </span>
            </div>
          </div>
        )}
        {canSign && !isCredentialsSigned && (
          <div style={styles.warningCard}>
            <AlertTriangle size={20} style={{ color: 'hsl(var(--color-warning))', flexShrink: 0 }} />
            <span style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))' }}>
              Your credential set is not signed or loaded yet: an offering is provided by your legal person credential and its presentation carries the set. Sign it on the <strong>CREDENTIALS</strong> page first.
            </span>
          </div>
        )}
        {!registryConfigured && (
          <div style={styles.infoCard} role="status">
            <Info size={18} style={{ color: '#0891b2', flexShrink: 0 }} />
            <span style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))' }}>
              Data-space approval cannot be checked yet: the data-space registry contract is not configured on this server, so saving and signing are allowed.
              Once it is configured, only offerings of data spaces your wallet is approved in can be saved and signed.
            </span>
          </div>
        )}

        {/* Main Grid */}
        <div className="max-lg:!grid-cols-1 max-lg:[&>*]:min-w-0" style={styles.grid}>

          {/* Left Column: Table List */}
          <div className="glass-panel max-sm:!p-4" style={{ padding: '1.5rem', alignSelf: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={styles.panelTitle}>Registered Services ({serviceOfferings.length})</h2>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setShowCatalogPreview(true)}
                  className="btn-secondary max-lg:!min-h-[40px]"
                  style={{ padding: '0.45rem 1rem', fontSize: '0.80rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  disabled={serviceOfferings.length === 0}
                  title="Visualize entire catalog in DCAT/AP JSON-LD format"
                >
                  <Eye size={14} />
                  <span>View Catalog</span>
                </button>
                <button
                  onClick={handleSaveCatalogToFtp}
                  className="btn-cyan max-lg:!min-h-[40px]"
                  style={{ padding: '0.45rem 1rem', fontSize: '0.80rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  disabled={serviceOfferings.length === 0}
                  title="Exportar catàleg en format DCAT/AP JSON-LD"
                >
                  <Upload size={14} />
                  <span>Exportar Catàleg (DCAT/AP)</span>
                </button>
              </div>
            </div>
            <div className="max-md:!flex-wrap" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button
                onClick={handleExportJson}
                className="btn-secondary max-lg:!min-h-[40px] max-lg:!text-xs"
                style={{ padding: '0.3rem 0.7rem', fontSize: '0.72rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                disabled={serviceOfferings.length === 0}
                title="Download this wallet's service offerings (drafts and signed files, public data only)"
              >
                <FileJson size={12} />
                <span>Export (.json)</span>
              </button>
              <label
                className="btn-secondary max-lg:!min-h-[40px] max-lg:!text-xs"
                style={{ padding: '0.3rem 0.7rem', fontSize: '0.72rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}
                title="Import an export: signed files are verified again with your certificate"
              >
                <Upload size={12} />
                <span>Import (.json)</span>
                <input type="file" accept="application/json,.json" onChange={handleImportJson} style={{ display: 'none' }} />
              </label>
            </div>

            <div className="max-w-full" style={{ overflowX: 'auto', marginTop: '1rem' }}>
              <table className="custom-table" style={{ width: '100%', fontSize: '0.85rem' }}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Data Space</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th className={serviceOfferings.length > 0 ? 'max-lg:sticky max-lg:right-0 max-lg:z-[1] max-lg:!bg-[hsl(var(--bg-card))] max-lg:shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]' : undefined} style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {serviceOfferings.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', color: 'hsl(var(--color-text-muted))', padding: '2rem' }}>
                        <span className="max-sm:block max-sm:sticky max-sm:left-0 max-sm:w-[calc(100vw-8.5rem)]">No Service Offerings registered. Use the form to register a new one.</span>
                      </td>
                    </tr>
                  ) : (
                    serviceOfferings.map((off) => {
                      const isSelected = selectedOffering && selectedOffering.slug === off.slug;
                      const status = spaceStatus(off.dataSpaceId || 'empower-x');
                      return (
                        <tr
                          key={off.slug}
                          onClick={() => {
                            setSelectedSlug(off.slug);
                            setIsInspectionOpen(true);
                          }}
                          style={{
                            cursor: 'pointer',
                            backgroundColor: isSelected ? 'rgba(139, 92, 246, 0.05)' : 'transparent',
                          }}
                        >
                          <td style={{ fontWeight: '600', maxWidth: '220px', verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <span style={{ fontSize: '0.88rem', lineHeight: '1.3' }}>{off.name}</span>
                              <span className="max-lg:!text-xs" style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))', fontWeight: 'normal', fontFamily: 'var(--font-mono)', marginTop: '0.2rem', opacity: 0.6 }} title={off.id}>
                                {`serviceOffering-${off.slug}.jwt`}
                              </span>
                            </div>
                          </td>
                          <td style={{ verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                              <span className="badge max-lg:!text-xs" style={{
                                backgroundColor: off.dataSpaceId === 'regenag-x' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(139, 92, 246, 0.1)',
                                color: off.dataSpaceId === 'regenag-x' ? '#10b981' : 'hsl(var(--color-primary))',
                                border: `1px solid ${off.dataSpaceId === 'regenag-x' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(139, 92, 246, 0.2)'}`,
                                fontSize: '0.72rem',
                                fontWeight: '700',
                                whiteSpace: 'nowrap',
                                display: 'inline-block'
                              }}>
                                {off.dataSpaceId === 'regenag-x' ? 'REGENAG-X' : 'EMPOWER-X'}
                              </span>
                              <span className="max-lg:!text-xs" style={{
                                fontSize: '0.68rem',
                                color: status === 'approved' ? '#10b981' : status === 'not-approved' ? '#ef4444' : status === 'unknown' ? '#d97706' : 'hsl(var(--color-text-muted))',
                                fontWeight: '600',
                                whiteSpace: 'nowrap'
                              }} title={status === 'unknown' ? `Approval could not be read from the registry (${spaceCheck(off.dataSpaceId).reason || 'no answer'})` : undefined}>
                                {status === 'approved' ? '✓ Approved' : status === 'not-approved' ? '✗ Unapproved' : status === 'unknown' ? '? Approval not read' : '– Not checked'}
                              </span>
                            </div>
                          </td>
                          <td style={{ verticalAlign: 'middle' }}>
                            <span className="badge badge-primary">{off.location}</span>
                          </td>
                          <td style={{ verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                              <span className={`badge ${off.signed ? 'badge-success' : 'badge-warning'}`} style={{ width: '72px', justifyContent: 'center' }}>
                                {off.signed ? 'Signed' : 'Draft'}
                              </span>
                              {off.compliant && (
                                <span className="max-lg:!text-xs" style={{ fontSize: '0.66rem', color: '#10b981', fontWeight: 700, whiteSpace: 'nowrap' }}>✓ Compliance</span>
                              )}
                              {off.listing?.listed === true && off.listing.did === off.listingDid && (
                                <span className="max-lg:!text-xs" style={{ fontSize: '0.66rem', color: '#0ea5e9', fontWeight: 700, whiteSpace: 'nowrap' }} title={`DDO ${off.listing.did} read from ${off.listing.upstream || 'the Ocean node'} at ${off.listing.checkedAt}`}>
                                  ✓ Listed on Ocean
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="max-lg:sticky max-lg:right-0 max-lg:z-[1] max-lg:!bg-[hsl(var(--bg-card))] max-lg:shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]" style={{ textAlign: 'right', verticalAlign: 'middle' }} onClick={(e) => e.stopPropagation()}>
                            <div className="max-md:!flex-wrap max-md:!w-[88px] max-md:ml-auto" style={{ display: 'flex', gap: '0.35rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                              <button
                                onClick={() => {
                                  setSelectedSlug(off.slug);
                                  setIsInspectionOpen(true);
                                }}
                                className="btn-primary max-lg:!w-10 max-lg:!h-10"
                                style={{
                                  padding: '0.45rem',
                                  width: '32px',
                                  height: '32px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  backgroundColor: 'hsl(var(--color-primary))',
                                  borderColor: 'hsl(var(--color-primary))',
                                  borderRadius: '8px'
                                }}
                                title="Inspect JSON-LD and Proofs"
                              >
                                <Code size={14} />
                              </button>
                              {!off.signed && (
                                <button
                                  onClick={() => handleSign(off.slug)}
                                  className="btn-cyan max-lg:!w-10 max-lg:!h-10"
                                  style={{
                                    padding: '0.45rem',
                                    width: '32px',
                                    height: '32px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: '8px'
                                  }}
                                  disabled={!canSign || signingSlug === off.slug}
                                  title={!canSign ? 'Subir certificado primero' : "Sign with the certificate's private key"}
                                >
                                  <FileSignature size={14} />
                                </button>
                              )}
                              <button
                                onClick={() => handleMarketplaceClick(off)}
                                className="btn-secondary max-lg:!w-10 max-lg:!h-10"
                                style={{
                                  padding: '0.45rem',
                                  width: '32px',
                                  height: '32px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: off.listing?.listed ? '#10b981' : 'hsl(var(--color-text-secondary))',
                                  borderColor: off.listing?.listed ? '#10b981' : 'var(--border-color)',
                                  borderRadius: '8px'
                                }}
                                title="Ocean Enterprise Marketplace integration"
                              >
                                <ShoppingBag size={14} />
                              </button>
                              <button
                                onClick={() => handleEditClick(off)}
                                className="btn-secondary max-lg:!w-10 max-lg:!h-10"
                                style={{
                                  padding: '0.45rem',
                                  width: '32px',
                                  height: '32px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderRadius: '8px'
                                }}
                                title="Modify service fields"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                onClick={() => {
                                  if (confirm('Are you sure you want to delete this Service Offering?')) {
                                    so.deleteServiceOffering(off.slug);
                                    if (selectedSlug === off.slug) {
                                      setSelectedSlug(null);
                                    }
                                  }
                                }}
                                className="btn-secondary max-lg:!w-10 max-lg:!h-10"
                                style={{
                                  padding: '0.45rem',
                                  width: '32px',
                                  height: '32px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#ef4444',
                                  borderColor: 'rgba(239, 68, 68, 0.15)',
                                  borderRadius: '8px'
                                }}
                                title="Delete service"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Column: Create / Edit Form */}
          <div className="glass-panel max-sm:!p-4" style={{ padding: '1.5rem', alignSelf: 'start' }}>
            <div className="max-sm:!flex-wrap max-sm:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 style={styles.panelTitle}>
                {isEditing ? 'Edit Service Offering' : 'Register Service Offering'}
              </h2>
              {isEditing && (
                <button onClick={handleCancelEdit} className="max-lg:!min-h-[40px]" style={styles.cancelBtn}>
                  <X size={16} />
                  <span>Cancel Edit</span>
                </button>
              )}
            </div>

            <form onSubmit={handleSave} style={styles.form}>

              {/* Basic Fields */}
              <div className="max-sm:!grid-cols-1 max-lg:[&>*]:min-w-0" style={styles.formGrid}>
                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Identifier URI (ID)</label>
                  <input
                    type="text"
                    name="id"
                    value={identifierValue}
                    className="form-input"
                    readOnly
                    style={{ opacity: 0.6, cursor: 'not-allowed' }}
                    title="The credential's id: its file in your credential set's folder (/.well-known/danube/<org>/<folder>/), named after the service"
                  />
                </div>

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Service Offering Name</label>
                  <input
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. Telemetry Service"
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Location (Country)</label>
                  <select
                    name="location"
                    value={formData.location}
                    onChange={handleInputChange}
                    className="form-select"
                  >
                    <option value="ES">Spain (ES)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="FR">France (FR)</option>
                    <option value="EU">European Union (EU)</option>
                    <option value="US">United States (US)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Target Data Space</label>
                  <select
                    name="dataSpaceId"
                    value={formData.dataSpaceId || 'empower-x'}
                    onChange={handleInputChange}
                    className="form-select"
                    required
                  >
                    <option value="empower-x">EMPOWER-X</option>
                    <option value="regenag-x">REGENAG-X</option>
                  </select>
                </div>

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Endpoint URL</label>
                  <input
                    type="text"
                    name="endpointURL"
                    value={formData.endpointURL}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. https://api.zertifier.com/v1/energy/telemetry (optional)"
                  />
                </div>

                {(formData.endpointURL || '').trim() && (
                  <>
                    <div>
                      <label className="form-label">Endpoint Standard (title)</label>
                      <input
                        type="text"
                        name="standardTitle"
                        value={formData.standardTitle}
                        onChange={handleInputChange}
                        className="form-input"
                        placeholder="e.g. OpenAPI 3.1"
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label">Standard Reference (https URL)</label>
                      <input
                        type="text"
                        name="standardReference"
                        value={formData.standardReference}
                        onChange={handleInputChange}
                        className="form-input"
                        placeholder="e.g. https://spec.openapis.org/oas/v3.1.0"
                        required
                      />
                    </div>
                    <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                      <label className="form-label">Standard Publisher (optional)</label>
                      <input
                        type="text"
                        name="standardPublisher"
                        value={formData.standardPublisher}
                        onChange={handleInputChange}
                        className="form-input"
                        placeholder="e.g. OpenAPI Initiative"
                      />
                    </div>
                  </>
                )}

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Service Description</label>
                  <textarea
                    name="description"
                    value={formData.description}
                    onChange={handleInputChange}
                    className="form-textarea"
                    placeholder="Specify the details of the Gaia-X service..."
                    rows={2}
                    required
                  />
                </div>

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Keywords (comma separated)</label>
                  <input
                    type="text"
                    name="keywords"
                    value={formData.keywords}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. energy, telemetry, smart meter"
                  />
                </div>

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Terms & Conditions URL</label>
                  <input
                    type="text"
                    name="tcUrl"
                    value={formData.tcUrl}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. https://your-domain/terms/telemetry-service.pdf"
                  />
                </div>

                <div className="max-sm:!col-span-1" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Terms & Conditions File (SHA-256 computed in your browser)</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <label className="btn-secondary max-lg:!min-h-[40px]" style={{ padding: '0.4rem 0.8rem', fontSize: '0.78rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <Upload size={13} />
                      <span>{tcHashing ? 'Hashing…' : 'Choose File'}</span>
                      <input type="file" onChange={handleTcFile} style={{ display: 'none' }} />
                    </label>
                    <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                      {formData.tcFileName ? formData.tcFileName : 'The same file you publish at the URL above; only its hash is kept.'}
                    </span>
                  </div>
                  {formData.tcHash && (
                    <code className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.68rem', marginTop: '0.35rem', wordBreak: 'break-all', color: 'hsl(var(--color-primary))' }}>
                      sha256: {formData.tcHash}
                    </code>
                  )}
                </div>
              </div>

              {/* ODRL Policy Design Area */}
              <div style={{ ...styles.divider, margin: '1.5rem 0' }}></div>
              <h3 style={{ ...styles.sectionSubtitle, display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
                <Sparkles size={16} style={{ color: 'hsl(var(--color-secondary))' }} />
                <span>ODRL Access Policy Design</span>
              </h3>

              <div style={{ marginBottom: '1rem' }}>
                <label className="form-label">Start from an EMPOWER-X Policy Template (/policies/)</label>
                <select
                  value={templateChoice}
                  onChange={(e) => handleSeedTemplate(e.target.value)}
                  className="form-select"
                  disabled={templateState.loading}
                >
                  <option value="">Design by hand</option>
                  <option value="open">Open: any wallet may order</option>
                  <option value="participants">Participants: EMPOWER-X members</option>
                  <option value="restricted">Restricted: named participants or roles</option>
                  <option value="compute-to-data">Compute-to-data only</option>
                </select>
                {templateState.loading && <span className="max-lg:!text-xs" style={styles.fieldNote}>Reading the template…</span>}
                {templateState.error && <span className="max-lg:!text-xs" style={{ ...styles.fieldNote, color: '#ef4444' }}>{templateState.error}</span>}
                {templateState.note && <span className="max-lg:!text-xs" style={styles.fieldNote}>{templateState.note}</span>}
                {formData.policyTemplate && !templateState.loading && (
                  <span className="max-lg:!text-xs" style={styles.fieldNote}>Template: <code>{formData.policyTemplate}</code>. Replace every <code>{'{{…}}'}</code> value before signing.</span>
                )}
              </div>

              <div className="max-sm:!grid-cols-1 max-lg:[&>*]:min-w-0" style={styles.formGrid}>
                <div>
                  <label className="form-label">Policy ID</label>
                  <input
                    type="text"
                    name="policyId"
                    value={formData.policyId}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="urn:uuid:policy:..."
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Policy Contract Title</label>
                  <input
                    type="text"
                    name="policyTitle"
                    value={formData.policyTitle}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. Data Terms of Use..."
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Target Dataset</label>
                  <input
                    type="text"
                    name="targetDataset"
                    value={formData.targetDataset}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="urn:uuid:dataset:..."
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Permission Action (odrl:action)</label>
                  <select
                    name="permissionAction"
                    value={formData.permissionAction}
                    onChange={handleInputChange}
                    className="form-select"
                  >
                    <option value="use">odrl:use (General Use)</option>
                    <option value="derive">odrl:derive (Derive/Analyze)</option>
                    <option value="read">odrl:read (Read access)</option>
                    <option value="modify">odrl:modify (Modify data)</option>
                    <option value="display">odrl:display (Display data)</option>
                    <option value="empx:compute">empx:compute (Compute-to-data)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Left Operand (leftOperand)</label>
                  <input
                    type="text"
                    name="leftOperand"
                    value={formData.leftOperand}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. spatial, dateTime (empty for no constraint)"
                  />
                </div>

                <div className="max-sm:!grid-cols-1 max-lg:[&>*]:min-w-0" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.5rem' }}>
                  <div>
                    <label className="form-label">Operator</label>
                    <select
                      name="operator"
                      value={formData.operator}
                      onChange={handleInputChange}
                      className="form-select"
                    >
                      <option value="">— (no constraint)</option>
                      {formData.operator && !OPERATORS.includes(formData.operator) && <option value={formData.operator}>{formData.operator}</option>}
                      <option value="eq">eq (Equal)</option>
                      <option value="lt">lt (Less than)</option>
                      <option value="gt">gt (Greater than)</option>
                      <option value="neq">neq (Not equal)</option>
                      <option value="isAnyOf">isAnyOf (Any of)</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Right Operand (rightOperand)</label>
                    <input
                      type="text"
                      name="rightOperand"
                      value={formData.rightOperand}
                      onChange={handleInputChange}
                      className="form-input"
                      placeholder="e.g. Wikidata URI or Date"
                    />
                  </div>
                </div>

                <div>
                  <label className="form-label">Prohibition Action (odrl:action)</label>
                  <select
                    name="prohibitionAction"
                    value={formData.prohibitionAction}
                    onChange={handleInputChange}
                    className="form-select"
                  >
                    <option value="none">none (No Prohibitions)</option>
                    {formData.prohibitionAction && !PROHIBITIONS.includes(formData.prohibitionAction) && <option value={formData.prohibitionAction}>{formData.prohibitionAction}</option>}
                    <option value="sell">odrl:sell (Sell to third parties)</option>
                    <option value="distribute">odrl:distribute (Distribute data)</option>
                    <option value="modify">odrl:modify (Modify raw data)</option>
                    <option value="reproduce">odrl:reproduce (Reproduce data)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Duty Action</label>
                  <input
                    type="text"
                    name="dutyAction"
                    value={formData.dutyAction}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. attribute, delete, log, archive (none for no duty)"
                    required
                  />
                </div>

                <div>
                  <label className="form-label">Duty Constraint</label>
                  <input
                    type="text"
                    name="dutyConstraint"
                    value={formData.dutyConstraint}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="e.g. P30D or date (none for no constraint)"
                    required
                  />
                </div>
              </div>

              {(formData.policyTemplate || formData.extraConstraints || formData.extraProhibitions) && (
                <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <label className="form-label" htmlFor="so-extra-constraints">Additional template conditions (odrl:constraint, JSON)</label>
                  <span className="max-lg:!text-xs" style={styles.fieldNote}>
                    Conditions of the template that the fields above do not hold. They are signed with the policy, together with the constraint above (all must hold).
                    Fill every <code>{'{{…}}'}</code> value; removing a condition makes the policy another than the template&apos;s, so change its title too.
                  </span>
                  <textarea
                    id="so-extra-constraints"
                    name="extraConstraints"
                    value={formData.extraConstraints || ''}
                    onChange={handleInputChange}
                    className="form-input"
                    rows={4}
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}
                    placeholder="[] (none)"
                  />
                  <label className="form-label" htmlFor="so-extra-prohibitions">Additional template prohibitions (odrl:prohibition, JSON)</label>
                  <textarea
                    id="so-extra-prohibitions"
                    name="extraProhibitions"
                    value={formData.extraProhibitions || ''}
                    onChange={handleInputChange}
                    className="form-input"
                    rows={2}
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}
                    placeholder="[] (none)"
                  />
                </div>
              )}

              <button type="submit" className="btn-primary" style={{ marginTop: '1.5rem', width: '100%', justifyContent: 'center' }}>
                <Save size={18} />
                <span>{isEditing ? 'Update Service Offering' : 'Add Service Offering'}</span>
              </button>
              {isEditing && serviceOfferings.find(o => o.slug === editingId)?.signed && (
                <span className="max-lg:!text-xs" style={styles.fieldNote}>Updating a signed offering removes its signature: sign it again afterwards.</span>
              )}

            </form>
          </div>
        </div>

        {/* JSON-LD Inspection Modal Overlay */}
        {isInspectionOpen && selectedOffering && (
          <div style={styles.modalOverlay} onClick={() => setIsInspectionOpen(false)}>
            <div className="max-md:!w-[calc(100vw-2rem)] max-md:!max-w-none max-md:!h-auto max-md:!max-h-[90dvh] max-md:!overflow-y-auto" style={{ ...styles.modalContent, width: '760px', maxWidth: '95%', height: '80vh', maxHeight: '720px' }} onClick={(e) => e.stopPropagation()}>
              <div className="max-md:!sticky max-md:top-0 max-md:z-10 max-md:!bg-[hsl(var(--bg-card))] max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-md:!py-3 max-lg:[&_button]:!min-h-[40px]" style={styles.modalHeader}>
                <h3 className="max-md:!text-base max-md:!flex-1 max-md:!min-w-0" style={styles.modalTitle}>
                  <Code size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  <span>JSON-LD Inspection</span>
                </h3>
                <div className="max-md:!flex-wrap max-md:!w-full" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <button
                    onClick={() => handleDownload(selectedOffering)}
                    className="btn-cyan"
                    style={{ padding: '0.4rem 0.8rem', fontSize: '0.75rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                    title={selectedOffering.signed ? 'Download the signed credential (serviceOffering-<name>.jwt)' : 'Download JSON-LD file locally'}
                  >
                    <Download size={14} />
                    <span>Download {selectedOffering.signed ? '.jwt' : ''}</span>
                  </button>
                  {selectedOffering.signed && (
                    <button
                      onClick={() => handleDownloadJsonLd(selectedOffering)}
                      className="btn-secondary"
                      style={{ padding: '0.4rem 0.8rem', fontSize: '0.75rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                      title="Download the signed credential's JSON-LD payload (for reading; the .jwt is the credential)"
                    >
                      <Download size={14} />
                      <span>.jsonld</span>
                    </button>
                  )}
                  <button className="max-lg:!w-10 max-lg:!flex max-lg:items-center max-lg:justify-center max-md:!ml-auto" style={styles.modalCloseBtn} onClick={() => setIsInspectionOpen(false)}>×</button>
                </div>
              </div>

              <div className="max-md:!flex-none max-md:!overflow-visible max-md:!p-4" style={{ ...styles.modalBody, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.5rem' }}>
                {/* Tabs */}
                <div className="max-md:!flex-wrap max-w-full" style={styles.tabsContainer}>
                  <button
                    onClick={() => setActiveTab('odrl')}
                    className="max-md:!whitespace-nowrap max-md:!shrink-0 max-lg:!min-h-[40px]"
                    style={{
                      ...styles.tabBtn,
                      ...(shownTab === 'odrl' ? styles.tabBtnActive : {})
                    }}
                  >
                    <Code size={14} />
                    <span>ODRL Access Policy</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('vc')}
                    className="max-md:!whitespace-nowrap max-md:!shrink-0 max-lg:!min-h-[40px]"
                    style={{
                      ...styles.tabBtn,
                      ...(shownTab === 'vc' ? styles.tabBtnActive : {})
                    }}
                  >
                    <FileSignature size={14} />
                    <span>Verifiable Credential {selectedOffering.signed ? '(Signed)' : '(Draft)'}</span>
                  </button>
                  {selectedOffering.signed && (
                    <button
                      onClick={() => setActiveTab('proof')}
                      className="max-md:!whitespace-nowrap max-md:!shrink-0 max-lg:!min-h-[40px]"
                      style={{
                        ...styles.tabBtn,
                        ...(shownTab === 'proof' ? styles.tabBtnActive : {})
                      }}
                    >
                      <Sparkles size={14} />
                      <span>Signature Origin (Proof)</span>
                    </button>
                  )}
                </div>

                {shownTab === 'vc' && draftVc?.problems?.length > 0 && (
                  <div style={styles.warningCard}>
                    <AlertTriangle size={16} style={{ color: 'hsl(var(--color-warning))', flexShrink: 0 }} />
                    <span style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))' }}>
                      Draft preview (not signed). Before signing, complete: {draftVc.problems.join('; ')}. Values in the preview that stand in for missing ones are not signed.
                    </span>
                  </div>
                )}

                {/* View Content */}
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', minHeight: '350px' }}>
                  {shownTab !== 'proof' ? (
                    <pre style={styles.codeBlock} className="mono-display">
                      {shownTab === 'odrl'
                        ? JSON.stringify(so.odrlPolicyOf(selectedOffering), null, 2)
                        : JSON.stringify(selectedOffering.signed ? selectedOffering.signedCredential : (draftVc?.vc ?? {}), null, 2)
                      }
                    </pre>
                  ) : (
                    <ProofPanel
                      jwt={selectedOffering.vcJwt}
                      certJwk={x509Cert?.publicKeyJwk}
                      sigFormat={sigFormat}
                      onSigFormat={setSigFormat}
                    />
                  )}

                  {/* Floating Signed Notice */}
                  {selectedOffering.signed && shownTab === 'vc' && (
                    <div className="max-lg:!text-xs max-md:!static max-md:!order-first max-md:!self-start max-md:!mb-2" style={styles.signedBadgeFloating}>
                      <CheckCircle2 size={16} style={{ color: 'var(--color-success-text)' }} />
                      <span>SUCCESSFULLY DIGITALLY SIGNED</span>
                    </div>
                  )}
                </div>

                {selectedOffering.signed && (
                  <div className="max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.5 }}>
                    Files for <code>{so.location?.baseUrl || '/.well-known/danube/<org>/<folder>/'}</code>: <code>serviceOffering-{selectedOffering.slug}.jwt</code>,{' '}
                    <code>serviceOffering-{selectedOffering.slug}.vp.jwt</code>
                    {selectedOffering.compliant ? <>, <code>serviceOffering-{selectedOffering.slug}.compliance.jwt</code> (Clearing House answer, verified)</> : ' (no compliance credential yet)'}.
                  </div>
                )}
              </div>

              <div className="max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-lg:[&_button]:!min-h-[40px] max-lg:[&_a]:!min-h-[40px]" style={styles.modalFooter}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'left' }}>SELECTED SERVICE</span>
                    <strong style={{ color: 'hsl(var(--color-text-primary))', fontSize: '0.9rem' }}>{selectedOffering.name}</strong>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {!selectedOffering.signed ? (
                      <button
                        onClick={() => handleSign(selectedOffering.slug)}
                        className="btn-primary"
                        disabled={!canSign || signingSlug === selectedOffering.slug}
                        style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: 'auto' }}
                      >
                        <FileSignature size={14} />
                        <span>{signingSlug === selectedOffering.slug ? 'Signing…' : 'Sign now'}</span>
                      </button>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-success-text)', fontSize: '0.8rem', fontWeight: '600', marginRight: '0.5rem' }}>
                          <CheckCircle2 size={18} style={{ color: 'var(--color-success-text)' }} />
                          <span>Signed</span>
                        </div>
                        <button onClick={handleDownloadZip} className="btn-secondary" style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: 'auto' }} title="Your set's files with this wallet's signed offerings, for your set's /.well-known/danube/<org>/<folder>/ folder">
                          <Download size={14} />
                          <span>Download (.zip)</span>
                        </button>
                        {publishEnabled && (
                          <button onClick={handlePublish} className="btn-secondary" style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: 'auto' }}>
                            <Server size={14} />
                            <span>Publish to your server</span>
                          </button>
                        )}
                        <button
                          onClick={() => setComplianceSlug(selectedOffering.slug)}
                          className="btn-cyan"
                          style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: 'auto' }}
                          disabled={!selectedOffering.vpJwt}
                        >
                          <ShieldCheck size={14} />
                          <span>{selectedOffering.compliant ? 'Submit to Clearing House again' : 'Submit to Clearing House'}</span>
                        </button>
                      </>
                    )}
                    <button onClick={() => setIsInspectionOpen(false)} className="btn-secondary" style={{ padding: '0.5rem 1.25rem' }}>
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Catalog Preview Modal Overlay */}
        {showCatalogPreview && (
          <div style={styles.modalOverlay} onClick={() => setShowCatalogPreview(false)}>
            <div className="max-md:!w-[calc(100vw-2rem)] max-md:!max-w-none max-md:!h-auto max-md:!max-h-[90dvh] max-md:!overflow-y-auto" style={{ ...styles.modalContent, width: '760px', maxWidth: '95%', height: '80vh', maxHeight: '720px' }} onClick={(e) => e.stopPropagation()}>
              <div className="max-md:!sticky max-md:top-0 max-md:z-10 max-md:!bg-[hsl(var(--bg-card))] max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-md:!py-3 max-lg:[&_button]:!min-h-[40px]" style={styles.modalHeader}>
                <h3 className="max-md:!text-base max-md:!flex-1 max-md:!min-w-0" style={styles.modalTitle}>
                  <Code size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  <span>Catalog Export Preview</span>
                </h3>
                <button className="max-lg:!w-10 max-lg:!flex max-lg:items-center max-lg:justify-center max-md:!ml-auto" style={styles.modalCloseBtn} onClick={() => setShowCatalogPreview(false)}>×</button>
              </div>

              <div className="max-md:!flex-none max-md:!overflow-visible max-md:!p-4" style={{ ...styles.modalBody, flex: 1, overflowY: 'hidden', display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-card-subtle)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div>
                    <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'left' }}>TARGET FILENAME</span>
                    <strong style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' }}>catalog.jsonld</strong>
                  </div>
                  <div>
                    <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'right' }}>FORMAT</span>
                    <span className="badge badge-primary max-lg:!text-xs" style={{ fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}>DCAT/AP JSON-LD</span>
                  </div>
                </div>
                {!registryConfigured && (
                  <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                    The data-space registry is not configured, so approval is not checked: the catalog lists every offering.
                  </span>
                )}

                {/* Tab Selector */}
                <div className="max-md:!flex-wrap max-w-full" style={styles.tabsContainer}>
                  <button
                    onClick={() => setCatalogPreviewTab('json')}
                    className="max-md:!whitespace-nowrap max-md:!shrink-0 max-lg:!min-h-[40px]"
                    style={{
                      ...styles.tabBtn,
                      ...(catalogPreviewTab === 'json' ? styles.tabBtnActive : {})
                    }}
                  >
                    <Code size={14} />
                    <span>Catalog JSON-LD</span>
                  </button>
                  <button
                    onClick={() => setCatalogPreviewTab('terms')}
                    className="max-md:!whitespace-nowrap max-md:!shrink-0 max-lg:!min-h-[40px]"
                    style={{
                      ...styles.tabBtn,
                      ...(catalogPreviewTab === 'terms' ? styles.tabBtnActive : {})
                    }}
                  >
                    <BookOpen size={14} />
                    <span>Terms Explanation (DCAT/AP)</span>
                  </button>
                </div>

                {catalogPreviewTab === 'json' ? (
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))', marginBottom: '0.25rem', textAlign: 'left' }}>
                      CATALOG JSON-LD CONTENT:
                    </span>
                    <pre style={styles.codeBlock} className="mono-display">
                      {JSON.stringify(generateDcatCatalog(), null, 2)}
                    </pre>
                  </div>
                ) : (
                  <div className="max-md:!max-h-none max-md:!overflow-visible" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingRight: '0.25rem', maxHeight: '480px' }}>
                    {[
                      {
                        title: "Linked Data Metadata and Context",
                        icon: <Sparkles size={16} style={{ color: '#a855f7' }} />,
                        terms: [
                          {
                            name: "@context",
                            type: "JSON-LD Context",
                            desc: "Defines the mapping of abbreviated terms (like dcat or dct) to their corresponding URIs of standard web ontologies, making the data interpretable as Linked Data."
                          },
                          {
                            name: "@id",
                            type: "Identifier (URI)",
                            desc: "Global unique identifier of a resource within the catalog (for example, the catalog itself, dataset, or service)."
                          },
                          {
                            name: "@type",
                            type: "RDF Class type",
                            desc: "Indicates the type of resource or class according to the ontology that defines it (e.g., dcat:Catalog, dcat:Dataset, foaf:Agent)."
                          }
                        ]
                      },
                      {
                        title: "Catalog Structure",
                        icon: <Server size={16} style={{ color: '#3b82f6' }} />,
                        terms: [
                          {
                            name: "dcat:Catalog",
                            type: "Class: Catalog",
                            desc: "Class representing the entire catalog. It groups and organizes descriptions of datasets and data services."
                          },
                          {
                            name: "dct:title",
                            type: "Property: Title",
                            desc: "Human-readable title or name for the catalog, dataset, or service."
                          },
                          {
                            name: "dct:description",
                            type: "Property: Description",
                            desc: "Detailed textual description of the purpose, content, or operation of the resource."
                          },
                          {
                            name: "dct:publisher",
                            type: "Property: Publisher",
                            desc: "Entity (organization, participant, or agent) responsible for publishing and maintaining the catalog."
                          }
                        ]
                      },
                      {
                        title: "Entities and Agents",
                        icon: <Briefcase size={16} style={{ color: '#10b981' }} />,
                        terms: [
                          {
                            name: "foaf:Agent",
                            type: "Class: Agent",
                            desc: "Represents an agent (person, organization, or participant in Gaia-X) with the capacity to act."
                          },
                          {
                            name: "foaf:name",
                            type: "Property: Agent Name",
                            desc: "The official name by which the agent or organization is commercially recognized."
                          }
                        ]
                      },
                      {
                        title: "Dataset Specification",
                        icon: <Eye size={16} style={{ color: '#f59e0b' }} />,
                        terms: [
                          {
                            name: "dcat:dataset",
                            type: "Property: Dataset link",
                            desc: "Link or property of the catalog pointing to the datasets belonging to it."
                          },
                          {
                            name: "dcat:Dataset",
                            type: "Class: Dataset",
                            desc: "Represents a collection of data published and managed by an agent, ready to be accessed or downloaded."
                          },
                          {
                            name: "dct:spatial",
                            type: "Property: Spatial Coverage",
                            desc: "Definition of the geographical scope applicable to the dataset, for example 'ES' for Spain."
                          }
                        ]
                      },
                      {
                        title: "Data Services and Sharing",
                        icon: <Code size={16} style={{ color: '#06b6d4' }} />,
                        terms: [
                          {
                            name: "dcat:service",
                            type: "Property: Data Service link",
                            desc: "Link or property of the catalog pointing to the associated data services."
                          },
                          {
                            name: "dcat:DataService",
                            type: "Class: Data Service",
                            desc: "Represents a collection of web operations and access points to consume datasets or processing capabilities."
                          },
                          {
                            name: "dcat:endpointURL",
                            type: "Property: Endpoint URL",
                            desc: "Root access point or URL of the web service where the API or service interface is exposed."
                          },
                          {
                            name: "dcat:servesDataset",
                            type: "Property: Serves Dataset",
                            desc: "Maps or links the specific datasets of the catalog that this service exposes or manages."
                          }
                        ]
                      }
                    ].map((cat, catIdx) => (
                      <div key={catIdx} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid rgba(255, 255, 255, 0.05)', paddingBottom: '0.35rem', marginTop: catIdx > 0 ? '0.5rem' : '0' }}>
                          {cat.icon}
                          <span style={{ fontSize: '0.8rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            {cat.title}
                          </span>
                        </div>

                        <div className="max-sm:!grid-cols-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '0.75rem' }}>
                          {cat.terms.map((term, termIdx) => (
                            <div
                              key={termIdx}
                              style={{
                                backgroundColor: 'var(--bg-card-subtle)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '8px',
                                padding: '0.75rem',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.35rem',
                                textAlign: 'left'
                              }}
                            >
                              <div className="max-md:!flex-wrap max-md:gap-1" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                                <span className="mono-display" style={{ fontSize: '0.8rem', fontWeight: '700', color: '#06b6d4', fontFamily: 'var(--font-mono)' }}>
                                  {term.name}
                                </span>
                                <span className="max-lg:!text-xs" style={{ fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', backgroundColor: 'rgba(255,255,255,0.05)', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
                                  {term.type}
                                </span>
                              </div>
                              <p style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', margin: 0, lineHeight: '1.4' }}>
                                {term.desc}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-lg:[&_button]:!min-h-[40px] max-lg:[&_a]:!min-h-[40px]" style={styles.modalFooter}>
                <button onClick={() => setShowCatalogPreview(false)} className="btn-secondary" style={{ marginRight: '0.5rem', padding: '0.5rem 1.25rem' }}>
                  Cancel
                </button>
                <button
                  onClick={() => {
                    downloadJson(generateDcatCatalog(), 'catalog.jsonld');
                    setShowCatalogPreview(false);
                  }}
                  className="btn-cyan"
                  style={{ padding: '0.5rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <Download size={14} />
                  <span>Download Catalog (catalog.jsonld)</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* His FTP Progress Modal: the shared PublishModal (FTPS/SFTP to your own host, D20) */}
        {publishFiles && (
          <PublishModal
            open
            files={publishFiles}
            title="Publish your set and service offerings"
            onClose={() => setPublishFiles(null)}
          />
        )}

        {/* Clearing House submission (consent first, N-SO3) */}
        {complianceSlug && serviceOfferings.find(o => o.slug === complianceSlug) && (
          <ComplianceModal
            offering={serviceOfferings.find(o => o.slug === complianceSlug)}
            clearingHouses={clearingHouses}
            selectedCH={selectedCH}
            onClose={() => setComplianceSlug(null)}
            onSubmit={async (chId, consent, onLog) => {
              const result = await submitServiceOfferingCompliance(complianceSlug, { chId, consent, onLog });
              celebrate({ particleCount: 90 });
              return result;
            }}
          />
        )}

        {/* Ocean Marketplace Modal Overlay: portal publishing sheet + listing check (D19) */}
        {showMarketplaceModal && selectedMarketplaceOffering && (
          <div style={styles.modalOverlay} onClick={() => !listingState.checking && setShowMarketplaceModal(false)}>
            <div className="max-md:!w-[calc(100vw-2rem)] max-md:!max-w-none max-md:!h-auto max-md:!max-h-[90dvh] max-md:!overflow-y-auto" style={{ ...styles.modalContent, width: '720px', maxWidth: '95%', height: 'auto', maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
              <div className="max-md:!sticky max-md:top-0 max-md:z-10 max-md:!bg-[hsl(var(--bg-card))] max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-md:!py-3 max-lg:[&_button]:!min-h-[40px]" style={styles.modalHeader}>
                <h3 className="max-md:!text-base max-md:!flex-1 max-md:!min-w-0" style={styles.modalTitle}>
                  <ShoppingBag size={20} style={{ color: '#0ea5e9' }} />
                  <span>Ocean Enterprise Marketplace Integration</span>
                </h3>
                {!listingState.checking && (
                  <button className="max-lg:!w-10 max-lg:!flex max-lg:items-center max-lg:justify-center max-md:!ml-auto" style={styles.modalCloseBtn} onClick={() => setShowMarketplaceModal(false)}>×</button>
                )}
              </div>

              <div className="max-md:!flex-none max-md:!overflow-visible max-md:!p-4" style={{ ...styles.modalBody, padding: '1.5rem', backgroundColor: '#ffffff', color: '#1e293b' }}>
                <div className="max-md:!grid-cols-1 max-lg:[&>*]:min-w-0" style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: '1.5rem' }}>

                  {/* Left Column: Asset Info */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', textAlign: 'left' }}>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                      SERVICE ASSET DETAILS
                    </h4>
                    <div>
                      <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ASSET NAME</span>
                      <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>{selectedMarketplaceOffering.name}</strong>
                    </div>
                    <div>
                      <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ENDPOINT ENTRY</span>
                      <code className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: '#0ea5e9', wordBreak: 'break-all' }}>{selectedMarketplaceOffering.endpointURL || '(no endpoint given)'}</code>
                    </div>
                    <div>
                      <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ODRL POLICY TARGET</span>
                      <span style={{ fontSize: '0.75rem', color: '#334155' }}>{selectedMarketplaceOffering.policyTitle}</span>
                    </div>

                    <div style={{ marginTop: '0.5rem', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#166534' }}>Ocean Protocol Listing Info</span>
                      <p className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: '#166534', margin: 0, lineHeight: '1.35' }}>
                        Publishing on the Ocean Enterprise portal creates an ERC-721 Data NFT representing your service ownership, and an ERC-20 Datatoken to control access. Consumers buy datatokens to invoke your API.
                        The portal does this with your wallet on its own network; this app does not publish. It prepares the publishing sheet below and checks the listing afterwards.
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Listing Form (the publishing sheet) */}
                  <div className="max-md:!border-l-0 max-md:!pl-0" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', textAlign: 'left', borderLeft: '1px solid #e2e8f0', paddingLeft: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                      MARKETPLACE SETTINGS
                    </h4>

                    <div>
                      <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Datatoken Name</label>
                      <input
                        type="text"
                        value={datatokenName}
                        onChange={(e) => setDatatokenName(e.target.value)}
                        className="form-input max-lg:!min-h-[40px]"
                        style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                        placeholder="e.g. DATA-TOKEN"
                      />
                    </div>

                    <div>
                      <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Datatoken Symbol</label>
                      <input
                        type="text"
                        value={datatokenSymbol}
                        onChange={(e) => setDatatokenSymbol(e.target.value)}
                        className="form-input max-lg:!min-h-[40px]"
                        style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                        placeholder="e.g. DT"
                      />
                    </div>

                    <div>
                      <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Pricing Model</label>
                      <select
                        value={marketplacePricingModel}
                        onChange={(e) => setMarketplacePricingModel(e.target.value)}
                        className="form-select max-lg:!min-h-[40px]"
                        style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                      >
                        <option value="fixed">Fixed Pricing</option>
                        <option value="free">Free / Open Source</option>
                      </select>
                    </div>

                    {marketplacePricingModel === 'fixed' && (
                      <div>
                        <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Price (EUROC / xDai)</label>
                        <input
                          type="number"
                          value={marketplacePrice}
                          onChange={(e) => setMarketplacePrice(e.target.value)}
                          className="form-input max-lg:!min-h-[40px]"
                          style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                          min="0.01"
                          step="0.01"
                        />
                      </div>
                    )}
                    <span className="max-lg:!text-xs" style={{ fontSize: '0.68rem', color: '#64748b' }}>The portal decides the currencies it accepts; these values go into the sheet only.</span>
                  </div>
                </div>

                <ListingCheck
                  didInput={listingDidInput}
                  onDidChange={setListingDidInput}
                  onCheck={handleCheckListing}
                  checking={listingState.checking}
                  error={listingState.error}
                  listing={selectedMarketplaceOffering.listing}
                  vcId={so.vcIdOf?.(selectedMarketplaceOffering.slug) ?? null}
                />
                {sheetNotice && <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: '#0284c7' }}>{sheetNotice}</span>}
              </div>

              <div className="max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-lg:[&_button]:!min-h-[40px] max-lg:[&_a]:!min-h-[40px]" style={styles.modalFooter}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div className="max-md:!max-w-full" style={{ textAlign: 'left', maxWidth: '45%' }}>
                    <ListingStatus listing={selectedMarketplaceOffering.listing} />
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button
                      onClick={() => setShowMarketplaceModal(false)}
                      disabled={listingState.checking}
                      className="btn-secondary"
                      style={{ padding: '0.5rem 1rem', opacity: listingState.checking ? 0.5 : 1 }}
                    >
                      Close
                    </button>
                    <button onClick={handleCopySheet} className="btn-secondary" style={{ padding: '0.5rem 1rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <Copy size={14} />
                      <span>Copy Publishing Sheet</span>
                    </button>
                    <button onClick={handleDownloadSheet} className="btn-secondary" style={{ padding: '0.5rem 1rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <Download size={14} />
                      <span>Download metadata.json</span>
                    </button>
                    {oceanPortalUrl && portalHost && (
                      <a
                        href={oceanPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-cyan"
                        style={{ padding: '0.5rem 1.25rem', backgroundColor: '#0ea5e9', borderColor: '#0ea5e9', display: 'flex', alignItems: 'center', gap: '0.3rem', textDecoration: 'none' }}
                      >
                        <ExternalLink size={14} />
                        <span>Open {portalHost}</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Custom Alert Modal Overlay */}
      {alertModal && (
        <div style={styles.modalOverlay} onClick={() => setAlertModal(null)}>
          <div
            className="glass-panel max-md:!w-[calc(100vw-2rem)] max-md:!max-w-none max-md:!max-h-[90dvh] max-md:!overflow-y-auto max-md:!p-5"
            style={{
              ...styles.modalContent,
              width: '450px',
              maxWidth: '90%',
              padding: '1.75rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem',
              animation: 'scaleIn 0.25s ease-out'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: alertModal.tone === 'info' ? 'rgba(6, 182, 212, 0.1)' : 'rgba(239, 68, 68, 0.1)',
              border: `1px solid ${alertModal.tone === 'info' ? 'rgba(6, 182, 212, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: alertModal.tone === 'info' ? '#06b6d4' : '#ef4444',
              marginBottom: '0.5rem'
            }}>
              {alertModal.tone === 'info' ? <Info size={28} /> : <AlertTriangle size={28} />}
            </div>

            <h3 style={{
              fontSize: '1.2rem',
              fontWeight: '800',
              color: 'hsl(var(--color-text-primary))',
              margin: 0,
              fontFamily: 'var(--font-display)'
            }}>
              {alertModal.title}
            </h3>

            <p style={{
              fontSize: '0.88rem',
              lineHeight: '1.5',
              color: 'hsl(var(--color-text-secondary))',
              margin: 0,
              textAlign: 'center'
            }}>
              {alertModal.message}
            </p>

            <button
              onClick={() => setAlertModal(null)}
              className="btn-cyan max-lg:!min-h-[40px]"
              style={{
                marginTop: '0.75rem',
                width: '100%',
                padding: '0.65rem',
                fontWeight: '700',
                justifyContent: 'center',
                backgroundColor: alertModal.tone === 'info' ? '#06b6d4' : '#ef4444',
                borderColor: alertModal.tone === 'info' ? '#06b6d4' : '#ef4444'
              }}
            >
              <span>Accept</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
    animation: 'fadeIn 0.5s ease-in-out',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
    paddingBottom: '1.5rem',
  },
  headerIcon: {
    width: '48px',
    height: '48px',
    borderRadius: '12px',
    background: 'rgba(139, 92, 246, 0.1)',
    border: '1px solid rgba(139, 92, 246, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningCard: {
    display: 'flex',
    gap: '1rem',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.05)',
    border: '1px solid rgba(245, 158, 11, 0.15)',
    borderRadius: '12px',
    padding: '1rem',
  },
  infoCard: {
    display: 'flex',
    gap: '0.75rem',
    alignItems: 'center',
    backgroundColor: 'rgba(6, 182, 212, 0.05)',
    border: '1px solid rgba(6, 182, 212, 0.15)',
    borderRadius: '12px',
    padding: '0.85rem 1rem',
  },
  fieldNote: {
    display: 'block',
    fontSize: '0.72rem',
    color: 'hsl(var(--color-text-muted))',
    marginTop: '0.35rem',
    lineHeight: 1.4,
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: '1.1fr 0.9fr',
    gap: '2rem',
  },
  panelTitle: {
    fontFamily: 'var(--font-display)',
    fontSize: '1.1rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
  },
  panelHeaderRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
    paddingBottom: '0.75rem',
  },
  cancelBtn: {
    background: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    color: '#f87171',
    borderRadius: '8px',
    padding: '0.35rem 0.75rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    fontSize: '0.75rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    marginTop: '1rem',
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '1rem',
  },
  divider: {
    height: '1px',
    backgroundColor: 'var(--border-color)',
  },
  sectionSubtitle: {
    fontSize: '0.85rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-secondary))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  tabsContainer: {
    display: 'flex',
    gap: '0.5rem',
    borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
    paddingBottom: '0.5rem',
    marginBottom: '1rem',
  },
  tabBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '0.8rem',
    fontWeight: '500',
    cursor: 'pointer',
    padding: '0.5rem 0.75rem',
    borderRadius: '6px',
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    transition: 'all 0.2s ease',
  },
  tabBtnActive: {
    background: 'var(--bg-card-subtle)',
    color: 'hsl(var(--color-text-primary))',
    fontWeight: '600',
  },
  codeBlock: {
    backgroundColor: 'var(--bg-code-panel)',
    padding: '1.25rem',
    borderRadius: '10px',
    border: '1px solid var(--border-code-panel)',
    fontSize: '0.78rem',
    lineHeight: '1.45',
    color: 'var(--color-code-panel)',
    overflowY: 'auto',
    flex: 1,
    maxHeight: '480px',
    wordBreak: 'break-all',
    whiteSpace: 'pre-wrap',
  },
  signedBadgeFloating: {
    position: 'absolute',
    top: '1rem',
    right: '1rem',
    backgroundColor: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    color: 'var(--color-success-text)',
    fontSize: '0.7rem',
    fontWeight: '700',
    padding: '0.35rem 0.6rem',
    borderRadius: '6px',
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    backdropFilter: 'blur(4px)',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontFamily: 'var(--font-display)',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '1.5rem',
    cursor: 'pointer',
    padding: 0,
    lineHeight: 1,
  },
  modalBody: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    overflowY: 'auto',
    textAlign: 'left',
  },
  modalFooter: {
    padding: '1rem 1.5rem',
    borderTop: '1px solid var(--border-color)',
    display: 'flex',
    justifyContent: 'flex-end',
    backgroundColor: 'var(--bg-card-subtle)',
  }
};
