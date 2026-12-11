import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { 
  Briefcase, Plus, Trash2, Edit3, Download, Code, Sparkles, 
  CheckCircle2, AlertTriangle, FileSignature, Save, X, Server, Upload, Eye, BookOpen, ShoppingBag,
  Clock, ChevronDown, ChevronUp, FileCode, ShieldCheck, Layers, Globe, Database
} from 'lucide-react';
const confetti = () => {};
import { hashTerms } from '../services/crypto';

const hexToBase64 = (hexStr) => {
  if (!hexStr) return '';
  try {
    const cleanHex = hexStr.startsWith('0x') ? hexStr.slice(2) : hexStr;
    const binaryString = cleanHex.match(/.{1,2}/g)
      .map(byte => String.fromCharCode(parseInt(byte, 16)))
      .join('');
    return btoa(binaryString);
  } catch (e) {
    return hexStr;
  }
};

export default function ServiceOfferingView() {
  const { 
    serviceOfferings, 
    addServiceOffering, 
    updateServiceOffering, 
    deleteServiceOffering, 
    signServiceOffering,
    rsaKeys,
    didWeb,
    termsHash,
    web3Keys,
    orgName,
    adhesionRequests,
    walletAddress
  } = useApp();

  const isSpaceApproved = (spaceId) => {
    if (!walletAddress || !didWeb) return false;
    return adhesionRequests.some(
      r => r.spaceId === spaceId &&
           r.participantAddress?.toLowerCase() === walletAddress.toLowerCase() &&
           r.status === 'Approved'
    );
  };

  const [isPrototypeExpanded, setIsPrototypeExpanded] = useState(false);

  // Form State
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState(null);
  
  const [formData, setFormData] = useState({
    id: `urn:uuid:service-offering:${crypto.randomUUID ? crypto.randomUUID() : 'factory-telemetry-02'}`,
    name: '',
    description: '',
    dataSpaceId: 'empower-x',
    targetDataset: 'urn:uuid:dataset:factory-telemetry-2026',
    location: 'ES',
    endpointURL: 'https://api.loire-industrial.eu/v1/telemetry/stream',
    policyId: 'urn:uuid:policy:telemetry-data-sharing-01',
    policyTitle: 'LOIRE Telemetry Terms of Use',
    leftOperand: 'spatial',
    operator: 'eq',
    rightOperand: 'https://www.wikidata.org/wiki/Q29',
    permissionAction: 'use',
    prohibitionAction: 'sell',
    dutyAction: 'delete',
    dutyConstraint: 'P30D'
  });

  const [activeTab, setActiveTab] = useState('odrl'); // 'odrl' | 'vc'
  const [sigFormat, setSigFormat] = useState('hex'); // 'hex' | 'base64'
  const [selectedOffering, setSelectedOffering] = useState(null);
  const [isInspectionOpen, setIsInspectionOpen] = useState(false);
  const [alertModal, setAlertModal] = useState(null); // { title: '', message: '' }
  
  // FTP upload progress states and refs
  const [showCatalogPreview, setShowCatalogPreview] = useState(false);
  const [catalogPreviewTab, setCatalogPreviewTab] = useState('json'); // 'json' | 'terms'
  const [showFtpProgress, setShowFtpProgress] = useState(false);

  // Ocean Marketplace States
  const [showMarketplaceModal, setShowMarketplaceModal] = useState(false);
  const [selectedMarketplaceOffering, setSelectedMarketplaceOffering] = useState(null);
  const [marketplacePricingModel, setMarketplacePricingModel] = useState('fixed'); // 'fixed' | 'free'
  const [marketplacePrice, setMarketplacePrice] = useState('10.0');
  const [datatokenName, setDatatokenName] = useState('');
  const [datatokenSymbol, setDatatokenSymbol] = useState('');
  const [isOceanProgressRunning, setIsOceanProgressRunning] = useState(false);
  const [oceanProgressLogs, setOceanProgressLogs] = useState([]);
  const [oceanProgressTitle, setOceanProgressTitle] = useState('');
  const oceanLogsContainerRef = useRef(null);

  useEffect(() => {
    if (oceanLogsContainerRef.current) {
      oceanLogsContainerRef.current.scrollTop = oceanLogsContainerRef.current.scrollHeight;
    }
  }, [oceanProgressLogs]);
  const [ftpProgressTitle, setFtpProgressTitle] = useState('');
  const [ftpProgressLogs, setFtpProgressLogs] = useState([]);
  const [isFtpProgressRunning, setIsFtpProgressRunning] = useState(false);
  const [isUploadingHeaderFtp, setIsUploadingHeaderFtp] = useState(false);
  const ftpLogContainerRef = useRef(null);

  useEffect(() => {
    if (ftpLogContainerRef.current) {
      ftpLogContainerRef.current.scrollTop = ftpLogContainerRef.current.scrollHeight;
    }
  }, [ftpProgressLogs]);

  // Auto-select first offering if available
  useEffect(() => {
    if (serviceOfferings.length > 0 && !selectedOffering) {
      setSelectedOffering(serviceOfferings[0]);
    }
  }, [serviceOfferings, selectedOffering]);

  // Keep selectedOffering and selectedMarketplaceOffering in sync with state updates (e.g. after signing/publishing)
  useEffect(() => {
    if (selectedOffering) {
      const updated = serviceOfferings.find(o => o.id === selectedOffering.id);
      if (updated) {
        setSelectedOffering(updated);
        // Fallback to 'odrl' if the offering is no longer signed and activeTab is 'proof'
        if (!updated.signed && activeTab === 'proof') {
          setActiveTab('odrl');
        }
      }
    }
    if (selectedMarketplaceOffering) {
      const updatedMarketplace = serviceOfferings.find(o => o.id === selectedMarketplaceOffering.id);
      if (updatedMarketplace) {
        setSelectedMarketplaceOffering(updatedMarketplace);
      }
    }
  }, [serviceOfferings, activeTab, selectedOffering, selectedMarketplaceOffering]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.description.trim()) {
      setAlertModal({
        title: 'Incomplete Fields',
        message: 'Please complete the name and description of the service offering.'
      });
      return;
    }

    const selectedSpace = formData.dataSpaceId || 'empower-x';
    if (!isSpaceApproved(selectedSpace)) {
      setAlertModal({
        title: 'Governance Error',
        message: `Your identity is not approved in the selected data space (${selectedSpace === 'empower-x' ? 'EMPOWER-X' : 'REGENAG-X'}). You must request adhesion to the data space and be approved by Zertifier before you can create or upload service offerings.`
      });
      return;
    }

    if (isEditing) {
      updateServiceOffering(editingId, formData);
      setIsEditing(false);
      setEditingId(null);
    } else {
      addServiceOffering(formData);
    }

    // Reset Form with a new UUID for next entries
    setFormData({
      id: `urn:uuid:service-offering:${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)}`,
      name: '',
      description: '',
      dataSpaceId: 'empower-x',
      targetDataset: 'urn:uuid:dataset:factory-telemetry-2026',
      location: 'ES',
      endpointURL: 'https://api.loire-industrial.eu/v1/telemetry/stream',
      policyId: 'urn:uuid:policy:telemetry-data-sharing-01',
      policyTitle: 'LOIRE Telemetry Terms of Use',
      leftOperand: 'spatial',
      operator: 'eq',
      rightOperand: 'https://www.wikidata.org/wiki/Q29',
      permissionAction: 'use',
      prohibitionAction: 'sell',
      dutyAction: 'delete',
      dutyConstraint: 'P30D'
    });
  };

  const handleEditClick = (offering) => {
    setIsEditing(true);
    setEditingId(offering.id);
    setFormData({
      id: offering.id,
      name: offering.name,
      description: offering.description,
      dataSpaceId: offering.dataSpaceId || 'empower-x',
      targetDataset: offering.targetDataset,
      location: offering.location,
      endpointURL: offering.endpointURL || '',
      policyId: offering.policyId,
      policyTitle: offering.policyTitle || '',
      leftOperand: offering.leftOperand || '',
      operator: offering.operator || 'eq',
      rightOperand: offering.rightOperand || '',
      permissionAction: offering.permissionAction || 'use',
      prohibitionAction: offering.prohibitionAction || 'none',
      dutyAction: offering.dutyAction || '',
      dutyConstraint: offering.dutyConstraint || ''
    });
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditingId(null);
    setFormData({
      id: `urn:uuid:service-offering:${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)}`,
      name: '',
      description: '',
      dataSpaceId: 'empower-x',
      targetDataset: 'urn:uuid:dataset:factory-telemetry-2026',
      location: 'ES',
      endpointURL: 'https://api.loire-industrial.eu/v1/telemetry/stream',
      policyId: 'urn:uuid:policy:telemetry-data-sharing-01',
      policyTitle: 'LOIRE Telemetry Terms of Use',
      leftOperand: 'spatial',
      operator: 'eq',
      rightOperand: 'https://www.wikidata.org/wiki/Q29',
      permissionAction: 'use',
      prohibitionAction: 'sell',
      dutyAction: 'delete',
      dutyConstraint: 'P30D'
    });
  };

  const handleSign = (id) => {
    if (!rsaKeys || !didWeb) {
      setAlertModal({
        title: 'Signature Not Available',
        message: 'You must log in and upload your X.509 certificate in the "DID & CREDENTIALS" section before you can sign.'
      });
      return;
    }

    const offering = serviceOfferings.find(o => o.id === id);
    const targetSpace = offering?.dataSpaceId || 'empower-x';
    if (!isSpaceApproved(targetSpace)) {
      setAlertModal({
        title: 'Governance Error',
        message: `Your identity is not approved in the data space associated with this service (${targetSpace === 'empower-x' ? 'EMPOWER-X' : 'REGENAG-X'}). You must wait for Zertifier governance approval before you can sign.`
      });
      return;
    }

    signServiceOffering(id);
    confetti({
      particleCount: 80,
      spread: 60,
      origin: { y: 0.7 }
    });
  };

  const handleDownload = (offering) => {
    let dataToDownload = null;
    let filename = '';

    if (offering.signed && offering.signedCredential) {
      dataToDownload = offering.signedCredential;
      filename = `service-offering-${offering.name.toLowerCase().replace(/\s+/g, '-')}-signed.jsonld`;
    } else {
      // Build unsigned draft policy & metadata
      const odrlPolicy = getOdrlPreview(offering);
      
      dataToDownload = {
        "@context": [
          "https://www.w3.org/ns/credentials/v2",
          "https://w3id.org/gaia-x/development#"
        ],
        "type": ["VerifiableCredential", "gx:ServiceOffering"],
        "id": `https://wizard.lab.gaia-x.eu//api/credentials/${offering.id.split(':').pop()}`,
        "credentialSubject": {
          "id": `https://wizard.lab.gaia-x.eu//api/credentials/${offering.id.split(':').pop()}#subject`,
          "gx:providedBy": {
            "id": didWeb || "did:web:PENDING_CERTIFICATE_UPLOAD"
          },
          "gx:name": offering.name,
          "gx:description": offering.description,
          "gx:location": offering.location,
          "gx:policy": [ odrlPolicy ],
          "gx:termsAndConditions": {
            "gx:URL": "https://wizard.lab.gaia-x.eu//api/credentials/terms",
            "gx:hash": termsHash || "067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515"
          }
        }
      };
      filename = `service-offering-${offering.name.toLowerCase().replace(/\s+/g, '-')}-draft.jsonld`;
    }

    const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
      JSON.stringify(dataToDownload, null, 2)
    )}`;
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', jsonString);
    downloadAnchor.setAttribute('download', filename);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const appendLogsWithDelay = (logs, onFinish) => {
    let i = 0;
    const interval = setInterval(() => {
      if (i < logs.length) {
        const currentLog = logs[i];
        if (currentLog) {
          setFtpProgressLogs(prev => [...prev, currentLog]);
        }
        i++;
      } else {
        clearInterval(interval);
        setIsFtpProgressRunning(false);
        if (onFinish) onFinish();
      }
    }, 200 + Math.random() * 150);
  };

  const generateDcatCatalog = () => {
    const catalogId = `https://wizard.lab.gaia-x.eu/catalog`;
    
    const publisherNode = didWeb ? {
      "@id": didWeb,
      "@type": "foaf:Agent",
      "foaf:name": orgName || "Gaia-X Participant"
    } : {
      "@type": "foaf:Agent",
      "foaf:name": orgName || "Gaia-X Participant"
    };

    const datasets = [];
    const services = [];

    // Filter to only include offerings associated with approved spaces
    const approvedOfferings = serviceOfferings.filter(off => isSpaceApproved(off.dataSpaceId || 'empower-x'));

    approvedOfferings.forEach(off => {
      datasets.push({
        "@id": off.targetDataset,
        "@type": "dcat:Dataset",
        "dct:title": `${off.name} - Dataset`,
        "dct:description": `Dataset for ${off.description}`,
        "dct:spatial": off.location,
        "dct:publisher": publisherNode
      });

      // Construct ODRL Policy Offer dynamically
      const permissionObj = {
        "@type": "odrl:Permission",
        "odrl:action": `odrl:${off.permissionAction || "use"}`,
      };

      if (off.leftOperand && off.operator && off.rightOperand) {
        permissionObj["odrl:constraint"] = [
          {
            "@type": "odrl:Constraint",
            "odrl:leftOperand": `odrl:${off.leftOperand}`,
            "odrl:operator": `odrl:${off.operator}`,
            "odrl:rightOperand": off.rightOperand
          }
        ];
      }

      const odrlPolicyOffer = {
        "@id": off.policyId,
        "@type": "odrl:Offer",
        "dct:title": off.policyTitle || `Terms of Use - ${off.name}`,
        "odrl:profile": "http://www.w3.org/ns/odrl/2/",
        "odrl:assignor": publisherNode["@id"] || "https://wizard.lab.gaia-x.eu/participant/anonymous",
        "odrl:target": off.id,
        "odrl:permission": [ permissionObj ]
      };

      if (off.prohibitionAction && off.prohibitionAction !== 'none') {
        odrlPolicyOffer["odrl:prohibition"] = [
          {
            "@type": "odrl:Prohibition",
            "odrl:action": `odrl:${off.prohibitionAction}`
          }
        ];
      }

      if (off.dutyAction && off.dutyAction !== 'none') {
        const dutyObj = {
          "@type": "odrl:Duty",
          "odrl:action": `odrl:${off.dutyAction}`
        };

        if (off.dutyConstraint && off.dutyConstraint !== 'none') {
          dutyObj["odrl:constraint"] = [
            {
              "@type": "odrl:Constraint",
              "odrl:leftOperand": "odrl:dateTime",
              "odrl:operator": "odrl:lt",
              "odrl:rightOperand": off.dutyConstraint
            }
          ];
        }

        odrlPolicyOffer["odrl:permission"][0]["odrl:duty"] = [ dutyObj ];
      }

      services.push({
        "@id": off.id,
        "@type": ["dcat:DataService", "gx:ServiceOffering"],
        "dct:title": off.name,
        "dct:description": off.description,
        "dct:publisher": publisherNode,
        "dcat:endpointURL": off.endpointURL || `https://wizard.lab.gaia-x.eu/api/services/${off.id.split(':').pop()}`,
        "odrl:hasPolicy": odrlPolicyOffer,
        "gx:providedBy": publisherNode,
        "dcat:servesDataset": [
          {
            "@id": off.targetDataset
          }
        ]
      });
    });

    return {
      "@context": {
        "dcat": "http://www.w3.org/ns/dcat#",
        "dct": "http://purl.org/dc/terms/",
        "foaf": "http://xmlns.com/foaf/0.1/",
        "xsd": "http://www.w3.org/2001/XMLSchema#",
        "odrl": "http://www.w3.org/ns/odrl/2/",
        "gx": "https://w3id.org/gaia-x/development#"
      },
      "@id": catalogId,
      "@type": "dcat:Catalog",
      "dct:title": "Service Offering Catalog",
      "dct:description": "Catalog of registered Gaia-X service offerings and datasets",
      "dct:publisher": publisherNode,
      "dcat:dataset": datasets,
      "dcat:service": services
    };
  };

  const handleSaveCatalogToFtp = async () => {
    const approvedOfferings = serviceOfferings.filter(off => isSpaceApproved(off.dataSpaceId || 'empower-x'));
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
    setSelectedMarketplaceOffering(offering);
    setMarketplacePricingModel(offering.marketplacePricingModel || 'fixed');
    setMarketplacePrice(offering.marketplacePrice || '10.0');
    
    const sanitizedName = offering.name.toUpperCase().replace(/[^A-Z0-9]/g, '-');
    setDatatokenName(offering.datatokenName || `${sanitizedName}-TOKEN`);
    setDatatokenSymbol(offering.datatokenSymbol || `${offering.name.split(' ').map(w => w[0]).join('').toUpperCase()}DT`);
    
    setOceanProgressLogs([]);
    setIsOceanProgressRunning(false);
    setShowMarketplaceModal(true);
  };

  const publishToOceanMarketplace = () => {
    if (!selectedMarketplaceOffering) return;
    
    const off = selectedMarketplaceOffering;
    const name = datatokenName || `${off.name.toUpperCase()}-DT`;
    const symbol = datatokenSymbol || 'DATATOKEN';
    const price = marketplacePricingModel === 'free' ? '0.0' : marketplacePrice;
    
    setOceanProgressTitle("PUBLISHING TO OCEAN ENTERPRISE MARKETPLACE");
    setIsOceanProgressRunning(true);
    setOceanProgressLogs([]);

    const nftAddress = `0x${Array.from({length: 40}, () => Math.floor(Math.random()*16).toString(16)).join('')}`;
    const dtAddress = `0x${Array.from({length: 40}, () => Math.floor(Math.random()*16).toString(16)).join('')}`;

    const logs = [
      { text: `[SYSTEM] Initializing Ocean.js library...`, type: 'info' },
      { text: `[SYSTEM] Connecting to Optimism RPC Provider: https://mainnet.optimism.io`, type: 'info' },
      { text: `[SYSTEM] Connected with Wallet: ${web3Keys ? web3Keys.address : '0xe8966e181fa4496204336d4bd17fa97a2757770b'}`, type: 'success' },
      { text: `[OCEAN Client] Creating Data NFT (Name: "${off.name} NFT", Symbol: "${symbol}-NFT")...`, type: 'info' },
      { text: `[Optimism] Transaction confirmed: 0x${Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('')} (Gas used: 1,245,612 Gwei)`, type: 'success' },
      { text: `[OCEAN Client] Data NFT Address deployed: ${nftAddress}`, type: 'success' },
      { text: `[OCEAN Client] Creating Datatoken (Name: "${name}", Symbol: "${symbol}")...`, type: 'info' },
      { text: `[Optimism] Transaction confirmed: 0x${Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('')} (Gas used: 890,123 Gwei)`, type: 'success' },
      { text: `[OCEAN Client] Datatoken Address deployed: ${dtAddress}`, type: 'success' },
      { text: `[OCEAN Client] Structuring DDO Metadata (DID: did:op:${dtAddress.substring(2)})...`, type: 'info' },
      { text: `[Aquarius Metadata Store] Encrypting & publishing DDO payload...`, type: 'info' },
      { text: `[Ocean Provider] Encrypting data endpoint URL: ${off.endpointURL || 'https://api.loire-industrial.eu/v1/telemetry/stream'}`, type: 'info' },
      { text: `[OCEAN Client] Establishing ${marketplacePricingModel === 'free' ? 'Free / Open Pricing' : `Fixed Rate Exchange (Price: ${price} ETH)`}...`, type: 'info' },
      { text: `[Optimism] Listing registered on Ocean Enterprise Marketplace!`, type: 'success' },
      { text: `[SYSTEM] ✅ Service Offering successfully listed on Ocean Enterprise Marketplace!`, type: 'success' }
    ];

    let i = 0;
    const interval = setInterval(() => {
      if (i < logs.length) {
        const currentLog = logs[i];
        setOceanProgressLogs(prev => [...prev, currentLog]);
        i++;
      } else {
        clearInterval(interval);
        setIsOceanProgressRunning(false);
        
        updateServiceOffering(off.id, {
          listedOnMarketplace: true,
          datatokenAddress: dtAddress,
          datatokenName: name,
          datatokenSymbol: symbol,
          marketplacePrice: price,
          marketplacePricingModel: marketplacePricingModel
        });
        
        confetti({
          particleCount: 50,
          spread: 45,
          origin: { y: 0.8 }
        });
      }
    }, 250 + Math.random() * 150);
  };

  const deleteFromOceanMarketplace = () => {
    if (!selectedMarketplaceOffering) return;
    
    const off = selectedMarketplaceOffering;
    setOceanProgressTitle("REMOVING FROM OCEAN ENTERPRISE MARKETPLACE");
    setIsOceanProgressRunning(true);
    setOceanProgressLogs([]);

    const logs = [
      { text: `[SYSTEM] Initializing Ocean.js library...`, type: 'info' },
      { text: `[SYSTEM] Connecting to Optimism RPC Provider: https://mainnet.optimism.io`, type: 'info' },
      { text: `[OCEAN Client] Retrieving DDO for DID: did:op:${off.datatokenAddress ? off.datatokenAddress.substring(2) : '3fa19b25a3'}...`, type: 'info' },
      { text: `[Aquarius Metadata Store] Updating DDO status to de-listed...`, type: 'info' },
      { text: `[OCEAN Client] Deactivating Datatoken transfers...`, type: 'info' },
      { text: `[Optimism] Transaction confirmed: 0x${Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('')} (Gas used: 412,058 Gwei)`, type: 'success' },
      { text: `[OCEAN Client] Removing fixed rate exchange listing...`, type: 'info' },
      { text: `[Optimism] Listing removed from Ocean Enterprise Marketplace!`, type: 'success' },
      { text: `[SYSTEM] ✅ Service Offering successfully removed from Ocean Enterprise Marketplace!`, type: 'success' }
    ];

    let i = 0;
    const interval = setInterval(() => {
      if (i < logs.length) {
        const currentLog = logs[i];
        setOceanProgressLogs(prev => [...prev, currentLog]);
        i++;
      } else {
        clearInterval(interval);
        setIsOceanProgressRunning(false);
        
        updateServiceOffering(off.id, {
          listedOnMarketplace: false,
          datatokenAddress: '',
          datatokenName: '',
          datatokenSymbol: '',
          marketplacePrice: '',
          marketplacePricingModel: ''
        });
      }
    }, 300 + Math.random() * 100);
  };

  // Generate ODRL Policy preview for selected offering
  const getOdrlPreview = (offering) => {
    if (!offering) return {};
    
    const permissionObj = {
      "target": offering.targetDataset,
      "action": offering.permissionAction || "use",
    };

    if (offering.leftOperand && offering.operator && offering.rightOperand) {
      permissionObj.constraint = [
        {
          "leftOperand": offering.leftOperand,
          "operator": offering.operator,
          "rightOperand": offering.rightOperand
        }
      ];
    }

    const policy = {
      "@context": [
        "https://www.w3.org/ns/odrl.jsonld",
        { "gx": "https://w3id.org/gaia-x/development#" }
      ],
      "@type": "Policy",
      "@id": offering.policyId,
      "profile": "https://w3id.org/gaia-x/policy-profile",
      "permission": [ permissionObj ]
    };

    if (offering.prohibitionAction && offering.prohibitionAction !== 'none') {
      policy.prohibition = [
        {
          "action": offering.prohibitionAction
        }
      ];
    }

    if (offering.dutyAction && offering.dutyAction !== 'none') {
      const dutyObj = {
        "@id": `urn:uuid:duty:${offering.dutyAction}-after-use`,
        "action": offering.dutyAction
      };
      
      if (offering.dutyConstraint && offering.dutyConstraint !== 'none') {
        dutyObj.constraint = [
          {
            "leftOperand": "dateTime",
            "operator": "lt",
            "rightOperand": offering.dutyConstraint
          }
        ];
      }
      
      policy.permission[0].duty = [ dutyObj ];
    }

    return policy;
  };

  // Generate draft VC preview if selected is not signed
  const getDraftVcPreview = (offering) => {
    if (!offering) return {};
    if (offering.signed && offering.signedCredential) {
      return offering.signedCredential;
    }
    
    return {
      "@context": [
        "https://www.w3.org/ns/credentials/v2",
        "https://w3id.org/gaia-x/development#"
      ],
      "type": [
        "VerifiableCredential",
        "gx:ServiceOffering"
      ],
      "id": `https://wizard.lab.gaia-x.eu//api/credentials/${offering.id.split(':').pop()}`,
      "issuer": didWeb || "did:web:PENDING_CERTIFICATE_UPLOAD",
      "validFrom": new Date().toISOString(),
      "credentialSubject": {
        "id": `https://wizard.lab.gaia-x.eu//api/credentials/${offering.id.split(':').pop()}#subject`,
        "gx:providedBy": {
          "id": didWeb || "did:web:PENDING_CERTIFICATE_UPLOAD"
        },
        "gx:name": offering.name,
        "gx:description": offering.description,
        "gx:dataSpace": offering.dataSpaceId === 'regenag-x' ? 'REGENAG-X' : 'EMPOWER-X',
        "gx:location": offering.location,
        "gx:policy": [ getOdrlPreview(offering) ],
        "gx:termsAndConditions": {
          "gx:URL": "https://wizard.lab.gaia-x.eu//api/credentials/terms",
          "gx:hash": termsHash || "067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515"
        }
      },
      "proof": {
        "type": "DataIntegrityProof",
        "comment": "Awaiting signature with RSA key"
      }
    };
  };

  return (
    <div style={styles.container}>
      {/* Header with COMING SOON Badge */}
      <div style={styles.header}>
        <div style={styles.headerIcon}>
          <Briefcase size={28} style={{ color: 'hsl(var(--color-primary))' }} />
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '1.75rem', fontWeight: '800', margin: 0 }}>Service Offering Catalog</h1>
            <span style={{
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
              COMING SOON
            </span>
          </div>
          <p style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '0.9rem', marginTop: '0.35rem' }}>
            Publishing, sovereign data governance (ODRL/REGO), and federated monetization of Services and Datasets compliant with the Gaia-X Danube specification.
          </p>
        </div>
      </div>

      {/* Vision & "Què volem fer" Section */}
      <div className="glass-panel" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <Clock size={20} style={{ color: '#d97706' }} />
          <h2 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
            What does this feature do? (Vision & Goals for Service Offering)
          </h2>
        </div>

        <p style={{ fontSize: '0.88rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.6', margin: 0 }}>
          Within the <strong>Gaia-X Loire</strong> ecosystem, the <strong>Service Offering</strong> is the module where any accredited organization (with its EV SSL certificate and <code>did:web</code> identity) publishes its digital assets catalog: <strong>APIs, industrial datasets, algorithm services, or infrastructure</strong>. The objective is not to upload raw data files directly, but to publish <strong>verifiable Self-Descriptions</strong> that enable sovereign, interoperable data sharing:
        </p>

        {/* 4 Feature Pillars Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginTop: '0.25rem' }}>
          {/* Pillar 1 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--color-primary))' }}>
              <Layers size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>1. Gaia-X Self-Descriptions</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Generation of W3C Verifiable Credentials in <strong>JSON-LD</strong> format describing the service, technical connection endpoints (EDC, APIs, MQTT), and the provider's legal and geographical jurisdiction.
            </p>
          </div>

          {/* Pillar 2 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#10b981' }}>
              <ShieldCheck size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>2. Sovereign Policies (ODRL/REGO)</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Definition of machine-readable usage contracts based on <strong>ODRL</strong> and <strong>REGO</strong> (Open Policy Agent) rules: <em>Permissions</em> (use, aggregate), <em>Prohibitions</em> (sell or redistribute to third parties), and <em>Duties</em> (mandatory deletion within 30 days or anonymization).
            </p>
          </div>

          {/* Pillar 3 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#8b5cf6' }}>
              <FileSignature size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>3. Digitally Verifiable Signature</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Cryptographic sealing of the service credential using the organization's private key (NIST P-256 / P-384 or RSA) with automatic anchoring to its public <code>did:web</code> identifier.
            </p>
          </div>

          {/* Pillar 4 */}
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#06b6d4' }}>
              <ShoppingBag size={18} />
              <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>4. Federated Catalogs & Web3</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>
              Export to standard <strong>DCAT-AP</strong> catalogs (<code>catalog.jsonld</code>) and publishing to federated or decentralized marketplaces (via Data NFTs and Datatokens on Ocean Protocol / Optimism).
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* INTERACTIVE PROTOTYPE SECTION (Collapsible)                       */}
      {/* ================================================================= */}
      {isPrototypeExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', animation: 'fadeIn 0.3s ease' }}>
          {/* Warnings & Notices */}
          {(!rsaKeys || !didWeb) && (
            <div style={styles.warningCard}>
              <AlertTriangle size={20} style={{ color: 'hsl(var(--color-warning))', flexShrink: 0 }} />
              <div>
                <strong style={{ color: 'hsl(var(--color-text-primary))', display: 'block', marginBottom: '0.25rem' }}>RSA Signature Unavailable</strong>
                <span style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))' }}>
                  To sign your Service Offerings, you must first upload your X.509 certificate in the 
                  <strong> DID & CREDENTIALS</strong> section to establish your <code>did:web</code> identifier.
                </span>
              </div>
            </div>
          )}

      {/* Main Grid */}
      <div style={styles.grid}>
        
        {/* Left Column: Table List */}
        <div className="glass-panel" style={{ padding: '1.5rem', alignSelf: 'start' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h2 style={styles.panelTitle}>Registered Services ({serviceOfferings.length})</h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                onClick={() => setShowCatalogPreview(true)}
                className="btn-secondary"
                style={{ padding: '0.45rem 1rem', fontSize: '0.80rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                disabled={serviceOfferings.length === 0}
                title="Visualize entire catalog in DCAT/AP JSON-LD format"
              >
                <Eye size={14} />
                <span>View Catalog</span>
              </button>
              <button
                onClick={handleSaveCatalogToFtp}
                className="btn-cyan"
                style={{ padding: '0.45rem 1rem', fontSize: '0.80rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                disabled={serviceOfferings.length === 0}
                title="Exportar catàleg en format DCAT/AP JSON-LD"
              >
                <Upload size={14} />
                <span>Exportar Catàleg (DCAT/AP)</span>
              </button>
            </div>
          </div>
          
          <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
            <table className="custom-table" style={{ width: '100%', fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Data Space</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {serviceOfferings.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', color: 'hsl(var(--color-text-muted))', padding: '2rem' }}>
                      No Service Offerings registered. Use the form below to register a new one.
                    </td>
                  </tr>
                ) : (
                  serviceOfferings.map((off) => {
                    const isSelected = selectedOffering && selectedOffering.id === off.id;
                    return (
                      <tr 
                        key={off.id} 
                        onClick={() => {
                          setSelectedOffering(off);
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
                            <span style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))', fontWeight: 'normal', fontFamily: 'var(--font-mono)', marginTop: '0.2rem', opacity: 0.6 }} title={off.id}>
                              {off.id.length > 32 ? `${off.id.substring(0, 30)}...` : off.id}
                            </span>
                          </div>
                        </td>
                        <td style={{ verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                            <span className="badge" style={{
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
                            <span style={{
                              fontSize: '0.68rem',
                              color: isSpaceApproved(off.dataSpaceId || 'empower-x') ? '#10b981' : '#ef4444',
                              fontWeight: '600',
                              whiteSpace: 'nowrap'
                            }}>
                              {isSpaceApproved(off.dataSpaceId || 'empower-x') ? '✓ Approved' : '✗ Unapproved'}
                            </span>
                          </div>
                        </td>
                        <td style={{ verticalAlign: 'middle' }}>
                          <span className="badge badge-primary">{off.location}</span>
                        </td>
                        <td style={{ verticalAlign: 'middle' }}>
                          <span className={`badge ${off.signed ? 'badge-success' : 'badge-warning'}`} style={{ width: '72px', justifyContent: 'center' }}>
                            {off.signed ? 'Signed' : 'Draft'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', verticalAlign: 'middle' }} onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                            <button 
                              onClick={() => {
                                setSelectedOffering(off);
                                setIsInspectionOpen(true);
                              }} 
                              className="btn-primary" 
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
                                onClick={() => handleSign(off.id)} 
                                className="btn-cyan" 
                                style={{ 
                                  padding: '0.45rem', 
                                  width: '32px', 
                                  height: '32px', 
                                  display: 'flex', 
                                  alignItems: 'center', 
                                  justifyContent: 'center',
                                  borderRadius: '8px' 
                                }}
                                disabled={!rsaKeys || !didWeb}
                                title={(!rsaKeys || !didWeb) ? "Subir certificado primero" : "Sign with RSA Private Key"}
                              >
                                <FileSignature size={14} />
                              </button>
                            )}
                            <button 
                              onClick={() => handleMarketplaceClick(off)} 
                              className="btn-secondary" 
                              style={{ 
                                padding: '0.45rem', 
                                width: '32px', 
                                height: '32px', 
                                display: 'flex', 
                                alignItems: 'center', 
                                justifyContent: 'center',
                                color: off.listedOnMarketplace ? '#10b981' : 'hsl(var(--color-text-secondary))',
                                borderColor: off.listedOnMarketplace ? '#10b981' : 'var(--border-color)',
                                borderRadius: '8px'
                              }}
                              title="Ocean Enterprise Marketplace integration"
                            >
                              <ShoppingBag size={14} />
                            </button>
                            <button 
                              onClick={() => handleEditClick(off)} 
                              className="btn-secondary" 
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
                                  deleteServiceOffering(off.id);
                                  if (selectedOffering && selectedOffering.id === off.id) {
                                    setSelectedOffering(null);
                                  }
                                }
                              }} 
                              className="btn-secondary" 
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
        <div className="glass-panel" style={{ padding: '1.5rem', alignSelf: 'start' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <h2 style={styles.panelTitle}>
              {isEditing ? 'Edit Service Offering' : 'Register Service Offering'}
            </h2>
            {isEditing && (
              <button onClick={handleCancelEdit} style={styles.cancelBtn}>
                <X size={16} />
                <span>Cancel Edit</span>
              </button>
            )}
          </div>

          <form onSubmit={handleSave} style={styles.form}>
            
            {/* Basic Fields */}
            <div style={styles.formGrid}>
              <div style={{ gridColumn: 'span 2' }}>
                <label className="form-label">Identifier URI (ID)</label>
                <input 
                  type="text" 
                  name="id"
                  value={formData.id}
                  onChange={handleInputChange}
                  className="form-input" 
                  placeholder="urn:uuid:..." 
                  required 
                  readOnly={isEditing}
                  style={isEditing ? { opacity: 0.6, cursor: 'not-allowed' } : {}}
                />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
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

              <div style={{ gridColumn: 'span 2' }}>
                <label className="form-label">Endpoint URL</label>
                <input 
                  type="text" 
                  name="endpointURL"
                  value={formData.endpointURL}
                  onChange={handleInputChange}
                  className="form-input" 
                  placeholder="e.g. https://api.zertifier.com/v1/energy/telemetry" 
                  required
                />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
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
            </div>

            {/* ODRL Policy Design Area */}
            <div style={{ ...styles.divider, margin: '1.5rem 0' }}></div>
            <h3 style={{ ...styles.sectionSubtitle, display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Sparkles size={16} style={{ color: 'hsl(var(--color-secondary))' }} />
              <span>ODRL Access Policy Design</span>
            </h3>

            <div style={styles.formGrid}>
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
                  placeholder="e.g. spatial, dateTime"
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.5rem' }}>
                <div>
                  <label className="form-label">Operator</label>
                  <select 
                    name="operator"
                    value={formData.operator}
                    onChange={handleInputChange}
                    className="form-select"
                  >
                    <option value="eq">eq (Equal)</option>
                    <option value="lt">lt (Less than)</option>
                    <option value="gt">gt (Greater than)</option>
                    <option value="neq">neq (Not equal)</option>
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
                    required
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
                  <option value="sell">odrl:sell (Sell to third parties)</option>
                  <option value="distribute">odrl:distribute (Distribute data)</option>
                  <option value="modify">odrl:modify (Modify raw data)</option>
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
                  placeholder="e.g. attribute, delete, log, archive"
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

            <button type="submit" className="btn-primary" style={{ marginTop: '1.5rem', width: '100%', justifyContent: 'center' }}>
              <Save size={18} />
              <span>{isEditing ? 'Update Service Offering' : 'Add Service Offering'}</span>
            </button>

          </form>
        </div>
      </div>

      {/* JSON-LD Inspection Modal Overlay */}
      {isInspectionOpen && selectedOffering && (
        <div style={styles.modalOverlay} onClick={() => setIsInspectionOpen(false)}>
          <div style={{ ...styles.modalContent, width: '760px', maxWidth: '95%', height: '80vh', maxHeight: '720px' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                <Code size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                <span>JSON-LD Inspection</span>
              </h3>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <button 
                  onClick={() => handleDownload(selectedOffering)} 
                  className="btn-cyan" 
                  style={{ padding: '0.4rem 0.8rem', fontSize: '0.75rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                  title="Download JSON-LD file locally"
                >
                  <Download size={14} />
                  <span>Download</span>
                </button>
                <button style={styles.modalCloseBtn} onClick={() => setIsInspectionOpen(false)}>×</button>
              </div>
            </div>

            <div style={{ ...styles.modalBody, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.5rem' }}>
              {/* Tabs */}
              <div style={styles.tabsContainer}>
                <button 
                  onClick={() => setActiveTab('odrl')} 
                  style={{ 
                    ...styles.tabBtn, 
                    ...(activeTab === 'odrl' ? styles.tabBtnActive : {}) 
                  }}
                >
                  <Code size={14} />
                  <span>ODRL Access Policy</span>
                </button>
                <button 
                  onClick={() => setActiveTab('vc')} 
                  style={{ 
                    ...styles.tabBtn, 
                    ...(activeTab === 'vc' ? styles.tabBtnActive : {}) 
                  }}
                >
                  <FileSignature size={14} />
                  <span>Verifiable Credential {selectedOffering.signed ? '(Signed)' : '(Draft)'}</span>
                </button>
                {selectedOffering.signed && (
                  <button 
                    onClick={() => setActiveTab('proof')} 
                    style={{ 
                      ...styles.tabBtn, 
                      ...(activeTab === 'proof' ? styles.tabBtnActive : {}) 
                    }}
                  >
                    <Sparkles size={14} />
                    <span>Signature Origin (Proof)</span>
                  </button>
                )}
              </div>

              {/* View Content */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', minHeight: '350px' }}>
                {activeTab !== 'proof' ? (
                  <pre style={styles.codeBlock} className="mono-display">
                    {activeTab === 'odrl' 
                      ? JSON.stringify(getOdrlPreview(selectedOffering), null, 2)
                      : JSON.stringify(getDraftVcPreview(selectedOffering), null, 2)
                    }
                  </pre>
                ) : (() => {
                  const signedCred = selectedOffering.signedCredential;
                  if (!signedCred) {
                    return (
                      <div style={{ color: 'hsl(var(--color-text-secondary))', padding: '2rem', textAlign: 'center', backgroundColor: 'var(--bg-card-subtle)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        No signature payload available.
                      </div>
                    );
                  }
                  const unsigned = JSON.parse(JSON.stringify(signedCred));
                  if (unsigned.proof) {
                    delete unsigned.proof;
                  }
                  const unsignedStr = JSON.stringify(unsigned, null, 2);
                  const payloadHash = hashTerms(unsignedStr);
                  const proofValue = signedCred?.proof?.proofValue || '';

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', flex: 1, paddingRight: '0.25rem', paddingBottom: '1rem' }}>
                      <div style={{
                        backgroundColor: 'rgba(6, 182, 212, 0.05)',
                        border: '1px solid rgba(6, 182, 212, 0.15)',
                        borderRadius: '8px',
                        padding: '0.75rem 1rem',
                        fontSize: '0.8rem',
                        color: 'hsl(var(--color-text-secondary))',
                        lineHeight: '1.4',
                        marginTop: '0.5rem'
                      }}>
                        <span style={{ fontWeight: '600', color: '#06b6d4', display: 'block', marginBottom: '0.25rem' }}>How is proofValue calculated?</span>
                        This Service Offering credential's <strong>proofValue</strong> field is an RSA-SHA256 cryptographic signature. It is calculated by serializing the JSON of the credential without the signature block (the unsigned payload), obtaining its SHA-256 hash, and signing it with your private RSA key.
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
                          1. UNSIGNED PAYLOAD (JSON of the credential without the "proof" block)
                        </span>
                        <pre style={{
                          maxHeight: '180px',
                          overflowY: 'auto',
                          fontSize: '0.7rem',
                          color: 'var(--color-code-panel)',
                          padding: '0.75rem',
                          borderRadius: '6px',
                          backgroundColor: 'var(--bg-code-panel)',
                          border: '1px solid var(--border-code-panel)',
                          fontFamily: 'var(--font-mono)',
                          lineHeight: '1.3',
                          wordBreak: 'break-all',
                          whiteSpace: 'pre-wrap'
                        }} className="mono-display">
                          {unsignedStr}
                        </pre>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
                          2. PAYLOAD SHA-256 HASH (Hexadecimal Digest)
                        </span>
                        <span className="mono-display" style={{
                          fontSize: '0.75rem',
                          padding: '0.5rem 0.75rem',
                          borderRadius: '6px',
                          backgroundColor: 'var(--bg-mono)',
                          border: '1px solid var(--border-color)',
                          wordBreak: 'break-all',
                          color: 'hsl(var(--color-primary))',
                          fontWeight: '600'
                        }}>
                          {payloadHash}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
                            3. GENERATED SIGNATURE VALUE (proofValue)
                          </span>
                          <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'var(--bg-card-subtle)', borderRadius: '4px', padding: '2px' }}>
                            {['HEX', 'Base64'].map(f => (
                              <button
                                key={f}
                                onClick={() => setSigFormat(f.toLowerCase())}
                                style={{
                                  border: 'none',
                                  background: sigFormat === f.toLowerCase() ? '#06b6d4' : 'transparent',
                                  color: sigFormat === f.toLowerCase() ? '#fff' : 'hsl(var(--color-text-secondary))',
                                  padding: '1px 6px',
                                  fontSize: '0.65rem',
                                  fontWeight: '600',
                                  borderRadius: '3px',
                                  cursor: 'pointer'
                                }}
                              >
                                {f}
                              </button>
                            ))}
                          </div>
                        </div>
                        <span className="mono-display" style={{
                          fontSize: '0.75rem',
                          padding: '0.5rem 0.75rem',
                          borderRadius: '6px',
                          backgroundColor: 'var(--bg-mono)',
                          border: '1px solid var(--border-color)',
                          wordBreak: 'break-all',
                          color: '#10b981',
                          fontWeight: '600'
                        }}>
                          {sigFormat === 'hex' ? proofValue : hexToBase64(proofValue)}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Floating Signed Notice */}
                {selectedOffering.signed && activeTab === 'vc' && (
                  <div style={styles.signedBadgeFloating}>
                    <CheckCircle2 size={16} style={{ color: 'var(--color-success-text)' }} />
                    <span>SUCCESSFULLY DIGITALLY SIGNED</span>
                  </div>
                )}
              </div>
            </div>

            <div style={styles.modalFooter}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'left' }}>SELECTED SERVICE</span>
                  <strong style={{ color: 'hsl(var(--color-text-primary))', fontSize: '0.9rem' }}>{selectedOffering.name}</strong>
                </div>
                
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {!selectedOffering.signed ? (
                    <button 
                      onClick={() => handleSign(selectedOffering.id)} 
                      className="btn-primary" 
                      disabled={!rsaKeys || !didWeb}
                      style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: 'auto' }}
                    >
                      <FileSignature size={14} />
                      <span>Sign now</span>
                    </button>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-success-text)', fontSize: '0.8rem', fontWeight: '600', marginRight: '1rem' }}>
                      <CheckCircle2 size={18} style={{ color: 'var(--color-success-text)' }} />
                      <span>Signed</span>
                    </div>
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
          <div style={{ ...styles.modalContent, width: '760px', maxWidth: '95%', height: '80vh', maxHeight: '720px' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                <Code size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                <span>Catalog Export Preview</span>
              </h3>
              <button style={styles.modalCloseBtn} onClick={() => setShowCatalogPreview(false)}>×</button>
            </div>

            <div style={{ ...styles.modalBody, flex: 1, overflowY: 'hidden', display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-card-subtle)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'left' }}>TARGET FILENAME</span>
                  <strong style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' }}>catalog.jsonld</strong>
                </div>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'block', textAlign: 'right' }}>FORMAT</span>
                  <span className="badge badge-primary" style={{ fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}>DCAT/AP JSON-LD</span>
                </div>
              </div>

              {/* Tab Selector */}
              <div style={styles.tabsContainer}>
                <button
                  onClick={() => setCatalogPreviewTab('json')}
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
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingRight: '0.25rem', maxHeight: '480px' }}>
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
                      
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '0.75rem' }}>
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
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                              <span className="mono-display" style={{ fontSize: '0.8rem', fontWeight: '700', color: '#06b6d4', fontFamily: 'var(--font-mono)' }}>
                                {term.name}
                              </span>
                              <span style={{ fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', backgroundColor: 'rgba(255,255,255,0.05)', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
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

            <div style={styles.modalFooter}>
              <button onClick={() => setShowCatalogPreview(false)} className="btn-secondary" style={{ marginRight: '0.5rem', padding: '0.5rem 1.25rem' }}>
                Cancel
              </button>
              <button 
                onClick={() => {
                  const catalogData = generateDcatCatalog();
                  const catalogString = JSON.stringify(catalogData, null, 2);
                  const element = document.createElement("a");
                  const file = new Blob([catalogString], { type: 'application/ld+json' });
                  element.href = URL.createObjectURL(file);
                  element.download = 'catalog.jsonld';
                  document.body.appendChild(element);
                  element.click();
                  document.body.removeChild(element);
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

      {/* FTP Progress Modal Overlay */}
      {showFtpProgress && (
        <div style={styles.modalOverlay}>
          <div style={{ ...styles.modalContent, width: '640px', maxWidth: '95%' }}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                <Server size={20} className={isFtpProgressRunning ? "pulse-glow" : ""} style={{ color: '#06b6d4', animation: isFtpProgressRunning ? 'spin 2s linear infinite' : 'none' }} />
                {ftpProgressTitle}
              </h3>
              {!isFtpProgressRunning && (
                <button style={styles.modalCloseBtn} onClick={() => setShowFtpProgress(false)}>×</button>
              )}
            </div>
            
            <div style={{ ...styles.modalBody, padding: '1.25rem 1.5rem', backgroundColor: '#ffffff', borderBottom: '1px solid var(--border-color)' }}>
              <div 
                ref={ftpLogContainerRef}
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.75rem',
                  color: '#1e293b',
                  height: '320px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                  textAlign: 'left',
                  lineHeight: '1.4'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ color: '#06b6d4', fontWeight: '700' }}>FTP LOGS & PROGRESS</span>
                  <span style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.65rem', fontWeight: '600' }}>vsFTPd / Loire v2</span>
                </div>
                {ftpProgressLogs.map((log, idx) => {
                  if (!log) return null;
                  return (
                    <div key={idx} style={{ 
                      color: log.type === 'error' ? '#be123b' 
                             : log.type === 'success' ? '#047857' 
                             : log.type === 'info' ? '#0891b2' 
                             : '#1e293b',
                      wordBreak: 'break-all',
                      fontWeight: '600'
                    }}>
                      {log.text}
                    </div>
                  );
                })}
              </div>
            </div>
            
            <div style={styles.modalFooter}>
              <button 
                onClick={() => setShowFtpProgress(false)} 
                disabled={isFtpProgressRunning}
                className={isFtpProgressRunning ? "btn-secondary" : "btn-primary"} 
                style={{ 
                  padding: '0.6rem 2rem', 
                  fontSize: '0.85rem',
                  fontWeight: '700',
                  opacity: isFtpProgressRunning ? 0.5 : 1,
                  cursor: isFtpProgressRunning ? 'not-allowed' : 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ocean Marketplace Modal Overlay */}
      {showMarketplaceModal && selectedMarketplaceOffering && (
        <div style={styles.modalOverlay} onClick={() => !isOceanProgressRunning && setShowMarketplaceModal(false)}>
          <div style={{ ...styles.modalContent, width: '720px', maxWidth: '95%', height: 'auto', maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                <ShoppingBag size={20} style={{ color: '#0ea5e9' }} />
                <span>Ocean Enterprise Marketplace Integration</span>
              </h3>
              {!isOceanProgressRunning && (
                <button style={styles.modalCloseBtn} onClick={() => setShowMarketplaceModal(false)}>×</button>
              )}
            </div>

            <div style={{ ...styles.modalBody, padding: '1.5rem', backgroundColor: '#ffffff', color: '#1e293b' }}>
              
              {isOceanProgressRunning || oceanProgressLogs.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#0ea5e9', textAlign: 'left', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {oceanProgressTitle}
                  </div>
                  <div 
                    ref={oceanLogsContainerRef}
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.75rem',
                      color: '#1e293b',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      height: '300px',
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                      textAlign: 'left',
                      padding: '1rem',
                      lineHeight: '1.4'
                    }}
                  >
                    {oceanProgressLogs.map((log, idx) => (
                      <div key={idx} style={{ 
                        color: log.type === 'error' ? '#be123b' 
                               : log.type === 'success' ? '#047857' 
                               : log.type === 'info' ? '#0284c7' 
                               : '#1e293b',
                        fontWeight: '600'
                      }}>
                        {log.text}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: '1.5rem' }}>
                  
                  {/* Left Column: Asset Info */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', textAlign: 'left' }}>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                      SERVICE ASSET DETAILS
                    </h4>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ASSET NAME</span>
                      <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>{selectedMarketplaceOffering.name}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ENDPOINT ENTRY</span>
                      <code style={{ fontSize: '0.7rem', color: '#0ea5e9', wordBreak: 'break-all' }}>{selectedMarketplaceOffering.endpointURL}</code>
                    </div>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'block' }}>ODRL POLICY TARGET</span>
                      <span style={{ fontSize: '0.75rem', color: '#334155' }}>{selectedMarketplaceOffering.policyTitle}</span>
                    </div>

                    <div style={{ marginTop: '0.5rem', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#166534' }}>Ocean Protocol Listing Info</span>
                      <p style={{ fontSize: '0.7rem', color: '#166534', margin: 0, lineHeight: '1.35' }}>
                        This creates an ERC-721 Data NFT representing your service ownership, and an ERC-20 Datatoken to control access. Consumers buy datatokens to invoke your API.
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Listing Form */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', textAlign: 'left', borderLeft: '1px solid #e2e8f0', paddingLeft: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                      MARKETPLACE SETTINGS
                    </h4>
                    
                    <div>
                      <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Datatoken Name</label>
                      <input 
                        type="text" 
                        value={datatokenName}
                        onChange={(e) => setDatatokenName(e.target.value)}
                        className="form-input" 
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
                        className="form-input" 
                        style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                        placeholder="e.g. DT"
                      />
                    </div>

                    <div>
                      <label className="form-label" style={{ color: '#475569', fontSize: '0.75rem' }}>Pricing Model</label>
                      <select 
                        value={marketplacePricingModel}
                        onChange={(e) => setMarketplacePricingModel(e.target.value)}
                        className="form-select"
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
                          className="form-input" 
                          style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.8rem' }}
                          min="0.01"
                          step="0.01"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div style={styles.modalFooter}>
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <div style={{ textAlign: 'left' }}>
                  {selectedMarketplaceOffering.listedOnMarketplace ? (
                    <span style={{ fontSize: '0.75rem', color: '#047857', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      ● Active Listing on Optimism
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '500' }}>
                      Not currently listed on marketplace
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {!isOceanProgressRunning && oceanProgressLogs.length > 0 ? (
                    <button 
                      onClick={() => setOceanProgressLogs([])}
                      className="btn-secondary"
                      style={{ padding: '0.5rem 1rem' }}
                    >
                      Back
                    </button>
                  ) : (
                    <button 
                      onClick={() => setShowMarketplaceModal(false)}
                      disabled={isOceanProgressRunning}
                      className="btn-secondary"
                      style={{ padding: '0.5rem 1rem', opacity: isOceanProgressRunning ? 0.5 : 1 }}
                    >
                      Close
                    </button>
                  )}

                  {!isOceanProgressRunning && !selectedMarketplaceOffering.listedOnMarketplace && oceanProgressLogs.length === 0 && (
                    <button 
                      onClick={publishToOceanMarketplace}
                      className="btn-cyan"
                      style={{ padding: '0.5rem 1.25rem', backgroundColor: '#0ea5e9', borderColor: '#0ea5e9' }}
                    >
                      Publish to Marketplace
                    </button>
                  )}

                  {!isOceanProgressRunning && selectedMarketplaceOffering.listedOnMarketplace && oceanProgressLogs.length === 0 && (
                    <button 
                      onClick={deleteFromOceanMarketplace}
                      className="btn-secondary"
                      style={{ padding: '0.5rem 1.25rem', color: '#ef4444', borderColor: '#fca5a5' }}
                    >
                      Delete from Marketplace
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
        </div>
      )}

      {/* Custom Alert Modal Overlay */}
      {alertModal && (
        <div style={styles.modalOverlay} onClick={() => setAlertModal(null)}>
          <div 
            className="glass-panel" 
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
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ef4444',
              marginBottom: '0.5rem'
            }}>
              <AlertTriangle size={28} />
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
              className="btn-cyan"
              style={{
                marginTop: '0.75rem',
                width: '100%',
                padding: '0.65rem',
                fontWeight: '700',
                justifyContent: 'center',
                backgroundColor: '#ef4444',
                borderColor: '#ef4444'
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
