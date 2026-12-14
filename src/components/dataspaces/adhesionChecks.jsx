// P8: checks behind Josep's Data Spaces view (DataSpaceAdhesionView.jsx). The React-free logic
// (data space list, participant / approval gates, rejection, key resolver and the verification of
// the adhesion / approval VC-JWTs) lives in src/services/adhesionChecks.js (I10, N-A4) so the DAO
// view and the services share it; this module re-exports it for the Data Spaces components, which
// keep importing './adhesionChecks'.
// No components here, only the re-exported pure checks (react-refresh cannot see through export *).
// eslint-disable-next-line react-refresh/only-export-components
export * from '../../services/adhesionChecks.js';
